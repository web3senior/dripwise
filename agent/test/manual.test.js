import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// A scratch folder for the agent's state, set before the loop (and state.js) load
const dataDir = mkdtempSync(path.join(tmpdir(), 'dripwise-manual-'))
process.env.DRIPWISE_DATA_DIR = dataDir
const { runManualBuys } = await import('../core/loop.js')
after(() => rmSync(dataDir, { recursive: true, force: true }))

// HBAR price for fee accounting: CoinGecko refuses, the mirror answers $0.05
const realFetch = globalThis.fetch
globalThis.fetch = async (url) => {
  if (String(url).includes('exchangerate')) return { ok: true, json: async () => ({ current_rate: { cent_equivalent: 5, hbar_equivalent: 1 } }) }
  return { ok: false, status: 500, json: async () => ({}) }
}
after(() => {
  globalThis.fetch = realFetch
})

const OWNER = '0.0.7007'
const ROUTE = { tokens: ['0.0.429274', '0.0.15058'], fees: [1500] }

const writeState = (extra = {}) =>
  writeFileSync(path.join(dataDir, 'state.json'), JSON.stringify({ prices: { HBAR: [{ at: 1, priceUsd: 0.05 }] }, routes: { HBAR: ROUTE }, owners: {}, pending: [], totals: { spentUsd: 0, costsUsd: 0 }, ...extra }))
const readState = () => JSON.parse(readFileSync(path.join(dataDir, 'state.json'), 'utf8'))

beforeEach(() => writeState())

/** A fake Hedera: the plans topic holds `messages`, the owner has `allowanceUsd` left */
const makeCtx = ({ messages, allowanceUsd = 100, heldUsd = 0, swapFails = false, refundFails = false }) => {
  const calls = { pulls: [], swaps: [], refunds: [], published: [] }
  const chain = {
    topicMessages: async () => messages,
    tokenAllowanceLeft: async () => allowanceUsd,
    pullFromAllowance: async ({ ownerId, units }) => {
      calls.pulls.push({ ownerId, units })
      return { txId: 'pull', feeHbar: 0.001 }
    },
    swapForToken: async ({ units, route }) => {
      calls.swaps.push({ units, route })
      if (swapFails) throw new Error('No SaucerSwap quote')
      return { txId: 'swap', amountOut: 400, feeHbar: 0.01 }
    },
    refundOwner: async ({ ownerId, units }) => {
      if (refundFails) throw new Error('refund failed')
      calls.refunds.push({ ownerId, units })
      return { txId: 'refund' }
    },
    tokenBalance: async () => heldUsd,
    evmAddressOf: async () => null,
    canReceiveToken: async () => true,
    publish: async ({ record }) => calls.published.push(record),
  }
  const ctx = {
    network: { name: 'testnet', mirror: 'http://mirror.test' },
    tokens: [{ symbol: 'HBAR', native: true, tokenId: null, decimals: 8 }],
    funding: { symbol: 'USDC', tokenId: '0.0.429274', decimals: 6 },
    setup: { plansTopicId: '0.0.2', ledgerTopicId: '0.0.3' },
    config: { agentAccountId: '0.0.5005', engine: { maxActionUsd: 1500, minBuyUsd: 1, maxSlippage: 0.02 } },
    kit: { setMaxUsd: () => {} },
    chain,
    log: () => {},
  }
  return { ctx, calls }
}

const now = () => String(Date.now() / 1000)
const buyAsk = (sequence, usd, payer = OWNER) => ({ sequence, consensusAt: now(), payer, body: { type: 'buy', token: 'HBAR', usd } })
const plan = (sequence, dailyCapUsd) => ({ sequence, consensusAt: now(), payer: OWNER, body: { type: 'plan', tokens: ['HBAR'], amountUsd: 10, dailyCapUsd, askAboveUsd: 25 } })

