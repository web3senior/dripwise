/**
 * Sample data for the dashboard until the agent is connected. Every surface that renders it shows
 * a "Preview" label, so none of it can be mistaken for real activity. Replace with reads from the
 * agent's HCS topic and the Mirror Node.
 */

const HOUR = 3600 * 1000
const base = Date.UTC(2026, 11, 4, 12)

export const previewAgent = {
  account: '0.0.0000000',
  network: 'testnet',
  status: 'running',
  cadenceHours: 6,
  nextBuyAt: base + 2 * HOUR,
  budget: { granted: 500, spent: 186.4, dailyCap: 40, approvalOver: 25 },
  tokens: [
    { symbol: 'HBAR', share: 0.6 },
    { symbol: 'SAUCE', share: 0.25 },
    { symbol: 'WETH', share: 0.15 },
  ],
}

export const previewPerformance = {
  invested: 186.4,
  value: 194.9,
  smartAvgPrice: 0.0812,
  plainAvgPrice: 0.0839,
  priceSeries: [0.091, 0.089, 0.087, 0.088, 0.084, 0.081, 0.079, 0.082, 0.083, 0.08, 0.078, 0.081, 0.084, 0.085],
}

export const previewDecisions = [
  {
    id: 'd6',
    at: base - 1 * HOUR,
    token: 'HBAR',
    action: 'buy',
    multiplier: 1.5,
    usd: 15,
    sentiment: 0.2,
    reason: 'Price is 6% under its 7-day mean and the news is neutral, so this buy is 1.5× the base size.',
  },
  {
    id: 'd5',
    at: base - 7 * HOUR,
    token: 'SAUCE',
    action: 'skip',
    multiplier: 0,
    usd: 0,
    sentiment: -0.7,
    reason: 'Reports of a liquidity incident on a Hedera DEX. Skipping until the story settles.',
  },
  {
    id: 'd4',
    at: base - 13 * HOUR,
    token: 'HBAR',
    action: 'buy',
    multiplier: 0.5,
    usd: 5,
    sentiment: 0.4,
    reason: 'Up 11% in a day on positive council news. Buying half size rather than chasing the move.',
  },
  {
    id: 'd3',
    at: base - 19 * HOUR,
    token: 'WETH',
    action: 'buy',
    multiplier: 1,
    usd: 10,
    sentiment: 0,
    reason: 'Nothing unusual in price or headlines. Base size.',
  },
]

export const previewApprovals = [
  {
    id: 'a1',
    token: 'HBAR',
    usd: 30,
    expiresAt: base + 20 * HOUR,
    reason: 'A sharp 14% drop with no negative news behind it. The agent wants to buy 3× base, which is over your approval limit.',
  },
]
