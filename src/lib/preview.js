/**
 * Sample data for when no HCS topic is configured. It is shaped exactly like the agent's HCS
 * records so the dashboard runs it through the same ledger code; every surface that renders it
 * shows a "Preview" label, so none of it can be mistaken for real activity.
 */

const HOUR = 3600 * 1000
const base = Date.UTC(2026, 11, 4, 12)

// Made-up HBAR prices for the sample history; every surface showing them says "Preview"
const HBAR_PRICES = [0.198, 0.196, 0.193, 0.194, 0.189, 0.186, 0.182, 0.185, 0.186, 0.18]

export const PREVIEW_ACCOUNT = '0.0.4815162'

const record = (sequence, body) => ({ sequence, consensusAt: String(body.at / 1000), body: { v: 1, owner: PREVIEW_ACCOUNT, paidWith: 'USDC', ...body } })

// Newest first, as the mirror node returns them
export const previewMessages = [
  record(7, {
    type: 'decision',
    id: 'p7',
    at: base - 1 * HOUR,
    token: 'HBAR',
    priceUsd: 0.18,
    outcome: 'approval',
    usd: 30,
    multiplier: 3,
    scheduleId: '0.0.0000000',
    market: { deviation: -0.112, volatility: 0.021, samples: 10 },
    reasons: ['Price is 11.2% under its recent mean: a deep dip.', 'News is clearly positive (0.60).', 'Over your 25 USD ask-first limit, so it waits for your signature.'],
    sentiment: { score: 0.6, reason: 'A major wallet added native Hedera token support.' },
    news: { source: 'rss', count: 4, top: 'Major wallet adds native Hedera token support', id: 'news-p7' },
  }),
  // What the agent read for p7. Sample headlines carry no links: they are not real articles.
  {
    sequence: 0,
    consensusAt: String((base - 1 * HOUR - 5000) / 1000),
    body: {
      v: 1,
      type: 'news',
      id: 'news-p7',
      at: base - 1 * HOUR - 5000,
      token: 'HBAR',
      source: 'rss',
      count: 4,
      sentiment: { score: 0.6, reason: 'A major wallet added native Hedera token support.' },
      items: [
        { title: 'Major wallet adds native Hedera token support', url: null, source: 'Sample' },
        { title: 'SaucerSwap volume climbs as HBAR steadies', url: null, source: 'Sample' },
        { title: 'Hedera council welcomes a new member', url: null, source: 'Sample' },
        { title: 'Crypto markets open the week flat', url: null, source: 'Sample' },
      ],
    },
  },
  record(6, {
    type: 'decision',
    id: 'p6',
    at: base - 7 * HOUR,
    token: 'HBAR',
    priceUsd: 0.186,
    outcome: 'execute',
    usd: 15,
    multiplier: 1.5,
    amountOut: 80.65,
    reasons: ['Price is 6.1% under its recent mean.', 'News is neutral (0.10).'],
    sentiment: { score: 0.1, reason: 'Routine ecosystem updates, nothing material.' },
    news: { source: 'rss-market', count: 9, top: 'Bitcoin steadies after a quiet week' },
    costs: { aiUsd: 0.0004, feesHbar: 0.42 },
  }),
  record(5, {
    type: 'decision',
    id: 'p5',
    at: base - 13 * HOUR,
    token: 'HBAR',
    priceUsd: 0.185,
    outcome: 'skip',
    usd: 0,
    multiplier: 0,
    reasons: ['News is clearly negative (-0.70), so this buy is skipped.'],
    sentiment: { score: -0.7, reason: 'Reports of an exploit on a Hedera DeFi protocol.' },
    news: { source: 'rss', count: 3, top: 'Hedera DeFi protocol pauses after exploit report' },
    costs: { aiUsd: 0.0004, feesHbar: 0 },
  }),
  record(4, {
    type: 'decision',
    id: 'p4',
    at: base - 19 * HOUR,
    token: 'HBAR',
    priceUsd: 0.192,
    outcome: 'execute',
    usd: 5,
    multiplier: 0.5,
    amountOut: 26.04,
    reasons: ['Price is 10.4% over its recent mean, so the agent buys less rather than chase it.', 'News is neutral (0.00).'],
    sentiment: { score: 0, reason: 'No material news.' },
    news: { source: 'rss-market', count: 7, top: 'Altcoins rally into the weekend' },
    costs: { aiUsd: 0.0004, feesHbar: 0.41 },
  }),
  record(3, {
    type: 'decision',
    id: 'p3',
    at: base - 25 * HOUR,
    token: 'HBAR',
    priceUsd: 0.198,
    outcome: 'execute',
    usd: 10,
    multiplier: 1,
    amountOut: 50.51,
    reasons: ['Price is close to its recent mean.', 'News is neutral (0.10).'],
    sentiment: { score: 0.1, reason: 'Nothing unusual.' },
    news: { source: 'rss-market', count: 8, top: 'ETF flows flat for the week' },
    costs: { aiUsd: 0.0004, feesHbar: 0.4 },
  }),
]

/** The landing page's example decision and its price line */
export const exampleDecision = {
  token: 'HBAR',
  priceUsd: 0.186,
  deviation: -0.061,
  multiplier: 1.5,
  usd: 15,
  reason: 'Price is 6.1% under its recent mean and the news is neutral, so this buy is 1.5× the base size.',
  prices: HBAR_PRICES,
  budgetLeftUsd: 313.6,
}

/** The preview wallet's plan, as the plans topic would hold it */
export const previewPlan = {
  owner: PREVIEW_ACCOUNT,
  tokens: ['HBAR'],
  amountUsd: 10,
  everyHours: 24,
  askAboveUsd: 25,
  dailyCapUsd: 40,
  active: true,
  savedAt: base - 30 * HOUR,
}
