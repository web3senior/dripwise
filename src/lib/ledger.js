/**
 * @file lib/ledger.js
 * @description Server-only reads for the dashboard: the agent's HCS topic, the owner's allowance
 * and the HBAR price, all from public endpoints. Without a topic configured it serves the preview.
 */

import 'server-only'
import { cacheLife } from 'next/cache'
import tokens from '../../agent/tokens.json'
import { buildLedger } from './ledgerModel'
import { previewMessages } from './preview'

const NETWORKS = {
  testnet: { mirror: 'https://testnet.mirrornode.hedera.com', hashscan: 'https://hashscan.io/testnet' },
  mainnet: { mirror: 'https://mainnet-public.mirrornode.hedera.com', hashscan: 'https://hashscan.io/mainnet' },
}

const getJson = async (url) => {
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response.json()
}

const decode = (message) => {
  const text = Buffer.from(message.message, 'base64').toString('utf8')
  try {
    return { sequence: message.sequence_number, consensusAt: message.consensus_timestamp, body: JSON.parse(text) }
  } catch {
    return { sequence: message.sequence_number, consensusAt: message.consensus_timestamp, body: null }
  }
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

const settings = () => {
  const network = process.env.HEDERA_NETWORK === 'mainnet' ? 'mainnet' : 'testnet'
  return {
    network,
    ...NETWORKS[network],
    mirror: process.env.HEDERA_MIRROR_URL || NETWORKS[network].mirror,
    topicId: process.env.DRIPWISE_LOG_TOPIC_ID || null,
    controlTopicId: process.env.DRIPWISE_CONTROL_TOPIC_ID || null,
    agentAccountId: process.env.DRIPWISE_AGENT_ACCOUNT_ID || null,
    ownerAccountId: process.env.DRIPWISE_OWNER_ACCOUNT_ID || null,
    cadenceHours: Number(process.env.DRIPWISE_CADENCE_HOURS) || 6,
    dailyCapUsd: Number(process.env.DRIPWISE_DAILY_CAP_USD) || 40,
    approvalOverUsd: Number(process.env.DRIPWISE_APPROVAL_OVER_USD) || 25,
    tokens: (tokens[network] ?? []).filter((token) => token.enabled !== false),
  }
}

/** Everything the dashboard renders, cached briefly so a busy page never hammers the mirror */
export const getDashboardData = async () => {
  'use cache'
  cacheLife({ stale: 30, revalidate: 30, expire: 600 })

  const config = settings()
  const agent = {
    network: config.network,
    hashscan: config.hashscan,
    agentAccountId: config.agentAccountId,
    ownerAccountId: config.ownerAccountId,
    topicId: config.topicId,
    controlTopicId: config.controlTopicId,
    cadenceHours: config.cadenceHours,
    dailyCapUsd: config.dailyCapUsd,
    approvalOverUsd: config.approvalOverUsd,
    tokens: config.tokens.map(({ symbol, tokenId, weight }) => ({ symbol, tokenId, weight: weight ?? 1 })),
  }

  if (!config.topicId) {
    const hbarUsd = 0.05
    return { mode: 'preview', agent, hbarUsd, allowanceLeftHbar: 6272, paused: false, ledger: buildLedger(previewMessages, { hbarUsd }) }
  }

  try {
    const [hbarUsd, topic, allowance, control] = await Promise.all([
      hbarPrice(config.mirror),
      getJson(`${config.mirror}/api/v1/topics/${config.topicId}/messages?order=desc&limit=100`),
      config.ownerAccountId && config.agentAccountId
        ? getJson(`${config.mirror}/api/v1/accounts/${config.ownerAccountId}/allowances/crypto?spender.id=${config.agentAccountId}`).catch(() => null)
        : null,
      config.controlTopicId
        ? getJson(`${config.mirror}/api/v1/topics/${config.controlTopicId}/messages?order=desc&limit=1`).catch(() => null)
        : null,
    ])
    const messages = (topic.messages ?? []).map(decode)
    const allowanceTinybar = allowance?.allowances?.find((item) => item.spender === config.agentAccountId)?.amount ?? 0
    const paused = control?.messages?.[0] ? decode(control.messages[0]).body?.paused === true : false
    return { mode: 'live', agent, hbarUsd, allowanceLeftHbar: Number(allowanceTinybar) / 1e8, paused, ledger: buildLedger(messages, { hbarUsd }) }
  } catch (error) {
    return { mode: 'error', error: error.message, agent, hbarUsd: 0, allowanceLeftHbar: 0, paused: false, ledger: buildLedger([]) }
  }
}
