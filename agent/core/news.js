/**
 * Headlines for one token. Free RSS feeds by default; when DRIPWISE_NEWS_X402_URL is set the
 * agent buys its news from that x402 endpoint instead, paying per request from its own account.
 */

const FEEDS = ['https://cointelegraph.com/rss', 'https://www.coindesk.com/arc/outboundfeeds/rss/', 'https://decrypt.co/feed']
const MAX_AGE_MS = 48 * 3600 * 1000
const MAX_HEADLINES = 12
// When nothing names the token, the wider market still says something about the day
const MARKET_KEYWORDS = ['crypto', 'bitcoin', 'ethereum', 'altcoins', 'SEC', 'ETF', 'stablecoin', 'hack', 'exploit']

const decodeEntities = (text) =>
  text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .trim()

const tag = (item, name) => {
  const match = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'))
  return match ? decodeEntities(match[1]) : ''
}

/** RSS 2.0 → [{title, publishedAt}] without an XML dependency: feeds are flat enough for this */
export const parseRss = (xml) =>
  [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map(([item]) => ({
    title: tag(item, 'title'),
    publishedAt: Date.parse(tag(item, 'pubDate')) || null,
  }))

const fetchFeed = async (url) => {
  const response = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; DripwiseAgent/1.0)', accept: 'application/rss+xml, application/xml' },
    signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) throw new Error(`${url} ${response.status}`)
  return parseRss(await response.text())
}

/** Keeps recent headlines mentioning any keyword, newest first, deduplicated */
export const filterHeadlines = (items, keywords, now = Date.now()) => {
  const patterns = keywords.map((word) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'))
  const seen = new Set()
  return items
    .filter((item) => item.title && (!item.publishedAt || now - item.publishedAt <= MAX_AGE_MS))
    .filter((item) => patterns.some((pattern) => pattern.test(item.title)))
    .sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0))
    .filter((item) => {
      const key = item.title.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, MAX_HEADLINES)
    .map((item) => item.title)
}

/**
 * @param {{keywords: string[]}} token
 * @param {{x402Fetch?: typeof fetch, x402Url?: string|null}} [options]
 * @returns {Promise<{headlines: string[], source: string, costUsd: number}>}
 */
export const headlinesFor = async (token, { x402Fetch, x402Url } = {}) => {
  if (x402Fetch && x402Url) {
    const url = new URL(x402Url)
    url.searchParams.set('q', token.keywords.join(','))
    const response = await x402Fetch(url, { signal: AbortSignal.timeout(30_000) })
    if (response.ok) {
      const body = await response.json()
      const items = (body.items ?? body.headlines ?? []).map((item) => (typeof item === 'string' ? { title: item } : item))
      return { headlines: filterHeadlines(items, token.keywords), source: 'x402', costUsd: Number(body.priceUsd) || 0 }
    }
  }

  const results = await Promise.allSettled(FEEDS.map(fetchFeed))
  const items = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  const specific = filterHeadlines(items, token.keywords)
  if (specific.length) return { headlines: specific, source: 'rss', costUsd: 0 }
  return { headlines: filterHeadlines(items, MARKET_KEYWORDS), source: 'rss-market', costUsd: 0 }
}
