/**
 * Read-only check that the configured tokens have SaucerSwap pools and what they cost.
 * Needs no account: `node agent/scripts/probe-prices.js`
 */

import { getNetwork } from '../hedera/network.js'
import { discoverPool, priceInHbar } from '../hedera/quote.js'
import { hbarUsd } from '../hedera/hbarUsd.js'
import { loadTokens } from '../config.js'

const network = getNetwork()
const usd = await hbarUsd(network).catch(() => null)
console.log(`Network ${network.name} · HBAR ${usd ? `$${usd}` : 'USD price unavailable'}`)

for (const token of loadTokens(network.name)) {
  const pool = await discoverPool(network, token)
  if (!pool) {
    console.log(`${token.symbol.padEnd(8)} no WHBAR pool found`)
    continue
  }
  const price = await priceInHbar(network, token, pool.fee)
  const priceUsd = price && usd ? ` ≈ $${(price * usd).toPrecision(4)}` : ''
  console.log(`${token.symbol.padEnd(8)} fee ${pool.fee} · ${pool.tokensPerHbar.toPrecision(6)} per HBAR · ${price?.toPrecision(6)} HBAR each${priceUsd}`)
}
