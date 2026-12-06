/**
 * The agent's local memory: price samples, and per user when it last bought, today's spend and
 * the approvals it is waiting on. The public record is HCS; this file only saves re-deriving it.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// DRIPWISE_DATA_DIR lets tests use a scratch folder instead of the agent's real memory
const DATA_DIR = process.env.DRIPWISE_DATA_DIR ? pathToFileURL(`${resolve(process.env.DRIPWISE_DATA_DIR)}/`) : new URL('../data/', import.meta.url)
const STATE_URL = new URL('state.json', DATA_DIR)
const MAX_SAMPLES = 500

// routes: symbol → {tokens, fees}, the SaucerSwap route from the funding stablecoin
const empty = () => ({ prices: {}, routes: {}, owners: {}, pending: [], totals: { spentUsd: 0, costsUsd: 0 } })

export const loadState = () => {
  try {
    const saved = JSON.parse(readFileSync(STATE_URL, 'utf8'))
    // `pools` held HBAR-funded fee tiers from before budgets moved to a stablecoin: rediscover
    delete saved.pools
    return { ...empty(), ...saved }
  } catch {
    return empty()
  }
}

/** Atomic write: a crash mid-save never leaves half a file */
export const saveState = (state) => {
  mkdirSync(DATA_DIR, { recursive: true })
  const tmp = new URL('state.json.tmp', DATA_DIR)
  writeFileSync(tmp, JSON.stringify(state, null, 2))
  renameSync(tmp, STATE_URL)
}

export const recordPrice = (state, symbol, priceUsd, at = Date.now()) => {
  const series = (state.prices[symbol] ??= [])
  series.push({ at, priceUsd })
  if (series.length > MAX_SAMPLES) series.splice(0, series.length - MAX_SAMPLES)
}

export const priceSeries = (state, symbol) => (state.prices[symbol] ?? []).map((sample) => sample.priceUsd)

/** One user's bucket, created on first use */
export const ownerState = (state, owner) => (state.owners[owner] ??= { lastBuyAt: 0, spend: { day: '', usd: 0 } })

const utcDay = (at = Date.now()) => new Date(at).toISOString().slice(0, 10)

export const spentToday = (bucket) => (bucket.spend.day === utcDay() ? bucket.spend.usd : 0)

export const addSpend = (state, bucket, usd) => {
  const day = utcDay()
  bucket.spend = { day, usd: (bucket.spend.day === day ? bucket.spend.usd : 0) + usd }
  state.totals.spentUsd += usd
}

export const addCost = (state, usd) => {
  state.totals.costsUsd += usd
}
