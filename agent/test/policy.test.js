import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decide } from '../core/policy.js'
import { applyGuards } from '../core/guard.js'
import { marketPicture, volatility } from '../core/stats.js'

const market = (deviation, vol = 0.01, samples = 24) => ({ deviation, volatility: vol, samples })

test('calm, neutral market buys base size', () => {
  const result = decide({ market: market(0), sentiment: 0, baseUsd: 10 })
  assert.equal(result.action, 'buy')
  assert.equal(result.multiplier, 1)
  assert.equal(result.usd, 10)
})

test('dips buy more, spikes buy less', () => {
  assert.equal(decide({ market: market(-0.06), sentiment: 0, baseUsd: 10 }).multiplier, 1.5)
  assert.equal(decide({ market: market(-0.12), sentiment: 0, baseUsd: 10 }).multiplier, 2)
  assert.equal(decide({ market: market(0.06), sentiment: 0, baseUsd: 10 }).multiplier, 0.75)
  assert.equal(decide({ market: market(0.15), sentiment: 0, baseUsd: 10 }).multiplier, 0.5)
})

test('clearly negative news skips even on a deep dip', () => {
  const result = decide({ market: market(-0.2), sentiment: -0.8, baseUsd: 10 })
  assert.equal(result.action, 'skip')
  assert.equal(result.usd, 0)
})

test('leaning-negative news halves the size', () => {
  assert.equal(decide({ market: market(0), sentiment: -0.3, baseUsd: 10 }).multiplier, 0.5)
})

test('positive news nudges but never exceeds the cap', () => {
  const result = decide({ market: market(-0.3), sentiment: 0.9, baseUsd: 10 })
  assert.equal(result.multiplier, 2.5)
  assert.ok(result.multiplier <= 3)
})

test('high volatility holds the dip multiplier at 1.5', () => {
  assert.equal(decide({ market: market(-0.2, 0.1), sentiment: 0, baseUsd: 10 }).multiplier, 1.5)
})

test('too few samples ignores price', () => {
  const result = decide({ market: market(-0.3, null, 2), sentiment: 0, baseUsd: 10 })
  assert.equal(result.multiplier, 1)
})

test('missing news is treated as neutral', () => {
  assert.equal(decide({ market: market(0), sentiment: null, baseUsd: 10 }).multiplier, 1)
})

const limits = { dailyCapUsd: 40, approvalOverUsd: 25, minBuyUsd: 1 }
const state = { spentTodayUsd: 0, allowanceLeftUsd: 500, paused: false }

test('guards pass a normal buy through', () => {
  assert.deepEqual(applyGuards({ decision: { action: 'buy', usd: 15 }, limits, state }).outcome, 'execute')
})

test('guards trim to the daily cap', () => {
  const result = applyGuards({ decision: { action: 'buy', usd: 20 }, limits, state: { ...state, spentTodayUsd: 30 } })
  assert.equal(result.usd, 10)
  assert.equal(result.outcome, 'execute')
})

test('guards trim to the allowance', () => {
  const result = applyGuards({ decision: { action: 'buy', usd: 20 }, limits, state: { ...state, allowanceLeftUsd: 4.567 } })
  assert.equal(result.usd, 4.56)
})

test('guards send large buys for approval', () => {
  assert.equal(applyGuards({ decision: { action: 'buy', usd: 30 }, limits, state }).outcome, 'approval')
})

test('guards skip dust and paused agents', () => {
  assert.equal(applyGuards({ decision: { action: 'buy', usd: 0.5 }, limits, state }).outcome, 'skip')
  assert.equal(applyGuards({ decision: { action: 'buy', usd: 10 }, limits, state: { ...state, paused: true } }).outcome, 'skip')
})

test('guards never grow a buy', () => {
  for (const usd of [0, 1, 5, 25, 26, 100]) {
    const result = applyGuards({ decision: { action: 'buy', usd }, limits, state })
    assert.ok(result.usd <= usd)
  }
})

test('market picture measures deviation from the mean', () => {
  const picture = marketPicture([1, 1, 1, 1, 0.9], 5)
  assert.ok(Math.abs(picture.deviation - (0.9 / 0.98 - 1)) < 1e-9)
  assert.equal(volatility([1, 1, 1, 1]), 0)
  assert.equal(volatility([1, 2]), null)
})
