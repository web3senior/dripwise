/**
 * The sizing rules: plain, deterministic and unit-tested. They turn the market picture and the
 * news score into a multiplier on the base buy. The language model never reaches this file as
 * anything but a number in [-1, 1], so it can shape a decision but never set an amount.
 */

export const DEFAULT_RULES = {
  // Price against its rolling mean
  deepDip: -0.1,
  dip: -0.05,
  spike: 0.05,
  bigSpike: 0.1,
  // Volatility (stdev of log returns per sample) above which the agent stops leaning in
  highVolatility: 0.06,
  // News score thresholds
  skipBelow: -0.5,
  cautiousBelow: -0.2,
  encouragingAbove: 0.5,
  // Too few samples to trust a mean: buy base size and say so
  minSamples: 6,
  maxMultiplier: 3,
  step: 0.25,
}

const roundTo = (value, step) => Math.round(value / step) * step

/**
 * @param {Object} input
 * @param {{deviation: number|null, volatility: number|null, samples: number}} input.market
 * @param {number|null} input.sentiment News score in [-1, 1]; null when no headlines were found
 * @param {number} input.baseUsd The plan's base buy
 * @param {typeof DEFAULT_RULES} [input.rules]
 * @returns {{action: 'buy'|'skip', multiplier: number, usd: number, reasons: string[]}}
 */
export const decide = ({ market, sentiment, baseUsd, rules = DEFAULT_RULES }) => {
  const reasons = []

  // Bad news overrides everything: the agent waits for the story to settle
  if (sentiment !== null && sentiment <= rules.skipBelow) {
    return { action: 'skip', multiplier: 0, usd: 0, reasons: [`News is clearly negative (${sentiment.toFixed(2)}), so this buy is skipped.`] }
  }

  let priceFactor = 1
  if (market.samples < rules.minSamples || market.deviation === null) {
    reasons.push(`Only ${market.samples} price sample${market.samples === 1 ? '' : 's'} so far, so price does not change the size yet.`)
  } else {
    const pct = Math.round(Math.abs(market.deviation) * 1000) / 10
    if (market.deviation <= rules.deepDip) {
      priceFactor = 2
      reasons.push(`Price is ${pct}% under its recent mean: a deep dip.`)
    } else if (market.deviation <= rules.dip) {
      priceFactor = 1.5
      reasons.push(`Price is ${pct}% under its recent mean.`)
    } else if (market.deviation >= rules.bigSpike) {
      priceFactor = 0.5
      reasons.push(`Price is ${pct}% over its recent mean, so the agent buys less rather than chase it.`)
    } else if (market.deviation >= rules.spike) {
      priceFactor = 0.75
      reasons.push(`Price is ${pct}% over its recent mean.`)
    } else {
      reasons.push('Price is close to its recent mean.')
    }
  }

  // In a jumpy market, never lean in harder than 1.5x, and trim buys into a rise
  if (market.volatility !== null && market.volatility >= rules.highVolatility) {
    if (priceFactor > 1.5) priceFactor = 1.5
    if (priceFactor > 1 && market.deviation > 0) priceFactor = 1
    reasons.push('Volatility is high, so the size is held back.')
  }

  let newsFactor = 1
  if (sentiment === null) {
    reasons.push('No news score this cycle, so news does not change the size.')
  } else if (sentiment <= rules.cautiousBelow) {
    newsFactor = 0.5
    reasons.push(`News leans negative (${sentiment.toFixed(2)}), so the size is halved.`)
  } else if (sentiment >= rules.encouragingAbove) {
    newsFactor = 1.25
    reasons.push(`News is clearly positive (${sentiment.toFixed(2)}).`)
  } else {
    reasons.push(`News is neutral (${sentiment.toFixed(2)}).`)
  }

  const multiplier = Math.min(rules.maxMultiplier, Math.max(0, roundTo(priceFactor * newsFactor, rules.step)))
  if (multiplier === 0) return { action: 'skip', multiplier: 0, usd: 0, reasons }
  return { action: 'buy', multiplier, usd: Math.round(baseUsd * multiplier * 100) / 100, reasons }
}
