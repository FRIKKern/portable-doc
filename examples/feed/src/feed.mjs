// A feed for docs kept as posts or release notes: `npm start` here reads docs/*.json and writes
// feed.xml, an Atom feed with one entry per doc, newest first. Each entry has the doc's title, its
// meta.date as <updated>, a summary of at most 160 characters and the rendered HTML as content,
// and links to <name>.html under the base URL (FEED_BASE, default https://example.com/). A doc with
// no usable meta.date is left out and named in the warnings. buildFeed(docs, { base, title }) is
// the pure part (scripts/example-feed.test.mjs runs it); the rest only reads docs/ and writes feed.xml.
import { renderPortableDocument } from '@portable-doc/react'
import { toExcerpt } from '@portable-doc/text'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Text made safe inside an XML element or a double-quoted attribute. */
export const escXml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])

const titleOf = (doc, name) => (typeof doc?.title === 'string' && doc.title.trim()) || name

/** meta.date (YYYY-MM-DD, or a full date-time) as an RFC 3339 time in UTC, else null. */
function dateOf(doc) {
  const d = doc?.meta?.date
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}(T.+)?$/.test(d)) return null
  const t = new Date(d.length === 10 ? `${d}T00:00:00Z` : d)
  return Number.isNaN(t.getTime()) ? null : t.toISOString().replace(/\.000Z$/, 'Z')
}

/** [{ name, doc }] → { xml, warnings }: an Atom feed, entries newest first (by name when tied). */
export function buildFeed(docs, { base, title }) {
  const root = base.endsWith('/') ? base : `${base}/`
  const warnings = []
  const entries = []
  for (const { name, doc } of docs) {
    const updated = dateOf(doc)
    if (!updated) {
      warnings.push(`${name}: no meta.date (YYYY-MM-DD), left out of the feed`)
      continue
    }
    const heading = titleOf(doc, name)
    const html = `<h1>${escXml(heading)}</h1>\n${renderPortableDocument(doc)}`
    entries.push({ name, updated, heading, html, summary: toExcerpt(doc, { chars: 160 }), href: `${root}${encodeURIComponent(name)}.html` })
  }
  entries.sort((a, b) => (a.updated === b.updated ? a.name.localeCompare(b.name) : a.updated < b.updated ? 1 : -1))
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <title>${escXml(title)}</title>`,
    `  <id>${escXml(root)}</id>`,
    `  <link href="${escXml(root)}"/>`,
    `  <updated>${entries[0]?.updated ?? '1970-01-01T00:00:00Z'}</updated>`,
  ]
  for (const e of entries) {
    lines.push(
      '  <entry>',
      `    <title>${escXml(e.heading)}</title>`,
      `    <id>${escXml(e.href)}</id>`,
      `    <link href="${escXml(e.href)}"/>`,
      `    <updated>${e.updated}</updated>`,
      ...(e.summary ? [`    <summary>${escXml(e.summary)}</summary>`] : []),
      `    <content type="html">${escXml(e.html)}</content>`,
      '  </entry>',
    )
  }
  lines.push('</feed>', '')
  return { xml: lines.join('\n'), warnings }
}

/** Each <name>.json in a folder as { name, doc }, sorted by name. */
export const readDocs = (dir) =>
  fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ name: f.slice(0, -'.json'.length), doc: JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')) }))

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const root = new URL('../', import.meta.url)
  const base = process.env.FEED_BASE || 'https://example.com/'
  const { xml, warnings } = buildFeed(readDocs(new URL('docs/', root)), { base, title: 'Release notes' })
  for (const w of warnings) console.warn(`warning: ${w}`)
  fs.writeFileSync(new URL('feed.xml', root), xml)
  console.log('wrote feed.xml')
}
