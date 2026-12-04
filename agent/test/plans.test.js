import { test } from 'node:test'
import assert from 'node:assert/strict'
import { latestPlans, normalizePlan, planMessage } from '../../src/lib/plans.js'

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
