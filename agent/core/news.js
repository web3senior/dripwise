/**
 * Headlines for one token. Free RSS feeds by default; when DRIPWISE_NEWS_X402_URL is set the
 * agent buys its news from that x402 endpoint instead, paying per request from its own account.
 */

const FEEDS = [
  { name: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
  { name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  { name: 'Decrypt', url: 'https://decrypt.co/feed' },
]
const MAX_AGE_MS = 48 * 3600 * 1000
const MAX_HEADLINES = 12
// One HCS chunk is 1024 bytes and the readers do not reassemble chunks, so a news record stays under it
export const MAX_RECORD_BYTES = 1000
const RECORD_ITEMS = 5
const TITLE_CHARS = 120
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

/**
 * Only plain web links are kept: a feed is outside input, and its link ends up in an <a href>.
 * utm_ tracking is dropped too, since it can double a link's length and records are size-capped.
 */
export const safeUrl = (value) => {
  try {
    const url = new URL(String(value ?? '').trim())
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    for (const key of [...url.searchParams.keys()]) if (key.toLowerCase().startsWith('utm_')) url.searchParams.delete(key)
    return url.href
  } catch {
    return null
  }
}

/** RSS 2.0 → [{title, url, source, publishedAt}] without an XML dependency: feeds are flat enough for this */
export const parseRss = (xml, source = null) =>
  [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map(([item]) => ({
    title: tag(item, 'title'),
    url: safeUrl(tag(item, 'link')),
    source,
    publishedAt: Date.parse(tag(item, 'pubDate')) || null,
  }))

const fetchFeed = async ({ name, url }) => {
  const response = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; DripwiseAgent/1.0)', accept: 'application/rss+xml, application/xml' },
    signal: AbortSignal.timeout(12_000),
  })
  if (!response.ok) throw new Error(`${url} ${response.status}`)
  return parseRss(await response.text(), name)
}

/** Keeps recent items mentioning any keyword, newest first, deduplicated by title */
export const filterItems = (items, keywords, now = Date.now()) => {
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
}

/** The same filter, titles only: what the model scores */
export const filterHeadlines = (items, keywords, now = Date.now()) => filterItems(items, keywords, now).map((item) => item.title)

/**
 * The news behind a cycle's decisions for one token, as its own HCS record so every decision can
 * point to it by id instead of carrying it. Items are dropped from the end until it fits one chunk.
 * @param {{id: string, at: number, token: string, news: {source: string, items?: object[]}, sentiment: {score: number, reason: string}|null}} input
 */
export const newsRecord = ({ id, at, token, news, sentiment }) => {
  const items = (news.items ?? []).slice(0, RECORD_ITEMS).map((item) => ({
    title: item.title.length > TITLE_CHARS ? `${item.title.slice(0, TITLE_CHARS - 1)}…` : item.title,
    url: safeUrl(item.url),
    source: item.source ?? null,
  }))
  const build = (list) => ({
    v: 1,
    type: 'news',
    id,
    at,
    token,
    source: news.source,
    count: news.items?.length ?? 0,
    sentiment: sentiment ? { score: sentiment.score, reason: sentiment.reason } : null,
    items: list,
  })
  let record = build(items)
  while (record.items.length && Buffer.byteLength(JSON.stringify(record)) > MAX_RECORD_BYTES) record = build(record.items.slice(0, -1))
  return record
}

/**
 * @param {{keywords: string[]}} token
 * @param {{x402Fetch?: typeof fetch, x402Url?: string|null}} [options]
 * @returns {Promise<{headlines: string[], items: object[], source: string, costUsd: number}>}
 */
export const headlinesFor = async (token, { x402Fetch, x402Url } = {}) => {
  if (x402Fetch && x402Url) {
    const url = new URL(x402Url)
    url.searchParams.set('q', token.keywords.join(','))
    const response = await x402Fetch(url, { signal: AbortSignal.timeout(30_000) })
    if (response.ok) {
      const body = await response.json()
      const items = (body.items ?? body.headlines ?? []).map((item) => (typeof item === 'string' ? { title: item } : item))
      const matched = filterItems(items, token.keywords)
      return { headlines: matched.map((item) => item.title), items: matched, source: 'x402', costUsd: Number(body.priceUsd) || 0 }
    }
  }

  const results = await Promise.allSettled(FEEDS.map(fetchFeed))
  const items = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  const specific = filterItems(items, token.keywords)
  const matched = specific.length ? specific : filterItems(items, MARKET_KEYWORDS)
  return { headlines: matched.map((item) => item.title), items: matched, source: specific.length ? 'rss' : 'rss-market', costUsd: 0 }
}
