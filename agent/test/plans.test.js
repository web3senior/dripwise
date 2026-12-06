import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MANUAL_BUY_TTL_MS, buyMessage, latestPlans, manualBuys, normalizeBuy, normalizePlan, planMessage } from '../../src/lib/plans.js'

const allowed = ['SAUCE']

test('a plan round-trips through its message', () => {
  const plan = { tokens: ['SAUCE'], amountUsd: 10, everyHours: 24, askAboveUsd: 25, dailyCapUsd: 40, active: true }
  assert.deepEqual(normalizePlan(JSON.parse(planMessage(plan)), allowed), plan)
})

test('hand-written plans are clamped to what the dashboard allows', () => {
  const plan = normalizePlan({ type: 'plan', tokens: ['SAUCE', 'NOPE'], amountUsd: 99999, everyHours: 1, dailyCapUsd: 1e9, askAboveUsd: 1e9 }, allowed)
  assert.deepEqual(plan.tokens, ['SAUCE'])
  assert.equal(plan.amountUsd, 500)
  assert.equal(plan.everyHours, 24)
  assert.equal(plan.dailyCapUsd, 5000)
  assert.equal(plan.askAboveUsd, 5000)
})

test('not a plan, or nothing tradable, is ignored', () => {
  assert.equal(normalizePlan({ type: 'decision' }, allowed), null)
  assert.equal(normalizePlan({ type: 'plan', tokens: ['NOPE'], amountUsd: 10 }, allowed), null)
})

test('the newest message per paying wallet wins', () => {
  const messages = [
    { payer: '0.0.2', consensusAt: '30', body: { type: 'plan', tokens: ['SAUCE'], amountUsd: 5, active: false } },
    { payer: '0.0.1', consensusAt: '20', body: { type: 'plan', tokens: ['SAUCE'], amountUsd: 20 } },
    { payer: '0.0.2', consensusAt: '10', body: { type: 'plan', tokens: ['SAUCE'], amountUsd: 50 } },
    { payer: '0.0.3', consensusAt: '5', body: null },
  ]
  const plans = latestPlans(messages, allowed)
  assert.deepEqual(Object.keys(plans).sort(), ['0.0.1', '0.0.2'])
  assert.equal(plans['0.0.2'].active, false)
  assert.equal(plans['0.0.2'].amountUsd, 5)
  assert.equal(plans['0.0.1'].savedAt, 20000)
})

test('a buy-now request round-trips and is clamped like a plan', () => {
  assert.deepEqual(normalizeBuy(JSON.parse(buyMessage({ token: 'SAUCE', usd: 20 })), allowed), { token: 'SAUCE', usd: 20 })
  assert.deepEqual(normalizeBuy({ type: 'buy', token: 'SAUCE', usd: 1e9 }, allowed), { token: 'SAUCE', usd: 500 })
  assert.equal(normalizeBuy({ type: 'buy', token: 'NOPE', usd: 5 }, allowed), null)
  assert.equal(normalizeBuy({ type: 'buy', token: 'SAUCE', usd: -5 }, allowed), null)
  assert.equal(normalizeBuy({ type: 'plan', token: 'SAUCE', usd: 5 }, allowed), null)
})

test('only fresh, unseen buy requests run, oldest first, owned by the payer', () => {
  const now = 1_800_000_000_000
  const at = (ms) => String((now - ms) / 1000)
  const message = (sequence, ms, body, payer = '0.0.1') => ({ sequence, consensusAt: at(ms), payer, body })
  const messages = [
    message(9, 1000, { type: 'buy', token: 'SAUCE', usd: 5 }, '0.0.2'),
    message(8, 2000, { type: 'plan', tokens: ['SAUCE'], amountUsd: 10 }),
    message(7, 3000, { type: 'buy', token: 'SAUCE', usd: 15 }),
    message(5, 4000, { type: 'buy', token: 'SAUCE', usd: 25 }),
    message(4, MANUAL_BUY_TTL_MS + 1, { type: 'buy', token: 'SAUCE', usd: 50 }),
  ]
  const buys = manualBuys(messages, allowed, { afterSequence: 5, now })
  assert.deepEqual(buys.map((buy) => [buy.sequence, buy.owner, buy.usd]), [[7, '0.0.1', 15], [9, '0.0.2', 5]])
  // Too old to replay even when never seen
  assert.deepEqual(manualBuys(messages, allowed, { now }).map((buy) => buy.sequence), [5, 7, 9])
})

test('a buy request never hides the plan before it', () => {
  const messages = [
    { sequence: 2, payer: '0.0.1', body: { type: 'buy', token: 'SAUCE', usd: 5 } },
    { sequence: 1, payer: '0.0.1', body: { type: 'plan', tokens: ['SAUCE'], amountUsd: 10 } },
  ]
  assert.equal(latestPlans(messages, allowed)['0.0.1'].amountUsd, 10)
})
