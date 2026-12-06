/**
 * One agent cycle for every user:
 *   sample prices → read the plans topic → settle approvals users signed → for each user whose
 *   buy is due, size each token's buy from price, volatility and news, apply that user's limits,
 *   act, and record the decision on HCS.
 * News is scored once per token per cycle and shared by every user, so the AI cost does not grow
 * with the number of users.
 * Budgets are in the funding stablecoin (USDC): a buy pulls that many units from the user's
 * allowance and swaps them on SaucerSwap for HBAR or a token, delivered to the user.
 */

import { randomUUID } from 'node:crypto'
import { decide } from './policy.js'
import { applyGuards } from './guard.js'
import { marketPicture } from './stats.js'
import { headlinesFor, newsRecord } from './news.js'
import { addCost, addSpend, loadState, ownerState, priceSeries, recordPrice, saveState, spentToday } from './state.js'
import { discoverRoute, priceUsd } from '../hedera/quote.js'
import { hbarUsd } from '../hedera/hbarUsd.js'
import { toEvmAddress } from '../hedera/network.js'
import { toUnits } from '../../src/lib/funding.js'
import { LIMITS, latestPlans, manualBuys } from '../../src/lib/plans.js'
import { scoreSentiment } from '../../src/lib/sentiment.js'

const HOUR = 3600 * 1000
const round = (value, digits = 6) => (value === null || value === undefined ? null : Number(value.toPrecision(digits)))

/**
 * USD prices for every token, sampled into state: what $10 of the stablecoin buys along each
 * token's route. Routes are discovered once and remembered.
 */
const samplePrices = async ({ network, funding, tokens, state }) => {
  const prices = {}
  for (const token of tokens) {
    const route = state.routes[token.symbol] ?? (await discoverRoute(network, funding, token))
    if (!route) {
      prices[token.symbol] = null
      continue
    }
    state.routes[token.symbol] = route
    const price = await priceUsd(network, route, funding, token)
    prices[token.symbol] = price
    if (price) recordPrice(state, token.symbol, price)
  }
  return prices
}

/** Active plans, newest message per wallet. In dry-run, one sample plan stands in. */
const loadPlans = async (ctx) => {
  const symbols = ctx.tokens.map((token) => token.symbol)
  if (!ctx.chain) {
    return { '0.0.dry-run': { owner: '0.0.dry-run', tokens: symbols, amountUsd: 10, everyHours: 24, askAboveUsd: 25, dailyCapUsd: 40, active: true } }
  }
  const messages = await ctx.chain.topicMessages(ctx.network, ctx.setup.plansTopicId, 100)
  return latestPlans(messages, symbols)
}

const PUBLISH_ATTEMPTS = 3

/** Records a decision on HCS. Retried, since an unpublished answer leaves the user waiting. */
const publish = async (ctx, record) => {
  ctx.log(record)
  if (!ctx.chain || !ctx.setup?.ledgerTopicId) return null
  for (let attempt = 1; attempt <= PUBLISH_ATTEMPTS; attempt++) {
    try {
      return await ctx.chain.publish({ kit: ctx.kit, topicId: ctx.setup.ledgerTopicId, record })
    } catch (error) {
      ctx.log({ type: 'error', at: Date.now(), stage: 'hcs', attempt, id: record.id, message: error.message })
      if (attempt < PUBLISH_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 2000 * attempt))
    }
  }
  return null
}

/**
 * Pull from the user's allowance and swap, refunding them if the swap fails after the pull.
 * While the user's USDC sits with the agent, `state.inflight` says so (saved to disk), so a crash
 * or restart in between is refunded by recoverInflight instead of being forgotten.
 */
