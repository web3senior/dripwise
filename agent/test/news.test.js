import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterHeadlines, parseRss } from '../core/news.js'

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
