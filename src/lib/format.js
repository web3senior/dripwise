// Intl formatters are costly to build, so each shape is made once and reused.
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const usdPrecise = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 5 })
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const amount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' })
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' })

/** $1,234.56, or five decimals under a dollar so token prices stay readable */
export const formatUsd = (value) => (Math.abs(value) < 1 ? usdPrecise : usd).format(value)
export const formatCompact = (value) => compact.format(value)
export const formatAmount = (value) => amount.format(value)
/** 0.042 → +4.2% */
export const formatPercent = (value) => percent.format(value)

const UNITS = [
  ['year', 31536000],
  ['month', 2592000],
  ['week', 604800],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
]

/** A Date or ms timestamp → "5 min. ago" / "in 2 hr." */
export const formatRelative = (time, now = Date.now()) => {
  const seconds = Math.round((new Date(time).getTime() - now) / 1000)
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size || unit === 'second') return relative.format(Math.round(seconds / size), unit)
  }
  return ''
}