test('a buy-now pulls exactly what was asked, swaps it, and records it once', async () => {
  const { ctx, calls } = makeCtx({ messages: [buyAsk(4, 20)] })
  assert.equal(await runManualBuys(ctx), 1)
  assert.deepEqual(calls.pulls, [{ ownerId: OWNER, units: 20_000_000 }])
  assert.deepEqual(calls.swaps, [{ units: 20_000_000, route: ROUTE }])
  const [record] = calls.published
  assert.equal(record.outcome, 'execute')
  assert.equal(record.manual, true)
  assert.equal(record.request, 4)
  assert.equal(record.usd, 20)
  assert.equal(record.amountOut, 400)

  // The same request is never filled twice
  assert.equal(await runManualBuys(ctx), 0)
  assert.equal(calls.pulls.length, 1)
})

test('a buy-now above the ask-first limit still runs: the request is the signature', async () => {
  const { ctx, calls } = makeCtx({ messages: [buyAsk(5, 100), plan(3, 500)] })
  await runManualBuys(ctx)
  assert.equal(calls.published[0].outcome, 'execute')
  assert.equal(calls.pulls[0].units, 100_000_000)
})

test('a buy-now is trimmed to the budget left and to the daily cap', async () => {
  const trimmed = makeCtx({ messages: [buyAsk(4, 20)], allowanceUsd: 7 })
  await runManualBuys(trimmed.ctx)
  assert.equal(trimmed.calls.pulls[0].units, 7_000_000)

  const capped = makeCtx({ messages: [buyAsk(6, 25), plan(3, 12)] })
  await runManualBuys(capped.ctx)
  // $7 already went out today, so a $12 daily cap leaves $5
  assert.equal(capped.calls.pulls[0].units, 5_000_000)
})

test('with no budget left a buy-now is recorded as skipped and moves nothing', async () => {
  const { ctx, calls } = makeCtx({ messages: [buyAsk(4, 20)], allowanceUsd: 0 })
  await runManualBuys(ctx)
  assert.equal(calls.pulls.length, 0)
  assert.equal(calls.published[0].outcome, 'skip')
})

const INFLIGHT = { owner: OWNER, token: 'HBAR', units: 2_000_000, at: 1, id: 'cut0ff', request: 4, pullTx: 'pull' }

test('a buy cut off after the pull is refunded on restart, and answers the request', async () => {
  writeState({ inflight: INFLIGHT, manualSequence: 4 })
  const { ctx, calls } = makeCtx({ messages: [], heldUsd: 2 })
  await runManualBuys(ctx)
  assert.deepEqual(calls.refunds, [{ ownerId: OWNER, units: 2_000_000 }])
  const [record] = calls.published
  assert.equal(record.outcome, 'failed')
  assert.equal(record.request, 4)
  assert.equal(record.tx.refund, 'refund')
  assert.equal(readState().inflight, undefined)

  // Never refunded twice
  await runManualBuys(ctx)
  assert.equal(calls.refunds.length, 1)
})

test('a cut-off buy whose USDC is already gone is not refunded: the swap went out', async () => {
  writeState({ inflight: INFLIGHT, manualSequence: 4 })
  const { ctx, calls } = makeCtx({ messages: [], heldUsd: 0.5 })
  await runManualBuys(ctx)
  assert.equal(calls.refunds.length, 0)
  assert.match(calls.published[0].reasons[0], /check your wallet/)
  assert.equal(readState().inflight, undefined)
})

test('a failed swap whose refund also fails stays in flight for the next recovery', async () => {
  const { ctx, calls } = makeCtx({ messages: [buyAsk(4, 2)], swapFails: true, refundFails: true })
  await runManualBuys(ctx)
  assert.equal(calls.published[0].outcome, 'failed')
  assert.equal(readState().inflight.units, 2_000_000)

  const retry = makeCtx({ messages: [buyAsk(4, 2)], heldUsd: 2 })
  await runManualBuys(retry.ctx)
  assert.deepEqual(retry.calls.refunds, [{ ownerId: OWNER, units: 2_000_000 }])
  assert.equal(retry.calls.pulls.length, 0)
})
