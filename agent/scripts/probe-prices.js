/**
 * Read-only check that every configured token has a SaucerSwap route from the funding stablecoin,
 * and what $10 of it buys. Needs no account: `node agent/scripts/probe-prices.js`
 */

import { getNetwork } from '../hedera/network.js'
import { discoverRoute, priceUsd } from '../hedera/quote.js'
import { loadTokens } from '../config.js'
import { fundingFor } from '../../src/lib/funding.js'

const network = getNetwork()
const funding = fundingFor(network.name)
console.log(`Network ${network.name} · budgets in ${funding.symbol} ${funding.tokenId} · relay ${network.jsonRpc}`)

for (const token of loadTokens(network.name)) {
  const route = await discoverRoute(network, funding, token)
  if (!route) {
    console.log(`${token.symbol.padEnd(8)} no route from ${funding.symbol} (no pool, or the relay refuses the quoter)`)
    continue
  }
  const price = await priceUsd(network, route, funding, token)
  const hops = route.fees.map((fee) => `fee ${fee}`).join(' → ')
  console.log(`${token.symbol.padEnd(8)} ${route.tokens.join(' → ')} (${hops}) · $${price?.toPrecision(4)} each`)
}
