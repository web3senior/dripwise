/**
 * Prices read straight from SaucerSwap V2 pools through the QuoterV2 contract, over Hedera's
 * JSON-RPC relay. No price API in between: the number is what the pool would actually pay.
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

/** [tokenA, fee, tokenB] → the packed V2 path */
export const encodePath = (tokenIn, fee, tokenOut) =>
  ethers.solidityPacked(['address', 'uint24', 'address'], [toEvmAddress(tokenIn), fee, toEvmAddress(tokenOut)])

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

/**
 * Finds the fee tier with the deepest WHBAR → token pool by quoting 1 HBAR through each.
 * @returns {Promise<{fee: number, tokensPerHbar: number}|null>}
 */
export const discoverPool = async (network, token) => {
  const oneHbar = 100_000_000n
  let best = null
  for (const fee of FEE_TIERS) {
    const out = await quoteExactInput(network, encodePath(network.whbarToken, fee, token.tokenId), oneHbar)
    if (out && out > 0n && (!best || out > best.out)) best = { fee, out }
  }
  if (!best) return null
  return { fee: best.fee, tokensPerHbar: Number(best.out) / 10 ** token.decimals }
}

/**
 * Price of one whole token in HBAR, quoted for a realistic buy size so thin pools show their
 * true cost rather than the marginal price.
 */
export const priceInHbar = async (network, token, fee, probeHbar = 10) => {
  const amountIn = BigInt(Math.round(probeHbar * 1e8))
  const out = await quoteExactInput(network, encodePath(network.whbarToken, fee, token.tokenId), amountIn)
  if (!out || out === 0n) return null
  const tokens = Number(out) / 10 ** token.decimals
  return probeHbar / tokens
}
