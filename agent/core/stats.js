/**
 * Price statistics the sizing rules read. Pure functions over an array of prices, oldest first.
 */

/** Arithmetic mean, or null for an empty series */
export const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null)

/**
 * Volatility as the standard deviation of log returns between consecutive samples. Not
 * annualised: the rules compare it against thresholds sampled at the same cadence.
 * @returns {number|null} null with fewer than three prices, where a stdev means nothing
 */
export const volatility = (prices) => {
  if (prices.length < 3) return null
  const returns = []
  for (let i = 1; i < prices.length; i++) {
    if (prices[i - 1] > 0 && prices[i] > 0) returns.push(Math.log(prices[i] / prices[i - 1]))
  }
  if (returns.length < 2) return null
  const avg = mean(returns)
  const variance = returns.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (returns.length - 1)
  return Math.sqrt(variance)
}

/**
 * The market picture for one token: where the price sits against its recent mean, and how
 * jumpy it has been. `window` is the number of most recent samples to use.
 */
export const marketPicture = (prices, window) => {
  const recent = prices.slice(-window)
  const price = recent.at(-1) ?? null
  const avg = mean(recent)
  return {
    price,
    mean: avg,
    deviation: price !== null && avg ? price / avg - 1 : null,
    volatility: volatility(recent),
    samples: recent.length,
  }
}
