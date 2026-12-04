/**
 * Backtest: Dripwise's sizing rules against plain DCA on real daily prices.
 *
 * Honest limits, stated in the output too:
 *   - Price rules only. There is no archive of what the agent would have read, so news is neutral.
 *   - Daily closes from CoinGecko, one buy a day, no fees or slippage for either strategy.
 *   - Smart DCA spends a different total than plain DCA, so the fair comparison is the average
 *     cost per token and the return on what each actually spent.
 *
 *   pnpm backtest            uses cached prices in backtest/data, fetching any that are missing
 *   pnpm backtest --refresh  refetches
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { decide } from '../agent/core/policy.js'
import { marketPicture } from '../agent/core/stats.js'

const ASSETS = [
  { symbol: 'HBAR', coingeckoId: 'hedera-hashgraph' },
  { symbol: 'SAUCE', coingeckoId: 'saucerswap' },
]
const DAYS = 365
const BASE_USD = 10
const WINDOW = 14
const DATA_DIR = new URL('./data/', import.meta.url)
const refresh = process.argv.includes('--refresh')

const loadPrices = async ({ symbol, coingeckoId }) => {
  const file = new URL(`${symbol.toLowerCase()}.json`, DATA_DIR)
  if (!refresh && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  const url = `https://api.coingecko.com/api/v3/coins/${coingeckoId}/market_chart?vs_currency=usd&days=${DAYS}&interval=daily`
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`CoinGecko ${response.status} for ${symbol}`)
  const { prices } = await response.json()
  const series = prices.map(([at, price]) => ({ at, price }))
  mkdirSync(DATA_DIR, { recursive: true })
  writeFileSync(file, JSON.stringify(series))
  return series
}

const simulate = (series) => {
  const plain = { spent: 0, units: 0 }
  const smart = { spent: 0, units: 0, skipped: 0, multipliers: {} }
  const curve = []

  series.forEach((day, index) => {
    const history = series.slice(0, index + 1).map((point) => point.price)
    plain.spent += BASE_USD
    plain.units += BASE_USD / day.price

    const decision = decide({ market: marketPicture(history, WINDOW), sentiment: null, baseUsd: BASE_USD })
    smart.multipliers[decision.multiplier] = (smart.multipliers[decision.multiplier] ?? 0) + 1
    if (decision.action === 'buy') {
      smart.spent += decision.usd
      smart.units += decision.usd / day.price
    } else {
      smart.skipped += 1
    }

    curve.push({
      at: day.at,
      price: day.price,
      plainAvg: plain.spent / plain.units,
      smartAvg: smart.units ? smart.spent / smart.units : null,
    })
  })

  const last = series.at(-1).price
  const summarize = (side) => ({
    spentUsd: Math.round(side.spent * 100) / 100,
    units: side.units,
    avgCost: side.spent / side.units,
    valueUsd: Math.round(side.units * last * 100) / 100,
    returnPct: (side.units * last) / side.spent - 1,
  })
  const plainSummary = summarize(plain)
  const smartSummary = { ...summarize(smart), skipped: smart.skipped, multipliers: smart.multipliers }

  return {
    days: series.length,
    from: series[0].at,
    to: series.at(-1).at,
    lastPrice: last,
    plain: plainSummary,
    smart: smartSummary,
    // Positive = smart paid less per token than plain
    avgCostEdge: plainSummary.avgCost / smartSummary.avgCost - 1,
    // Thinned to weekly points so the dashboard chart stays light
    curve: curve.filter((_, index) => index % 7 === 0 || index === curve.length - 1),
  }
}

const results = { generatedAt: Date.now(), method: { baseUsd: BASE_USD, windowDays: WINDOW, news: 'neutral (no historical archive)', fees: 'excluded' }, assets: {} }

for (const asset of ASSETS) {
  try {
    const series = await loadPrices(asset)
    results.assets[asset.symbol] = simulate(series)
  } catch (error) {
    console.error(`${asset.symbol}: ${error.message}`)
  }
}

writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2))

const pct = (value) => `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}%`
for (const [symbol, result] of Object.entries(results.assets)) {
  console.log(`\n${symbol}: ${result.days} days`)
  console.log(`  plain DCA   spent $${result.plain.spentUsd}  avg cost ${result.plain.avgCost.toPrecision(4)}  return ${pct(result.plain.returnPct)}`)
  console.log(`  Dripwise    spent $${result.smart.spentUsd}  avg cost ${result.smart.avgCost.toPrecision(4)}  return ${pct(result.smart.returnPct)}  skipped ${result.smart.skipped}`)
  console.log(`  Dripwise paid ${pct(result.avgCostEdge)} ${result.avgCostEdge >= 0 ? 'less' : 'more'} per token`)
}
console.log('\nPrice rules only: news is neutral (no historical archive). Fees excluded for both.')
