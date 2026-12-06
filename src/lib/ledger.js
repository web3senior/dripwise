/**
 * @file lib/ledger.js
 * @description Server-only reads for the dashboard, all from public Hedera endpoints:
 *   - getPublicData(): the agent's setup, every decision on the ledger topic and every plan on
 *     the plans topic, cached briefly so a busy page never hammers the mirror node.
 *   - getAccountData(id): one wallet's plan, decisions, USDC budget and balance, and token associations.
 * The topic IDs come from agent/data/setup.json, which the agent writes on its first run, so the
 * operator never copies them by hand. Without it, the dashboard runs a preview.
 */

import 'server-only'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { cacheLife } from 'next/cache'
import tokens from '../../agent/tokens.json'
import { buildLedger } from './ledgerModel'
import { fromUnits, fundingFor } from './funding'
import { latestPlans, manualBuys } from './plans'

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
    // The stablecoin budgets are approved in, and what can be bought with it (HBAR is native)
    funding: fundingFor(network),
    tokens: (tokens[network] ?? []).filter((token) => token.enabled !== false).map(({ symbol, name, tokenId, native = false }) => ({ symbol, name, tokenId, native })),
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
 * One wallet's view. The USDC allowance, balance and associations change the moment the user
 * signs, so they are read fresh; the topics come from the shared cache.
 */
export const getAccountData = async (accountId) => {
  const data = await getPublicData()
  const { agent } = data
  // News records belong to no one: they are shared by every decision made in that cycle
  const mine = data.messages.filter((message) => message.body?.owner === accountId || message.body?.type === 'news')
  const { funding } = agent
  const [plans, allowance, held, account] = await Promise.all([
    // Fresh, not the shared cache: a plan the user just saved must show on their next read
    agent.plansTopicId ? getJson(`${agent.mirror}/api/v1/topics/${agent.plansTopicId}/messages?order=desc&limit=100`) : null,
    agent.agentAccountId
      ? getJson(`${agent.mirror}/api/v1/accounts/${accountId}/allowances/tokens?spender.id=${agent.agentAccountId}&token.id=${funding.tokenId}`)
      : null,
    getJson(`${agent.mirror}/api/v1/accounts/${accountId}/tokens?limit=100`),
    getJson(`${agent.mirror}/api/v1/accounts/${accountId}`),
  ])
  const heldTokens = held?.tokens ?? []
  const heldIds = new Set(heldTokens.map((token) => token.token_id))
  const autoAssociates = account?.max_automatic_token_associations === -1
  // `amount` is what is left of the allowance; `amount_granted` is what was first approved
  // Buy-now requests the agent has not answered yet: they stay visible across refreshes
  const answered = new Set(mine.map((message) => message.body?.request).filter(Boolean))
  const pendingBuys = manualBuys((plans?.messages ?? []).map(decode), agent.tokens.map((token) => token.symbol))
    .filter((buy) => buy.owner === accountId && !answered.has(buy.sequence))
    .map(({ token, usd, sequence, at }) => ({ token, usd, sequence, at }))
  const allowanceUnits = allowance?.allowances?.find((item) => item.spender === agent.agentAccountId && item.token_id === funding.tokenId)?.amount ?? 0
  const stablecoin = heldTokens.find((token) => token.token_id === funding.tokenId)
  return {
    accountId,
    plan: latestPlans((plans?.messages ?? []).map(decode), agent.tokens.map((token) => token.symbol))[accountId] ?? null,
    ledger: buildLedger(mine, { hbarUsd: data.hbarUsd }),
    pendingBuys,
    budgetLeftUsd: fromUnits(allowanceUnits, funding.decimals),
    balanceUsd: stablecoin ? fromUnits(stablecoin.balance, funding.decimals) : 0,
    associated: Object.fromEntries(agent.tokens.map((token) => [token.symbol, token.native || autoAssociates || heldIds.has(token.tokenId)])),
  }
}

/** 0.0.123@1700000000.123456789, the SDK's transaction ID form */
export const TRANSACTION_ID = /^0\.0\.\d{1,12}@\d{1,12}\.\d{1,9}$/

/**
 * A transaction's result from the mirror node: 'SUCCESS', another status, or null while it has not
 * reached the mirror yet. Wallets submit for the user; this is how the page learns the outcome
 * without opening a node connection from the browser.
 */
export const getTransactionResult = async (transactionId) => {
  const { mirror } = await settings()
  const [account, time] = transactionId.split('@')
  const data = await getJson(`${mirror}/api/v1/transactions/${account}-${time.replace('.', '-')}`)
  // A scheduled transaction lists the schedule create and the inner one: the first is the user's
  return data?.transactions?.[0]?.result ?? null
}
