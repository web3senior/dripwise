/**
 * HBAR in USD. CoinGecko first (keyless), then the mirror node's network exchange rate, which is
 * the rate Hedera itself uses for fees. Cached for a minute so one cycle asks once.
 */

let cache = { at: 0, value: null }
const TTL_MS = 60_000

const fromCoinGecko = async () => {
  const response = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=hedera-hashgraph&vs_currencies=usd', {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`CoinGecko ${response.status}`)
  const value = (await response.json())?.['hedera-hashgraph']?.usd
  if (!value) throw new Error('CoinGecko returned no price')
  return value
}

const fromMirror = async (network) => {
  const response = await fetch(`${network.mirror}/api/v1/network/exchangerate`, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`Mirror ${response.status}`)
  const { current_rate: rate } = await response.json()
  // cent_equivalent cents buy hbar_equivalent HBAR
  return rate.cent_equivalent / rate.hbar_equivalent / 100
}

export const hbarUsd = async (network) => {
  if (cache.value && Date.now() - cache.at < TTL_MS) return cache.value
  let value
  try {
    value = await fromCoinGecko()
  } catch {
    value = await fromMirror(network)
  }
  cache = { at: Date.now(), value }
  return value
}
