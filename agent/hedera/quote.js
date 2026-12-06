/**
 * Prices read straight from SaucerSwap V2 pools through the QuoterV2 contract, over Hedera's
 * JSON-RPC relay. No price API in between: the number is what a buy would actually pay.
 *
 * Every buy starts from the funding stablecoin (src/lib/funding.js) and goes through WHBAR:
 *   HBAR:   USDC → WHBAR, unwrapped to native HBAR by the router
 *   tokens: USDC → WHBAR → token, one multi-hop swap
 * The public mainnet relay (hashio) refuses calls to the quoter ("contract is blacklisted"), so a
 * mainnet agent needs another relay in HEDERA_JSON_RPC.
 */

import { ethers } from 'ethers'
import { FEE_TIERS, toEvmAddress } from './network.js'

const QUOTER_ABI = [
  'function quoteExactInput(bytes path, uint256 amountIn) returns (uint256 amountOut, uint160[] sqrtPriceX96AfterList, uint32[] initializedTicksCrossedList, uint256 gasEstimate)',
]
const quoter = new ethers.Interface(QUOTER_ABI)

const providers = new Map()
const providerFor = (network) => {
  if (!providers.has(network.jsonRpc)) {
    // batchMaxCount: 1 is SaucerSwap's documented workaround for ethers v6 against the relay
    providers.set(network.jsonRpc, new ethers.JsonRpcProvider(network.jsonRpc, network.chainId, { batchMaxCount: 1, staticNetwork: true }))
  }
  return providers.get(network.jsonRpc)
}

/** (tokenA, feeAB, tokenB[, feeBC, tokenC]) → the packed V2 path */
export const encodePath = (...hops) =>
  ethers.solidityPacked(
    hops.map((_, index) => (index % 2 ? 'uint24' : 'address')),
    hops.map((hop, index) => (index % 2 ? hop : toEvmAddress(hop))),
  )

/** {tokens: [a, b, c], fees: [ab, bc]} → the packed path */
export const routePath = (route) => encodePath(...route.tokens.flatMap((token, index) => (index < route.fees.length ? [token, route.fees[index]] : [token])))

/** @returns {Promise<bigint|null>} amountOut in the output token's smallest unit, or null with no pool */
export const quoteExactInput = async (network, path, amountIn) => {
  try {
    const data = quoter.encodeFunctionData('quoteExactInput', [path, amountIn])
    const result = await providerFor(network).call({ to: toEvmAddress(network.quoter), data })
    return quoter.decodeFunctionResult('quoteExactInput', result).amountOut
  } catch {
    return null
  }
}

/** The fee tier whose tokenIn → tokenOut pool pays the most for amountIn, or null with no pool */
const bestFee = async (network, tokenIn, tokenOut, amountIn) => {
  let best = null
  for (const fee of FEE_TIERS) {
    const out = await quoteExactInput(network, encodePath(tokenIn, fee, tokenOut), amountIn)
    if (out && out > 0n && (!best || out > best.out)) best = { fee, out }
  }
  return best?.fee ?? null
}

/**
 * The route from the funding stablecoin to a token, through the deepest pool at each hop.
 * @param {Object} network from getNetwork()
 * @param {{tokenId: string, decimals: number}} funding from fundingFor()
 * @param {{tokenId: string|null, native?: boolean}} token
 * @returns {Promise<{tokens: string[], fees: number[]}|null>}
 */
export const discoverRoute = async (network, funding, token) => {
  const tenDollars = BigInt(10 * 10 ** funding.decimals)
  const first = await bestFee(network, funding.tokenId, network.whbarToken, tenDollars)
  if (first === null) return null
  if (token.native) return { tokens: [funding.tokenId, network.whbarToken], fees: [first] }
  const second = await bestFee(network, network.whbarToken, token.tokenId, 100_000_000n)
  if (second === null) return null
  return { tokens: [funding.tokenId, network.whbarToken, token.tokenId], fees: [first, second] }
}

/**
 * Price of one whole token in USD: what `probeUsd` of the stablecoin buys along the route, so a
 * thin pool shows its real cost rather than the marginal price.
 */
export const priceUsd = async (network, route, funding, token, probeUsd = 10) => {
  const out = await quoteExactInput(network, routePath(route), BigInt(Math.round(probeUsd * 10 ** funding.decimals)))
  if (!out || out === 0n) return null
  return probeUsd / (Number(out) / 10 ** token.decimals)
}
