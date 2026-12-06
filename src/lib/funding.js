/**
 * @file lib/funding.js
 * @description The stablecoin users fund their budget with, per network. Users approve an
 * allowance in it; the agent pulls one buy's worth at a time and swaps it on SaucerSwap. Shared by
 * the agent and the site, so plain ESM with no Next.js imports.
 *
 * Both are Circle's USDC as listed on the mirror node (6 decimals). The testnet one is the token
 * SaucerSwap's testnet pools trade; check a new one with `node agent/scripts/probe-prices.js`.
 * USDC is taken as worth exactly $1, so a budget of 300 USDC is a $300 budget.
 */

export const FUNDING = {
  testnet: { symbol: 'USDC', name: 'USD Coin', tokenId: '0.0.429274', decimals: 6 },
  mainnet: { symbol: 'USDC', name: 'USD Coin', tokenId: '0.0.456858', decimals: 6 },
}

/** @param {string} network 'testnet' | 'mainnet' */
export const fundingFor = (network) => FUNDING[network] ?? FUNDING.testnet

/** $12.34 → 12340000 smallest units of a 6-decimal stablecoin */
export const toUnits = (usd, decimals) => Math.round(usd * 10 ** decimals)

/** 12340000 → 12.34 */
export const fromUnits = (units, decimals) => Number(units) / 10 ** decimals
