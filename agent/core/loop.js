/**
 * One agent cycle for every user:
 *   sample prices → read the plans topic → settle approvals users signed → for each user whose
 *   buy is due, size each token's buy from price, volatility and news, apply that user's limits,
 *   act, and record the decision on HCS.
 * News is scored once per token per cycle and shared by every user, so the AI cost does not grow
 * with the number of users.
 */

import { randomUUID } from 'node:crypto'
import { decide } from './policy.js'
import { applyGuards } from './guard.js'
import { marketPicture } from './stats.js'
import { headlinesFor } from './news.js'
import { addCost, addSpend, loadState, ownerState, priceSeries, recordPrice, saveState, spentToday } from './state.js'
import { discoverPool, priceInHbar } from '../hedera/quote.js'
import { hbarUsd } from '../hedera/hbarUsd.js'
import { toEvmAddress } from '../hedera/network.js'
import { latestPlans } from '../../src/lib/plans.js'
import { scoreSentiment } from '../../src/lib/sentiment.js'

const HOUR = 3600 * 1000
const round = (value, digits = 6) => (value === null || value === undefined ? null : Number(value.toPrecision(digits)))

/** Prices for every token, sampled into state. Pools are discovered once and remembered. */
const samplePrices = async ({ network, tokens, state, hbar }) => {
  const prices = {}
  for (const token of tokens) {
    const pool = state.pools[token.symbol] ?? (await discoverPool(network, token))
    if (!pool) {
      prices[token.symbol] = null
      continue
    }
    state.pools[token.symbol] = { fee: pool.fee }
    const priceHbar = await priceInHbar(network, token, pool.fee)
    if (priceHbar) {
      prices[token.symbol] = priceHbar * hbar
      recordPrice(state, token.symbol, prices[token.symbol])
    }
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

const publish = async (ctx, record) => {
  ctx.log(record)
  if (ctx.chain && ctx.setup?.ledgerTopicId) {
    try {
      return await ctx.chain.publish({ kit: ctx.kit, topicId: ctx.setup.ledgerTopicId, record })
    } catch (error) {
      ctx.log({ type: 'error', at: Date.now(), stage: 'hcs', message: error.message })
    }
  }
  return null
}

/** Pull from the user's allowance and swap, refunding them if the swap fails after the pull */
const executeBuy = async (ctx, { owner, token, fee, tinybar, alreadyFunded = false }) => {
  const { chain, client, config, network, kit } = ctx
  const fees = []
  let pull = null
  if (!alreadyFunded) {
    pull = await chain.pullFromAllowance({ kit, client, ownerId: owner, agentId: config.agentAccountId, tinybar })
    fees.push(pull.feeHbar)
  }
  const recipientEvm = (await chain.evmAddressOf(network, owner)) ?? toEvmAddress(owner)
  try {
    const swap = await chain.swapHbarForToken({ kit, token, fee, tinybar, recipientEvm, maxSlippage: config.engine.maxSlippage })
    fees.push(swap.feeHbar)
    return { ok: true, pullTx: pull?.txId ?? null, swapTx: swap.txId, amountOut: swap.amountOut, feesHbar: fees.reduce((a, b) => a + b, 0) }
  } catch (error) {
    const refund = await chain.refundOwner({ kit, ownerId: owner, tinybar }).catch(() => null)
    return { ok: false, error: error.message, pullTx: pull?.txId ?? null, refundTx: refund?.txId ?? null, feesHbar: fees.reduce((a, b) => a + b, 0) }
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
      const result = await executeBuy(ctx, { owner: item.owner, token, fee: item.fee, tinybar: item.tinybar, alreadyFunded: true })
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
    return { news, sentiment, costUsd: (sentiment?.costUsd ?? 0) + news.costUsd, charged: false }
  })()
  cache.set(token.symbol, pending)
  return pending
}

/** One user's due buy across the tokens in their plan */
const runPlan = async (ctx, { plan, state, prices, hbar, newsCache }) => {
  const bucket = ownerState(state, plan.owner)
  const allowanceLeftHbar = ctx.chain ? await ctx.chain.hbarAllowanceLeft(ctx.network, plan.owner, ctx.config.agentAccountId) : Number.POSITIVE_INFINITY
  bucket.lastBuyAt = Date.now()

  // No budget left: nothing to record, the dashboard already shows an empty allowance
  if (allowanceLeftHbar <= 0) {
    ctx.log({ type: 'idle', at: Date.now(), owner: plan.owner, reason: 'no allowance' })
    return
  }

  let allowanceLeftUsd = allowanceLeftHbar * hbar
  const tokens = ctx.tokens.filter((token) => plan.tokens.includes(token.symbol))
  const limits = { dailyCapUsd: plan.dailyCapUsd, approvalOverUsd: plan.askAboveUsd, minBuyUsd: ctx.config.engine.minBuyUsd }

  for (const token of tokens) {
    const id = randomUUID().slice(0, 8)
    const priceUsd = prices[token.symbol]
    const baseUsd = plan.amountUsd / tokens.length
    const market = marketPicture(priceSeries(state, token.symbol), ctx.config.engine.window)

    if (!priceUsd) {
      await publish(ctx, { type: 'decision', id, at: Date.now(), owner: plan.owner, token: token.symbol, outcome: 'skip', usd: 0, reasons: ['No SaucerSwap pool price, so nothing is bought.'] })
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
      market: { deviation: round(market.deviation, 4), volatility: round(market.volatility, 4), samples: market.samples },
      news: { source: news.source, count: news.headlines.length, top: news.headlines[0] ?? null },
      sentiment: sentiment ? { score: sentiment.score, reason: sentiment.reason, model: sentiment.model } : null,
      multiplier: decision.multiplier,
      reasons: [...decision.reasons, ...guarded.notes],
      outcome: guarded.outcome,
      usd: guarded.usd,
      costs: { aiUsd: round(aiCostUsd, 4), feesHbar: 0 },
    }

    const tinybar = Math.round((guarded.usd / hbar) * 1e8)
    const fee = state.pools[token.symbol]?.fee

    if (guarded.outcome !== 'skip' && ctx.chain) {
      const receivable = await ctx.chain.canReceiveToken(ctx.network, plan.owner, token.tokenId).catch(() => true)
      if (!receivable) {
        record.outcome = 'skip'
        record.usd = 0
        record.reasons.push(`Your account has not enabled ${token.symbol} yet, so it could not receive the tokens.`)
      }
    }

    if (record.outcome === 'execute') {
      if (ctx.chain) {
        const result = await executeBuy(ctx, { owner: plan.owner, token, fee, tinybar })
        record.tx = { pull: result.pullTx, swap: result.swapTx ?? null, refund: result.refundTx ?? null }
        record.costs.feesHbar = round(result.feesHbar, 4)
        addCost(state, result.feesHbar * hbar)
        if (result.ok) {
          record.amountOut = round(result.amountOut)
          addSpend(state, bucket, guarded.usd)
          allowanceLeftUsd -= guarded.usd
        } else {
          record.outcome = 'failed'
          record.reasons.push(`The swap failed and the HBAR went back to you: ${result.error}`)
        }
      } else {
        record.dryRun = true
      }
    } else if (record.outcome === 'approval' && ctx.chain) {
      const scheduled = await ctx.chain.scheduleOwnerTransfer({
        kit: ctx.kit,
        ownerId: plan.owner,
        agentId: ctx.config.agentAccountId,
        tinybar,
        memo: `dripwise ${id}: buy ${guarded.usd} USD of ${token.symbol}`,
      })
      record.scheduleId = scheduled.scheduleId
      record.expiresAt = scheduled.expiresAt
      state.pending.push({ id, owner: plan.owner, scheduleId: scheduled.scheduleId, token: token.symbol, usd: guarded.usd, tinybar, fee, expiresAt: scheduled.expiresAt })
    }

    await publish(ctx, record)
  }
}

/**
 * @param {Object} ctx
 * @param {Object} ctx.config from loadConfig()
 * @param {Object|null} ctx.setup topic IDs from ensureSetup(); null in dry-run
 * @param {Object} ctx.network from getNetwork()
 * @param {Object[]} ctx.tokens from loadTokens()
 * @param {Object|null} ctx.chain Hedera write/read functions; null in dry-run
 * @param {Object|null} ctx.client SDK client; null in dry-run
 * @param {Object|null} ctx.model AIML client; null skips sentiment
 * @param {typeof fetch|null} ctx.x402Fetch
 * @param {(record: object) => void} ctx.log
 * @param {boolean} [ctx.forceBuy] Ignore each plan's schedule (for --once)
 */
export const runCycle = async (ctx) => {
  const state = loadState()
  const hbar = await hbarUsd(ctx.network)
  // The Agent Kit spend policy refuses any single HBAR movement worth more than this
  ctx.kit?.setMaxUsd(ctx.config.engine.maxActionUsd, hbar)
  const prices = await samplePrices({ network: ctx.network, tokens: ctx.tokens, state, hbar })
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
