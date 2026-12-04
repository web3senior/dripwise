/**
 * The agent's local memory: price samples, when it last bought, today's spend and approvals it
 * is waiting on. The public record is HCS; this file only saves the agent re-deriving it.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

const DATA_DIR = new URL('../data/', import.meta.url)
const STATE_URL = new URL('state.json', DATA_DIR)
const MAX_SAMPLES = 500

const empty = () => ({ prices: {}, pools: {}, lastBuyAt: 0, spend: { day: '', usd: 0 }, pending: [], totals: { spentUsd: 0, costsUsd: 0 } })

export const loadState = () => {
  try {
    return { ...empty(), ...JSON.parse(readFileSync(STATE_URL, 'utf8')) }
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

const utcDay = (at = Date.now()) => new Date(at).toISOString().slice(0, 10)

export const spentToday = (state) => (state.spend.day === utcDay() ? state.spend.usd : 0)

export const addSpend = (state, usd) => {
  const day = utcDay()
  state.spend = { day, usd: (state.spend.day === day ? state.spend.usd : 0) + usd }
  state.totals.spentUsd += usd
}

export const addCost = (state, usd) => {
  state.totals.costsUsd += usd
}
