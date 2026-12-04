/**
 * Guardrails between a decision and the money. They can only shrink or hold a buy, never grow
 * it, and they run after the sizing rules so nothing upstream can talk its way past them.
 */

/**
 * @param {Object} input
 * @param {{action: string, usd: number}} input.decision
 * @param {Object} input.limits
 * @param {number} input.limits.dailyCapUsd Most the agent may spend in a UTC day
 * @param {number} input.limits.approvalOverUsd Buys above this wait for the owner's signature
 * @param {number} input.limits.minBuyUsd Below this a buy is not worth the fees
 * @param {Object} input.state
 * @param {number} input.state.spentTodayUsd
 * @param {number} input.state.allowanceLeftUsd What the owner's allowance still covers, in USD
 * @param {boolean} input.state.paused Set by the owner through the control topic
 * @returns {{outcome: 'execute'|'approval'|'skip', usd: number, notes: string[]}}
 */
export const applyGuards = ({ decision, limits, state }) => {
  const notes = []

  if (state.paused) return { outcome: 'skip', usd: 0, notes: ['The owner has paused the agent.'] }
  if (decision.action !== 'buy') return { outcome: 'skip', usd: 0, notes }

  let usd = decision.usd

  const dailyLeft = Math.max(0, limits.dailyCapUsd - state.spentTodayUsd)
  if (usd > dailyLeft) {
    usd = dailyLeft
    notes.push(`Trimmed to the ${limits.dailyCapUsd} USD daily cap.`)
  }

  if (usd > state.allowanceLeftUsd) {
    usd = state.allowanceLeftUsd
    notes.push('Trimmed to what the allowance still covers.')
  }

  usd = Math.floor(usd * 100) / 100
  if (usd < limits.minBuyUsd) {
    notes.push(`Below the ${limits.minBuyUsd} USD minimum after limits, so nothing is bought.`)
    return { outcome: 'skip', usd: 0, notes }
  }

  if (usd > limits.approvalOverUsd) {
    notes.push(`Over the ${limits.approvalOverUsd} USD approval limit, so it waits for the owner's signature.`)
    return { outcome: 'approval', usd, notes }
  }

  return { outcome: 'execute', usd, notes }
}