const executeBuy = async (ctx, { state, owner, token, route, units, alreadyFunded = false, meta = {} }) => {
  const { chain, client, config, network, kit, funding } = ctx
  const fees = []
  let pull = null
  if (!alreadyFunded) {
    pull = await chain.pullFromAllowance({ kit, client, funding, ownerId: owner, agentId: config.agentAccountId, units })
    fees.push(pull.feeHbar)
  }
  state.inflight = { owner, token: token.symbol, units, at: Date.now(), id: meta.id ?? null, request: meta.request ?? null, pullTx: pull?.txId ?? null }
  saveState(state)
  const settle = (result) => {
    delete state.inflight
    saveState(state)
    return result
  }
  try {
    const recipientEvm = (await chain.evmAddressOf(network, owner)) ?? toEvmAddress(owner)
    const swap = await chain.swapForToken({ kit, route, token, units, recipientEvm, maxSlippage: config.engine.maxSlippage })
    fees.push(swap.feeHbar)
    return settle({ ok: true, pullTx: pull?.txId ?? null, swapTx: swap.txId, amountOut: swap.amountOut, feesHbar: fees.reduce((a, b) => a + b, 0) })
  } catch (error) {
    const refund = await chain.refundOwner({ kit, funding, ownerId: owner, units }).catch(() => null)
    const result = { ok: false, error: error.message, pullTx: pull?.txId ?? null, refundTx: refund?.txId ?? null, feesHbar: fees.reduce((a, b) => a + b, 0) }
    // A refund that did not go out stays in flight, so the next recovery tries it again
    return refund ? settle(result) : result
  }
}

/**
 * A buy cut off between the pull and the swap (the agent stopped or crashed). If the USDC is
 * still with the agent it goes back to the user; if it is gone, the swap went out, and nothing is
 * refunded twice. Either way the user gets a record, which also answers a pending Buy now.
 */
const recoverInflight = async (ctx, state) => {
  const item = state.inflight
  if (!item || !ctx.chain) return
  const { funding } = ctx
  const usd = item.units / 10 ** funding.decimals
  const record = {
    type: 'decision',
    id: item.id ?? randomUUID().slice(0, 8),
    at: Date.now(),
    owner: item.owner,
    token: item.token,
    ...(item.request ? { manual: true, request: item.request } : {}),
    paidWith: funding.symbol,
    outcome: 'failed',
    usd,
    reasons: [],
    tx: { pull: item.pullTx, swap: null, refund: null },
    costs: { aiUsd: 0, feesHbar: 0 },
  }
  try {
    const held = await ctx.chain.tokenBalance(ctx.network, ctx.config.agentAccountId, funding)
    if (Math.round(held * 10 ** funding.decimals) >= item.units) {
      const refund = await ctx.chain.refundOwner({ kit: ctx.kit, funding, ownerId: item.owner, units: item.units })
      record.tx.refund = refund.txId
      record.reasons.push(`The agent stopped in the middle of this buy, so your ${usd} ${funding.symbol} went back to you.`)
    } else {
      record.reasons.push(`The agent stopped in the middle of this buy. Its ${funding.symbol} is already spent, so the swap most likely went through: check your wallet.`)
    }
  } catch (error) {
    // Left in flight: tried again on the next cycle
    ctx.log({ type: 'error', at: Date.now(), stage: 'recover', owner: item.owner, message: error.message })
    return
  }
  delete state.inflight
  saveState(state)
  await publish(ctx, record)
}

/**
 * Carries out a guarded 'execute' record: the buy, its costs and the user's spend. Shared by the
 * scheduled buy and the manual one, so both move money the same way. Mutates the record.
 */
const carryOut = async (ctx, { state, bucket, record, token, route, units, hbar }) => {
  if (!ctx.chain) {
    record.dryRun = true
    return
  }
  const result = await executeBuy(ctx, { state, owner: record.owner, token, route, units, meta: { id: record.id, request: record.request } })
  record.tx = { pull: result.pullTx, swap: result.swapTx ?? null, refund: result.refundTx ?? null }
  record.costs.feesHbar = round(result.feesHbar, 4)
  addCost(state, result.feesHbar * hbar)
  if (result.ok) {
    record.amountOut = round(result.amountOut)
    addSpend(state, bucket, record.usd)
  } else {
    record.outcome = 'failed'
    record.reasons.push(`The swap failed and the ${ctx.funding.symbol} went back to you: ${result.error}`)
  }
}

