/**
 * @file lib/ledger.js
 * @description Server-only reads for the dashboard, all from public Hedera endpoints:
 *   - getPublicData(): the agent's setup, every decision on the ledger topic and every plan on
 *     the plans topic, cached briefly so a busy page never hammers the mirror node.
 *   - getAccountData(id): one wallet's plan, decisions, allowance and token associations.
 * The topic IDs come from agent/data/setup.json, which the agent writes on its first run, so the
 * operator never copies them by hand. Without it, the dashboard runs a preview.
 */

import 'server-only'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { cacheLife } from 'next/cache'
import tokens from '../../agent/tokens.json'
import { buildLedger } from './ledgerModel'
import { latestPlans } from './plans'

const NETWORKS = {
  testnet: { mirror: 'https://testnet.mirrornode.hedera.com', hashscan: 'https://hashscan.io/testnet' },
  mainnet: { mirror: 'https://mainnet-public.mirrornode.hedera.com', hashscan: 'https://hashscan.io/mainnet' },
}

export const ACCOUNT_ID = /^0\.0\.\d{1,12}$/

const getJson = async (url) => {
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.json()
}

const decode = (message) => {
  const text = Buffer.from(message.message, 'base64').toString('utf8')
  let body = null
  try {
    body = JSON.parse(text)
  } catch {
    // Not one of ours
  }
  return { sequence: message.sequence_number, consensusAt: message.consensus_timestamp, payer: message.payer_account_id, body }
}

const hbarPrice = async (mirror) => {
  try {
    const data = await getJson('https://api.coingecko.com/api/v3/simple/price?ids=hedera-hashgraph&vs_currencies=usd')
    return data['hedera-hashgraph'].usd
  } catch {
    const { current_rate: rate } = await getJson(`${mirror}/api/v1/network/exchangerate`)
    return rate.cent_equivalent / rate.hbar_equivalent / 100
  }
}

const readSetup = async (network) => {
  try {
    const all = JSON.parse(await readFile(path.join(process.cwd(), 'agent', 'data', 'setup.json'), 'utf8'))
    return all[network] ?? {}
  } catch {
    return {}
  }
}

const settings = async () => {
  const network = process.env.HEDERA_NETWORK === 'mainnet' ? 'mainnet' : 'testnet'
  const setup = await readSetup(network)
  return {
    network,
    hashscan: NETWORKS[network].hashscan,
    mirror: process.env.HEDERA_MIRROR_URL || NETWORKS[network].mirror,
    agentAccountId: setup.agentAccountId || process.env.DRIPWISE_AGENT_ACCOUNT_ID || null,
    topicId: setup.ledgerTopicId || process.env.DRIPWISE_LEDGER_TOPIC_ID || null,
    plansTopicId: setup.plansTopicId || process.env.DRIPWISE_PLANS_TOPIC_ID || null,
    auditTopicId: setup.auditTopicId || null,
    uaid: setup.uaid || null,
    tokens: (tokens[network] ?? []).filter((token) => token.enabled !== false).map(({ symbol, name, tokenId }) => ({ symbol, name, tokenId })),
  }
}

/** Everything public, shared by every visitor */
export const getPublicData = async () => {
  'use cache'
  cacheLife({ stale: 15, revalidate: 15, expire: 600 })

  const agent = await settings()
  if (!agent.topicId || !agent.plansTopicId || !agent.agentAccountId) {
    return { mode: 'preview', agent, hbarUsd: 0.05, messages: [], plans: {} }
  }

  try {
    const symbols = agent.tokens.map((token) => token.symbol)
    const [hbarUsd, ledger, plans] = await Promise.all([
      hbarPrice(agent.mirror),
      getJson(`${agent.mirror}/api/v1/topics/${agent.topicId}/messages?order=desc&limit=100`),
      getJson(`${agent.mirror}/api/v1/topics/${agent.plansTopicId}/messages?order=desc&limit=100`),
    ])
    return {
      mode: 'live',
      agent,
      hbarUsd,
      messages: (ledger?.messages ?? []).map(decode),
      plans: latestPlans((plans?.messages ?? []).map(decode), symbols),
    }
  } catch (error) {
    return { mode: 'error', error: error.message, agent, hbarUsd: 0, messages: [], plans: {} }
  }
}

/**
 * One wallet's view. Allowance and associations change the moment the user signs, so they are
 * read fresh; the topics come from the shared cache.
 */
export const getAccountData = async (accountId) => {
  const data = await getPublicData()
  const { agent } = data
  const mine = data.messages.filter((message) => message.body?.owner === accountId)
  const [plans, allowance, held, account] = await Promise.all([
    // Fresh, not the shared cache: a plan the user just saved must show on their next read
    agent.plansTopicId ? getJson(`${agent.mirror}/api/v1/topics/${agent.plansTopicId}/messages?order=desc&limit=100`) : null,
    agent.agentAccountId ? getJson(`${agent.mirror}/api/v1/accounts/${accountId}/allowances/crypto?spender.id=${agent.agentAccountId}`) : null,
    getJson(`${agent.mirror}/api/v1/accounts/${accountId}/tokens?limit=100`),
    getJson(`${agent.mirror}/api/v1/accounts/${accountId}`),
  ])
  const heldIds = new Set((held?.tokens ?? []).map((token) => token.token_id))
  const autoAssociates = account?.max_automatic_token_associations === -1
  const allowanceTinybar = allowance?.allowances?.find((item) => item.spender === agent.agentAccountId)?.amount ?? 0
  return {
    accountId,
    plan: latestPlans((plans?.messages ?? []).map(decode), agent.tokens.map((token) => token.symbol))[accountId] ?? null,
    ledger: buildLedger(mine, { hbarUsd: data.hbarUsd }),
    allowanceHbar: Number(allowanceTinybar) / 1e8,
    balanceHbar: account?.balance ? Number(account.balance.balance) / 1e8 : 0,
    associated: Object.fromEntries(agent.tokens.map((token) => [token.symbol, autoAssociates || heldIds.has(token.tokenId)])),
  }
}
