import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildLedger } from '../../src/lib/ledgerModel.js'

const msg = (sequence, body) => ({ sequence, consensusAt: String(sequence), body })

// Newest first, as the mirror node returns them
const messages = [
  msg(5, { type: 'approval-executed', id: 'a1', token: 'SAUCE', usd: 30, ok: true, amountOut: 1500, feesHbar: 0.4 }),
  msg(4, { type: 'decision', id: 'b2', token: 'SAUCE', outcome: 'approval', usd: 40, scheduleId: '0.0.9', reasons: ['Big dip.'] }),
  msg(3, { type: 'decision', id: 'a1', token: 'SAUCE', outcome: 'approval', usd: 30, scheduleId: '0.0.8', reasons: ['Dip.'] }),
  msg(2, { type: 'decision', id: 'x1', token: 'SAUCE', outcome: 'skip', usd: 0, reasons: ['Bad news.'], priceUsd: 0.002 }),
  msg(1, { type: 'decision', id: 'x0', token: 'SAUCE', outcome: 'execute', usd: 10, amountOut: 500, priceUsd: 0.001, costs: { aiUsd: 0.001, feesHbar: 0.5 } }),
  { sequence: 0, body: null, text: 'not json' },
]

test('folds decisions, approvals and totals', () => {
  const ledger = buildLedger(messages, { hbarUsd: 0.05 })
  assert.equal(ledger.decisions.length, 4)
  assert.deepEqual(ledger.approvals.map((item) => item.id), ['b2'])
  assert.equal(ledger.totals.spentUsd, 40)
  assert.equal(ledger.totals.buys, 2)
  assert.equal(ledger.totals.skips, 1)
  assert.equal(ledger.totals.received.SAUCE, 2000)
  assert.ok(Math.abs(ledger.totals.costsUsd - (0.001 + 0.9 * 0.05)) < 1e-9)
  assert.deepEqual(ledger.prices.SAUCE, [0.001, 0.002])
})

test('empty topic gives an empty ledger', () => {
  const ledger = buildLedger([])
  assert.equal(ledger.decisions.length, 0)
  assert.equal(ledger.lastDecisionAt, null)
})

test('a decision shows the news record it cites', () => {
  const ledger = buildLedger([
    msg(3, { type: 'decision', id: 'd1', token: 'SAUCE', outcome: 'execute', usd: 10, reasons: ['Calm.'], news: { source: 'rss', count: 2, top: 'A', id: 'news-1' } }),
    msg(2, {
      type: 'news',
      id: 'news-1',
      token: 'SAUCE',
      source: 'rss',
      count: 2,
      sentiment: { score: 0.1, reason: 'Routine news.' },
      items: [
        { title: 'A', url: 'https://example.com/a', source: 'Example' },
        { title: 'B', url: 'javascript:alert(1)', source: 'Example' },
      ],
    }),
  ])
  const [row] = ledger.decisions
  assert.equal(row.news.summary, 'Routine news.')
  assert.deepEqual(row.news.items.map((item) => item.url), ['https://example.com/a', null])
})

test('a decision without a news record still shows its top headline', () => {
  const ledger = buildLedger([msg(1, { type: 'decision', id: 'd0', token: 'SAUCE', outcome: 'skip', usd: 0, news: { source: 'rss', count: 1, top: 'Only this' } })])
  assert.equal(ledger.decisions[0].news, null)
  assert.equal(ledger.decisions[0].headline, 'Only this')
})