/** HBAR needs no association; a token does, or the swap's delivery would fail. Mutates the record. */
const checkReceivable = async (ctx, record, token) => {
  if (record.outcome === 'skip' || !ctx.chain || token.native) return
  const receivable = await ctx.chain.canReceiveToken(ctx.network, record.owner, token.tokenId).catch(() => true)
  if (!receivable) {
    record.outcome = 'skip'
    record.usd = 0
    record.reasons.push(`Your account has not enabled ${token.symbol} yet, so it could not receive the tokens.`)
  }
}

/** Approvals a user signed get executed; expired ones are recorded and dropped */
const settleApprovals = async (ctx, state, hbar) => {
  if (!ctx.chain) return
  const still = []
  for (const item of state.pending) {
    const status = await ctx.chain.scheduleStatus(ctx.network, item.scheduleId).catch(() => 'unknown')
    const base = { id: item.id, at: Date.now(), owner: item.owner, token: item.token, usd: item.usd, scheduleId: item.scheduleId }
    if (status === 'executed') {
      const token = ctx.tokens.find((candidate) => candidate.symbol === item.token)
      const result = await executeBuy(ctx, { state, owner: item.owner, token, route: state.routes[item.token], units: item.units, alreadyFunded: true, meta: { id: item.id } })
      if (result.ok) addSpend(state, ownerState(state, item.owner), item.usd)
      addCost(state, result.feesHbar * hbar)
      await publish(ctx, { type: 'approval-executed', ...base, ...result, amountOut: round(result.amountOut) })
    } else if (status === 'expired' || status === 'deleted') {
      await publish(ctx, { type: 'approval-expired', ...base, status })
    } else {
      still.push(item)
    }
  }
  state.pending = still
}

/** Headlines and a sentiment score for a token, computed at most once per cycle */
const newsFor = async (ctx, cache, token) => {
  if (cache.has(token.symbol)) return cache.get(token.symbol)
  const pending = (async () => {
    let news = { headlines: [], source: 'none', costUsd: 0 }
    try {
      news = await headlinesFor(token, { x402Fetch: ctx.x402Fetch, x402Url: ctx.config.news.x402Url })
    } catch (error) {
      ctx.log({ type: 'error', at: Date.now(), stage: 'news', message: error.message })
    }
    let sentiment = null
    if (ctx.model && news.headlines.length) {
      try {
        sentiment = await scoreSentiment(ctx.model, { token: token.symbol, headlines: news.headlines })
      } catch (error) {
        ctx.log({ type: 'error', at: Date.now(), stage: 'sentiment', message: error.message })
      }
    }
    // What was read, published once per token per cycle: every user's decision points to it by id
    let newsId = null
    if (news.items?.length) {
      const at = Date.now()
      newsId = `news-${token.symbol}-${at}`
      await publish(ctx, newsRecord({ id: newsId, at, token: token.symbol, news, sentiment }))
    }
    return { news, newsId, sentiment, costUsd: (sentiment?.costUsd ?? 0) + news.costUsd, charged: false }
  })()
  cache.set(token.symbol, pending)
  return pending
}

