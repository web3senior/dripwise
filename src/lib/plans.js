/**
 * @file lib/plans.js
 * @description A user's DCA plan, shared by the agent and the dashboard. Plans live on a public
 * HCS topic: the user's wallet pays for the message, so the mirror node's `payer_account_id`
 * says whose plan it is without any login. The newest message per payer wins, and every field is
 * clamped here, so a hand-written message can never ask for more than the dashboard allows.
 * Plain ESM, no Next.js imports, so the Node agent loads it too.
 */

export const FREQUENCIES = [
  { hours: 6, label: 'Every 6 hours' },
  { hours: 12, label: 'Twice a day' },
  { hours: 24, label: 'Daily' },
  { hours: 168, label: 'Weekly' },
]

export const AMOUNT_PRESETS = [5, 10, 25, 50]

export const LIMITS = {
  minAmountUsd: 1,
  maxAmountUsd: 500,
  maxDailyCapUsd: 5000,
}

// Sizing can reach 3× the base amount on a deep dip, so the defaults leave room for that
export const defaultPlan = (tokens = []) => ({
  tokens: tokens.slice(0, 1),
  amountUsd: 10,
  everyHours: 24,
  askAboveUsd: 25,
  dailyCapUsd: 40,
  active: true,
})

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const money = (value) => Math.round(Number(value) * 100) / 100

/**
 * @param {object} body The parsed HCS message
 * @param {string[]} allowedTokens Token symbols this deployment trades
 * @returns {object|null} A safe plan, or null when the message is not a plan
 */
export const normalizePlan = (body, allowedTokens) => {
  if (!body || body.type !== 'plan') return null
  const tokens = [...new Set(Array.isArray(body.tokens) ? body.tokens : [])].filter((symbol) => allowedTokens.includes(symbol))
  const amountUsd = Number(body.amountUsd)
  if (!tokens.length || !Number.isFinite(amountUsd)) return null
  const amount = money(clamp(amountUsd, LIMITS.minAmountUsd, LIMITS.maxAmountUsd))
  const everyHours = FREQUENCIES.some((option) => option.hours === Number(body.everyHours)) ? Number(body.everyHours) : 24
  const dailyCap = money(clamp(Number(body.dailyCapUsd) || amount * 4, amount, LIMITS.maxDailyCapUsd))
  const askAbove = money(clamp(Number(body.askAboveUsd) || amount * 2.5, LIMITS.minAmountUsd, dailyCap))
  return { tokens, amountUsd: amount, everyHours, askAboveUsd: askAbove, dailyCapUsd: dailyCap, active: body.active !== false }
}

/** The message a wallet posts to save or change its plan */
export const planMessage = (plan) =>
  JSON.stringify({
    v: 1,
    type: 'plan',
    tokens: plan.tokens,
    amountUsd: plan.amountUsd,
    everyHours: plan.everyHours,
    askAboveUsd: plan.askAboveUsd,
    dailyCapUsd: plan.dailyCapUsd,
    active: plan.active,
    at: Date.now(),
  })

/**
 * Latest plan per account from plans-topic messages, newest first as the mirror returns them.
 * @param {{payer: string, body: object|null, consensusAt?: string}[]} messages
 * @returns {Record<string, object>} owner account ID → plan (with `owner` and `savedAt`)
 */
export const latestPlans = (messages, allowedTokens) => {
  const plans = {}
  for (const message of messages) {
    if (!message.payer || plans[message.payer] !== undefined) continue
    const plan = normalizePlan(message.body, allowedTokens)
    if (!plan) continue
    plans[message.payer] = { ...plan, owner: message.payer, savedAt: message.consensusAt ? Number(message.consensusAt) * 1000 : null }
  }
  return plans
}

/** "about $10 of SAUCE, daily" */
export const describePlan = (plan) => {
  const frequency = FREQUENCIES.find((option) => option.hours === plan.everyHours)?.label.toLowerCase() ?? `every ${plan.everyHours} hours`
  return `${plan.tokens.join(' and ')} ${frequency}`
}
