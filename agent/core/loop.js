/**
 * One agent cycle: sample prices → settle approvals the owner signed → if a buy is due, for each
 * token read the news, judge it, size the buy, apply the guards, act, and record it on HCS.
 */

import { randomUUID } from 'node:crypto'
import { decide } from './policy.js'
import { applyGuards } from './guard.js'
import { marketPicture } from './stats.js'
import { headlinesFor } from './news.js'
import { addCost, addSpend, loadState, priceSeries, recordPrice, saveState, spentToday } from './state.js'
import { discoverPool, priceInHbar } from '../hedera/quote.js'
import { hbarUsd } from '../hedera/hbarUsd.js'
import { toEvmAddress } from '../hedera/network.js'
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

/** The owner pauses by posting {"paused": true} to the control topic, which only their key can do */
const readPaused = async ({ ctx }) => {
  if (!ctx.config.controlTopicId || !ctx.chain) return false
  const [latest] = await ctx.chain.topicMessages(ctx.network, ctx.config.controlTopicId, 1)
  return latest?.body?.paused === true
}

const publish = async (ctx, record) => {
  ctx.log(record)
  if (ctx.chain && ctx.config.logTopicId) {
    try {
      return await ctx.chain.publish({ client: ctx.client, topicId: ctx.config.logTopicId, record })
    } catch (error) {
      ctx.log({ type: 'error', at: Date.now(), stage: 'hcs', message: error.message })
    }
  }
  return null
}

/** Pull from the allowance and swap, refunding the owner if the swap fails after the pull */
const executeBuy = async (ctx, { token, fee, tinybar, alreadyFunded = false }) => {
  const { chain, client, config, network } = ctx
  const fees = []
  let pull = null
  if (!alreadyFunded) {
    pull = await chain.pullFromAllowance({ client, ownerId: config.ownerAccountId, agentId: config.agentAccountId, tinybar })
    fees.push(pull.feeHbar)
  }
  const recipientEvm = (await chain.evmAddressOf(network, config.ownerAccountId)) ?? toEvmAddress(config.ownerAccountId)
  try {
    const swap = await chain.swapHbarForToken({ client, network, token, fee, tinybar, recipientEvm, maxSlippage: config.plan.maxSlippage })
    fees.push(swap.feeHbar)
    return { ok: true, pullTx: pull?.txId ?? null, swapTx: swap.txId, amountOut: swap.amountOut, feesHbar: fees.reduce((a, b) => a + b, 0) }
  } catch (error) {
    const refund = await chain.refundOwner({ client, ownerId: config.ownerAccountId, agentId: config.agentAccountId, tinybar }).catch(() => null)
    return { ok: false, error: error.message, pullTx: pull?.txId ?? null, refundTx: refund?.txId ?? null, feesHbar: fees.reduce((a, b) => a + b, 0) }
  }
}

/** Approvals the owner signed get executed; expired ones are recorded and dropped */
const settleApprovals = async (ctx, state, hbar) => {
  if (!ctx.chain) return
  const still = []
  for (const item of state.pending) {
    const status = await ctx.chain.scheduleStatus(ctx.network, item.scheduleId).catch(() => 'unknown')
    if (status === 'executed') {
      const token = ctx.tokens.find((candidate) => candidate.symbol === item.token)
      const result = await executeBuy(ctx, { token, fee: item.fee, tinybar: item.tinybar, alreadyFunded: true })
      if (result.ok) addSpend(state, item.usd)
      addCost(state, result.feesHbar * hbar)
      await publish(ctx, { type: 'approval-executed', id: item.id, at: Date.now(), token: item.token, usd: item.usd, scheduleId: item.scheduleId, ...result })
    } else if (status === 'expired' || status === 'deleted') {
      await publish(ctx, { type: 'approval-expired', id: item.id, at: Date.now(), token: item.token, usd: item.usd, scheduleId: item.scheduleId, status })
    } else {
      still.push(item)
    }
  }
  state.pending = still
}

/**
 * @param {Object} ctx
 * @param {Object} ctx.config from loadConfig()
 * @param {Object} ctx.network from getNetwork()
 * @param {Object[]} ctx.tokens from loadTokens()
 * @param {Object|null} ctx.chain Hedera write/read functions; null in dry-run
 * @param {Object|null} ctx.client SDK client; null in dry-run
 * @param {Object|null} ctx.model AIML client; null skips sentiment
 * @param {typeof fetch|null} ctx.x402Fetch
 * @param {(record: object) => void} ctx.log
 * @param {boolean} [ctx.forceBuy] Ignore the cadence (for --once)
 */