/** One user's due buy across the tokens in their plan */
const runPlan = async (ctx, { plan, state, prices, hbar, newsCache }) => {
  const bucket = ownerState(state, plan.owner)
  const { funding } = ctx
  // A stablecoin allowance is already in dollars
  let allowanceLeftUsd = ctx.chain ? await ctx.chain.tokenAllowanceLeft(ctx.network, plan.owner, ctx.config.agentAccountId, funding) : Number.POSITIVE_INFINITY
  bucket.lastBuyAt = Date.now()

  // No budget left: nothing to record, the dashboard already shows an empty allowance
  if (allowanceLeftUsd <= 0) {
    ctx.log({ type: 'idle', at: Date.now(), owner: plan.owner, reason: 'no allowance' })
    return
  }

  const tokens = ctx.tokens.filter((token) => plan.tokens.includes(token.symbol))
  const limits = { dailyCapUsd: plan.dailyCapUsd, approvalOverUsd: plan.askAboveUsd, minBuyUsd: ctx.config.engine.minBuyUsd }

  for (const token of tokens) {
    const id = randomUUID().slice(0, 8)
    const priceUsd = prices[token.symbol]
    const baseUsd = plan.amountUsd / tokens.length
    const market = marketPicture(priceSeries(state, token.symbol), ctx.config.engine.window)

    if (!priceUsd) {
      await publish(ctx, { type: 'decision', id, at: Date.now(), owner: plan.owner, token: token.symbol, outcome: 'skip', usd: 0, reasons: [`No SaucerSwap route from ${funding.symbol}, so nothing is bought.`] })
      continue
    }

    const scored = await newsFor(ctx, newsCache, token)
    // The shared score is charged to the first user who used it
    const aiCostUsd = scored.charged ? 0 : scored.costUsd
    if (!scored.charged) {
      addCost(state, scored.costUsd)
      scored.charged = true
    }
    const { news, sentiment } = scored

    const decision = decide({ market, sentiment: sentiment?.score ?? null, baseUsd })
    const guarded = applyGuards({ decision, limits, state: { spentTodayUsd: spentToday(bucket), allowanceLeftUsd, paused: false } })

    const record = {
      type: 'decision',
      id,
      at: Date.now(),
      owner: plan.owner,
      token: token.symbol,
      priceUsd: round(priceUsd),
      hbarUsd: round(hbar),
      paidWith: funding.symbol,
      market: { deviation: round(market.deviation, 4), volatility: round(market.volatility, 4), samples: market.samples },
      news: { source: news.source, count: news.headlines.length, top: news.headlines[0] ?? null, id: scored.newsId },
      sentiment: sentiment ? { score: sentiment.score, reason: sentiment.reason, model: sentiment.model } : null,
      multiplier: decision.multiplier,
      reasons: [...decision.reasons, ...guarded.notes],
      outcome: guarded.outcome,
      usd: guarded.usd,
      costs: { aiUsd: round(aiCostUsd, 4), feesHbar: 0 },
    }

    const units = toUnits(guarded.usd, funding.decimals)
    const route = state.routes[token.symbol]

    await checkReceivable(ctx, record, token)

    if (record.outcome === 'execute') {
      await carryOut(ctx, { state, bucket, record, token, route, units, hbar })
      if (record.outcome === 'execute') allowanceLeftUsd -= record.usd
    } else if (record.outcome === 'approval' && ctx.chain) {
      const scheduled = await ctx.chain.scheduleOwnerTransfer({
        kit: ctx.kit,
        funding,
        ownerId: plan.owner,
        agentId: ctx.config.agentAccountId,
        units,
        memo: `dripwise ${id}: buy ${guarded.usd} USD of ${token.symbol}`,
      })
      record.scheduleId = scheduled.scheduleId
      record.expiresAt = scheduled.expiresAt
      state.pending.push({ id, owner: plan.owner, scheduleId: scheduled.scheduleId, token: token.symbol, usd: guarded.usd, units, expiresAt: scheduled.expiresAt })
    }

    await publish(ctx, record)
  }
}

/**
 * Buy-now requests users posted to the plans topic, each run once. The user chose the amount, so
 * nothing is sized; the guards still trim it to their budget and daily cap. It does not move the
 * schedule: the next planned buy comes when it would have anyway.
 * @returns {Promise<number>} how many requests were handled
 */
