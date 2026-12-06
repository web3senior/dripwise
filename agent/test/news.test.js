import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_RECORD_BYTES, filterHeadlines, filterItems, newsRecord, parseRss, safeUrl } from '../core/news.js'

const NOW = Date.UTC(2026, 11, 4, 12)
const xml = `<rss><channel>
<item><title><![CDATA[Hedera council adds a new member]]></title><pubDate>${new Date(NOW - 3600e3).toUTCString()}</pubDate></item>
<item><title>Bitcoin &amp; ether slide</title><pubDate>${new Date(NOW - 7200e3).toUTCString()}</pubDate></item>
<item><title>Old HBAR story</title><pubDate>${new Date(NOW - 100 * 3600e3).toUTCString()}</pubDate></item>
<item><title>Hedera council adds a new member</title><pubDate>${new Date(NOW - 3600e3).toUTCString()}</pubDate></item>
</channel></rss>`

test('parses titles, CDATA and entities', () => {
  const items = parseRss(xml)
  assert.equal(items.length, 4)
  assert.equal(items[0].title, 'Hedera council adds a new member')
  assert.equal(items[1].title, 'Bitcoin & ether slide')
})

test('keeps recent keyword matches, deduplicated', () => {
  const headlines = filterHeadlines(parseRss(xml), ['hedera', 'hbar'], NOW)
  assert.deepEqual(headlines, ['Hedera council adds a new member'])
})

test('matches whole words only', () => {
  assert.deepEqual(filterHeadlines([{ title: 'Saucepan sales', publishedAt: NOW }], ['sauce'], NOW), [])
})

test('keeps each item\'s link and source', () => {
  const feed = `<rss><channel><item><title>Hedera ships an upgrade</title><link>https://example.com/a</link><pubDate>${new Date(NOW).toUTCString()}</pubDate></item></channel></rss>`
  const [item] = filterItems(parseRss(feed, 'Example'), ['hedera'], NOW)
  assert.equal(item.url, 'https://example.com/a')
  assert.equal(item.source, 'Example')
})

test('drops links that are not plain web links', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null)
  assert.equal(safeUrl('data:text/html,hi'), null)
  assert.equal(safeUrl('not a url'), null)
  assert.equal(safeUrl('https://example.com/x'), 'https://example.com/x')
})

test('a news record always fits one HCS chunk', () => {
  const long = 'Hedera '.repeat(40)
  const items = Array.from({ length: 12 }, (_, index) => ({ title: `${long}${index}`, url: `https://example.com/${'x'.repeat(150)}/${index}`, source: 'Example' }))
  const record = newsRecord({ id: 'news-SAUCE-1', at: NOW, token: 'SAUCE', news: { source: 'rss', items }, sentiment: { score: 0.2, reason: 'Mostly routine.' } })
  assert.ok(Buffer.byteLength(JSON.stringify(record)) <= MAX_RECORD_BYTES)
  assert.ok(record.items.length >= 1)
  assert.equal(record.count, 12)
  assert.ok(record.items.every((item) => item.title.length <= 120))
})

test('a news record keeps unsafe links out', () => {
  const record = newsRecord({ id: 'n', at: NOW, token: 'SAUCE', news: { source: 'x402', items: [{ title: 'Hedera', url: 'javascript:alert(1)' }] }, sentiment: null })
  assert.equal(record.items[0].url, null)
})

test('strips utm tracking but keeps the rest of the link', () => {
  assert.equal(safeUrl('https://example.com/a?utm_source=rss&id=7&utm_medium=feed'), 'https://example.com/a?id=7')
  assert.equal(safeUrl('https://example.com/a?utm_source=rss'), 'https://example.com/a')
})
