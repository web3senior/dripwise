/**
 * @file lib/ledgerModel.js
 * @description Folds the agent's HCS records (newest first, as the mirror returns them) into what
 * the dashboard shows. Pure, so the preview data and the live topic go through the same code.
 */

const sum = (values) => values.reduce((total, value) => total + (Number(value) || 0), 0)

// Feed links are outside input and end up in an <a href>: plain web links only
const webUrl = (value) => (/^https?:\/\//i.test(String(value ?? '')) ? value : null)

/** A `news` record → what was read: headlines (with links where the feed gave one) and the model's summary */
const toNews = (record) => ({
  source: record.source ?? null,
  count: record.count ?? 0,
  summary: record.sentiment?.reason ?? null,
  items: (record.items ?? [])
    .filter((item) => item?.title)
    .map((item) => ({ title: String(item.title), url: webUrl(item.url), source: item.source ?? null })),
})

/** One HCS decision record → one feed row */
const toRow = (record, message, newsById = new Map()) => ({
  id: record.id,
  owner: record.owner ?? null,
  at: record.at,
  token: record.token,
  outcome: record.outcome ?? record.action ?? 'skip',
  usd: record.usd ?? 0,
  multiplier: record.multiplier ?? 0,
  // How far the price sat from its rolling mean: -0.11 is 11% under
  deviation: record.market?.deviation ?? null,
  reason: (record.reasons ?? []).join(' '),
  sentiment: record.sentiment?.score ?? null,
  sentimentReason: record.sentiment?.reason ?? null,
  headline: record.news?.top ?? null,
  news: newsById.get(record.news?.id) ?? null,
  amountOut: record.amountOut ?? null,
  // A buy-now the user asked for, and the plans-topic message it answered
  manual: record.manual === true,
  request: record.request ?? null,
  swapTx: record.tx?.swap ?? null,
  scheduleId: record.scheduleId ?? null,
  sequence: message?.sequence ?? null,
  consensusAt: message?.consensusAt ?? null,
})

/**
 * @param {{body: object|null, sequence?: number, consensusAt?: string}[]} messages Newest first
 * @param {{hbarUsd?: number}} [options]
 */
export const buildLedger = (messages, { hbarUsd = 0 } = {}) => {
  const records = messages.filter((message) => message.body && typeof message.body === 'object')
  // News records are published before the decisions that cite them, so collect them first
  const newsById = new Map(records.filter((message) => message.body.type === 'news' && message.body.id).map((message) => [message.body.id, toNews(message.body)]))
  const decisions = []
  const settled = new Map()
  const executedApprovals = []

  for (const message of records) {
    const record = message.body
    if (record.type === 'decision') decisions.push(toRow(record, message, newsById))
    if (record.type === 'approval-executed' || record.type === 'approval-expired') {
      settled.set(record.id, record.type)
      if (record.type === 'approval-executed' && record.ok) executedApprovals.push(record)
    }
  }

  const approvals = decisions
    .filter((row) => row.outcome === 'approval' && !settled.has(row.id))
    .map((row) => ({
      id: row.id,
      token: row.token,
      usd: row.usd,
      scheduleId: row.scheduleId,
      reason: row.reason,
      at: row.at,
      deviation: row.deviation,
      sentiment: row.sentiment,
      news: row.news,
      headline: row.headline,
    }))

  const bought = decisions.filter((row) => row.outcome === 'execute')
  const allBodies = records.map((message) => message.body)
  const aiUsd = sum(allBodies.map((body) => body.costs?.aiUsd))
  const feesHbar = sum(allBodies.map((body) => body.costs?.feesHbar ?? body.feesHbar))

  const received = {}
  for (const row of bought) received[row.token] = (received[row.token] ?? 0) + (row.amountOut ?? 0)
  for (const record of executedApprovals) received[record.token] = (received[record.token] ?? 0) + (record.amountOut ?? 0)

  // Oldest first, for sparklines
  const prices = {}
  for (const message of [...records].reverse()) {
    const body = message.body
    if (body.type === 'decision' && body.priceUsd) (prices[body.token] ??= []).push(body.priceUsd)
  }

  return {
    decisions,
    approvals,
    totals: {
      spentUsd: sum(bought.map((row) => row.usd)) + sum(executedApprovals.map((record) => record.usd)),
      buys: bought.length + executedApprovals.length,
      skips: decisions.filter((row) => row.outcome === 'skip').length,
      aiUsd,
      feesHbar,
      costsUsd: aiUsd + feesHbar * hbarUsd,
      received,
    },
    prices,
    // The schedule counts from the last planned buy; a buy-now does not move it
    lastDecisionAt: decisions.find((row) => !row.manual)?.at ?? null,
  }
}