export const runManualBuys = async (ctx) => {
  if (!ctx.chain || !ctx.setup?.plansTopicId) return 0
  const state = loadState()
  await recoverInflight(ctx, state)
  const symbols = ctx.tokens.map((token) => token.symbol)
  const messages = await ctx.chain.topicMessages(ctx.network, ctx.setup.plansTopicId, 100)
  const buys = manualBuys(messages, symbols, { afterSequence: state.manualSequence ?? 0 })
  if (!buys.length) return 0

  const plans = latestPlans(messages, symbols)
  const hbar = await hbarUsd(ctx.network)
  ctx.kit?.setMaxUsd(ctx.config.engine.maxActionUsd, hbar)
  const { funding } = ctx

  for (const buy of buys) {
    // Marked first: a request is tried once, never retried into a double buy
    state.manualSequence = buy.sequence
    saveState(state)
    const token = ctx.tokens.find((candidate) => candidate.symbol === buy.token)
    const bucket = ownerState(state, buy.owner)
    const record = {
      type: 'decision',
      id: randomUUID().slice(0, 8),
      at: Date.now(),
      owner: buy.owner,
      token: token.symbol,
      manual: true,
      request: buy.sequence,
      priceUsd: round(priceSeries(state, token.symbol).at(-1) ?? null),
      hbarUsd: round(hbar),
      paidWith: funding.symbol,
      multiplier: 1,
      reasons: [`You asked for ${buy.usd} USD of ${token.symbol} now.`],
      outcome: 'skip',
      usd: 0,
      costs: { aiUsd: 0, feesHbar: 0 },
    }
    try {
      const route = state.routes[token.symbol] ?? (await discoverRoute(ctx.network, funding, token))
      if (!route) {
        record.reasons.push(`No SaucerSwap route from ${funding.symbol}, so nothing is bought.`)
      } else {
        state.routes[token.symbol] = route
        const allowanceLeftUsd = await ctx.chain.tokenAllowanceLeft(ctx.network, buy.owner, ctx.config.agentAccountId, funding)
        const guarded = applyGuards({
          decision: { action: 'buy', usd: buy.usd },
          // The request is the user's own signature, so it never waits for another one
          limits: { dailyCapUsd: plans[buy.owner]?.dailyCapUsd ?? LIMITS.maxDailyCapUsd, approvalOverUsd: Number.POSITIVE_INFINITY, minBuyUsd: ctx.config.engine.minBuyUsd },
          state: { spentTodayUsd: spentToday(bucket), allowanceLeftUsd, paused: false },
        })
        record.outcome = guarded.outcome
        record.usd = guarded.usd
        record.reasons.push(...guarded.notes)
        await checkReceivable(ctx, record, token)
        if (record.outcome === 'execute') await carryOut(ctx, { state, bucket, record, token, route, units: toUnits(record.usd, funding.decimals), hbar })
      }
    } catch (error) {
      record.outcome = 'failed'
      record.usd = 0
      record.reasons.push(`Could not buy: ${error.message}`)
    }
    saveState(state)
    await publish(ctx, record)
  }
  return buys.length
}

/**
 * @param {Object} ctx
 * @param {Object} ctx.config from loadConfig()
 * @param {Object|null} ctx.setup topic IDs from ensureSetup(); null in dry-run
 * @param {Object} ctx.network from getNetwork()
 * @param {Object[]} ctx.tokens from loadTokens()
 * @param {Object} ctx.funding from fundingFor(): the stablecoin budgets are in
 * @param {Object|null} ctx.chain Hedera write/read functions; null in dry-run
 * @param {Object|null} ctx.client SDK client; null in dry-run
 * @param {Object|null} ctx.model AIML client; null skips sentiment
 * @param {typeof fetch|null} ctx.x402Fetch
 * @param {(record: object) => void} ctx.log
 * @param {boolean} [ctx.forceBuy] Ignore each plan's schedule (for --once)
 */
export const runCycle = async (ctx) => {
  const state = loadState()
  // HBAR in USD prices the network fees the agent pays; buys are priced from the pools
  const hbar = await hbarUsd(ctx.network)
  // The Agent Kit spend policy refuses any single movement worth more than this
  ctx.kit?.setMaxUsd(ctx.config.engine.maxActionUsd, hbar)
  await recoverInflight(ctx, state)
  const prices = await samplePrices({ network: ctx.network, funding: ctx.funding, tokens: ctx.tokens, state })
  await settleApprovals(ctx, state, hbar)

  const plans = Object.values(await loadPlans(ctx)).filter((plan) => plan.active)
  const due = plans
    .filter((plan) => ctx.forceBuy || Date.now() - ownerState(state, plan.owner).lastBuyAt >= plan.everyHours * HOUR)
    .slice(0, ctx.config.engine.maxUsers)

  const newsCache = new Map()
  for (const plan of due) {
    try {
      await runPlan(ctx, { plan, state, prices, hbar, newsCache })
    } catch (error) {
      ctx.log({ type: 'error', at: Date.now(), stage: 'plan', owner: plan.owner, message: error.message })
    }
    saveState(state)
  }

  saveState(state)
  return { plans: plans.length, due: due.length, prices }
}
