/**
 * Agent configuration: the token plan from tokens.json and the limits and accounts from the
 * environment. Every money limit is in USD so the owner thinks in one unit.
 */

import { readFileSync } from 'node:fs'

const TOKENS_URL = new URL('./tokens.json', import.meta.url)

/** Tokens for one network, each with symbol, tokenId, decimals, weight and news keywords */
export const loadTokens = (network) => {
  const all = JSON.parse(readFileSync(TOKENS_URL, 'utf8'))
  return (all[network] ?? []).filter((token) => token.enabled !== false)
}

const number = (name, fallback) => {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number`)
  return value
}

const required = (name) => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set (see .env.example)`)
  return value
}

/** Everything the loop needs. Throws early, naming the missing variable. */
export const loadConfig = ({ requireAccounts = true } = {}) => ({
  agentAccountId: requireAccounts ? required('DRIPWISE_AGENT_ACCOUNT_ID') : process.env.DRIPWISE_AGENT_ACCOUNT_ID,
  agentPrivateKey: requireAccounts ? required('DRIPWISE_AGENT_PRIVATE_KEY') : process.env.DRIPWISE_AGENT_PRIVATE_KEY,
  ownerAccountId: requireAccounts ? required('DRIPWISE_OWNER_ACCOUNT_ID') : process.env.DRIPWISE_OWNER_ACCOUNT_ID,
  logTopicId: process.env.DRIPWISE_LOG_TOPIC_ID || null,
  controlTopicId: process.env.DRIPWISE_CONTROL_TOPIC_ID || null,
  plan: {
    // One buy per cadence, split across the tokens by weight
    baseBuyUsd: number('DRIPWISE_BASE_BUY_USD', 10),
    cadenceHours: number('DRIPWISE_CADENCE_HOURS', 6),
    sampleMinutes: number('DRIPWISE_SAMPLE_MINUTES', 30),
    // Samples in the rolling window the rules compare against
    window: number('DRIPWISE_WINDOW_SAMPLES', 48),
    maxSlippage: number('DRIPWISE_MAX_SLIPPAGE', 0.02),
  },
  limits: {
    dailyCapUsd: number('DRIPWISE_DAILY_CAP_USD', 40),
    approvalOverUsd: number('DRIPWISE_APPROVAL_OVER_USD', 25),
    minBuyUsd: number('DRIPWISE_MIN_BUY_USD', 1),
  },
  news: {
    x402Url: process.env.DRIPWISE_NEWS_X402_URL || null,
  },
})
