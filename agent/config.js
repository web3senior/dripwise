/**
 * Operator configuration: the agent's own account and a few engine settings. Everything a user
 * chooses (tokens, amount, how often, limits) comes from their plan on the plans topic instead.
 */

import { readFileSync } from 'node:fs'

const TOKENS_URL = new URL('./tokens.json', import.meta.url)

/** Tokens for one network, each with symbol, tokenId, decimals and news keywords */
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
export const loadConfig = ({ requireAccount = true } = {}) => ({
  agentAccountId: requireAccount ? required('DRIPWISE_AGENT_ACCOUNT_ID') : process.env.DRIPWISE_AGENT_ACCOUNT_ID,
  agentPrivateKey: requireAccount ? required('DRIPWISE_AGENT_PRIVATE_KEY') : process.env.DRIPWISE_AGENT_PRIVATE_KEY,
  // Optional: reuse existing topics instead of creating them on first run
  ledgerTopicId: process.env.DRIPWISE_LEDGER_TOPIC_ID || null,
  plansTopicId: process.env.DRIPWISE_PLANS_TOPIC_ID || null,
  engine: {
    sampleMinutes: number('DRIPWISE_SAMPLE_MINUTES', 30),
    // How often the plans topic is checked for buy-now requests (one free mirror read)
    manualSeconds: number('DRIPWISE_MANUAL_SECONDS', 20),
    // Samples in the rolling window the rules compare against
    window: number('DRIPWISE_WINDOW_SAMPLES', 48),
    maxSlippage: number('DRIPWISE_MAX_SLIPPAGE', 0.02),
    minBuyUsd: number('DRIPWISE_MIN_BUY_USD', 1),
    // The operator pays the network fees for every user's buys, so cap how many plans run
    maxUsers: number('DRIPWISE_MAX_USERS', 25),
    // Hard ceiling on any one HBAR movement, enforced by the Agent Kit spend policy. The largest
    // plan buy is $500 at 3×, so honest buys never reach it; a bug or a bad price feed would.
    maxActionUsd: number('DRIPWISE_MAX_ACTION_USD', 1500),
  },
  news: {
    x402Url: process.env.DRIPWISE_NEWS_X402_URL || null,
  },
})