export const runCycle = async (ctx) => {
  const state = loadState()
  const hbar = await hbarUsd(ctx.network)
  const prices = await samplePrices({ network: ctx.network, tokens: ctx.tokens, state, hbar })
  await settleApprovals(ctx, state, hbar)

  const due = ctx.forceBuy || Date.now() - state.lastBuyAt >= ctx.config.plan.cadenceHours * HOUR
  if (!due) {
    saveState(state)
    return { bought: false, prices }
  }

  const paused = await readPaused({ ctx }).catch(() => false)
  const allowanceLeftHbar = ctx.chain
    ? await ctx.chain.hbarAllowanceLeft(ctx.network, ctx.config.ownerAccountId, ctx.config.agentAccountId)
    : Number.POSITIVE_INFINITY
  let allowanceLeftUsd = allowanceLeftHbar * hbar
  const totalWeight = ctx.tokens.reduce((sum, token) => sum + (token.weight ?? 1), 0)

  for (const token of ctx.tokens) {
    const id = randomUUID().slice(0, 8)
    const priceUsd = prices[token.symbol]
    const baseUsd = (ctx.config.plan.baseBuyUsd * (token.weight ?? 1)) / totalWeight
    const market = marketPicture(priceSeries(state, token.symbol), ctx.config.plan.window)

    if (!priceUsd) {
      await publish(ctx, { type: 'decision', id, at: Date.now(), token: token.symbol, action: 'skip', reasons: ['No SaucerSwap pool price, so nothing is bought.'] })
      continue
    }

    // News and judgment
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
    const aiCostUsd = (sentiment?.costUsd ?? 0) + news.costUsd
    addCost(state, aiCostUsd)

    // Rules, then guards
    const decision = decide({ market, sentiment: sentiment?.score ?? null, baseUsd })
    const guarded = applyGuards({
      decision,
      limits: ctx.config.limits,
      state: { spentTodayUsd: spentToday(state), allowanceLeftUsd, paused },
    })

    const record = {
      type: 'decision',
      id,
      at: Date.now(),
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
      const receivable = await ctx.chain.canReceiveToken(ctx.network, ctx.config.ownerAccountId, token.tokenId).catch(() => true)
      if (!receivable) {
        record.outcome = 'skip'
        record.reasons.push(`The owner's account is not associated with ${token.symbol} yet, so it could not receive the tokens.`)
      }
    }

    if (record.outcome === 'execute') {
      if (ctx.chain) {
        const result = await executeBuy(ctx, { token, fee, tinybar })
        record.tx = { pull: result.pullTx, swap: result.swapTx ?? null, refund: result.refundTx ?? null }
        record.costs.feesHbar = round(result.feesHbar, 4)
        addCost(state, result.feesHbar * hbar)
        if (result.ok) {
          record.amountOut = round(result.amountOut)
          addSpend(state, guarded.usd)
          allowanceLeftUsd -= guarded.usd
        } else {
          record.outcome = 'failed'
          record.reasons.push(`Swap failed and the HBAR was returned: ${result.error}`)
        }
      } else {
        record.dryRun = true
      }
    } else if (record.outcome === 'approval' && ctx.chain) {
      const scheduled = await ctx.chain.scheduleOwnerTransfer({
        client: ctx.client,
        ownerId: ctx.config.ownerAccountId,
        agentId: ctx.config.agentAccountId,
        tinybar,
        memo: `dripwise ${id}: buy ${guarded.usd} USD of ${token.symbol}`,
      })
      record.scheduleId = scheduled.scheduleId
      record.expiresAt = scheduled.expiresAt
      state.pending.push({ id, scheduleId: scheduled.scheduleId, token: token.symbol, usd: guarded.usd, tinybar, fee, expiresAt: scheduled.expiresAt })
    }

    const receipt = await publish(ctx, record)
    if (receipt) record.hcs = receipt
  }

  state.lastBuyAt = Date.now()
  saveState(state)
  return { bought: true, prices }
}
