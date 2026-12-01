// A feed for a blog or changelog kept as docs: `npm start` here reads docs/<name>.json and writes
// feed.xml, an Atom feed with one entry per doc that has a meta.date, newest first: its title, the
// date as <updated>, a 160-character toExcerpt summary, the rendered HTML as content and a link to
// <name>.html under the base URL. buildFeed(docs, { base, title }) is the pure part
// (scripts/example-feed.test.mjs runs it); the rest only reads docs/ and writes feed.xml.
import { renderPortableDocument } from '@portable-doc/react'
import { toExcerpt } from '@portable-doc/text'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Text safe in XML content and attributes: & < > " ' escaped, characters XML forbids dropped. */
const xml = (s) =>
  String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

/** meta.date as an RFC 3339 time (a bare 2026-12-01 is midnight UTC), or null when it is none. */
function dateOf(doc) {
  const d = doc?.meta?.date
  if (typeof d !== 'string' || !d.trim()) return null
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(d.trim()) ? `${d.trim()}T00:00:00Z` : d.trim())
  return Number.isNaN(t) ? null : new Date(t).toISOString().replace('.000Z', 'Z')
}

/**
 * [{ name, doc }] → { xml, entries, warnings }. Each entry is { name, title, updated, summary,
 * href }, newest first (ties by name); a doc with no usable meta.date is left out and named in
 * warnings. `base` is the site the pages live under; `title` the feed's own title.
 */
export function buildFeed(docs, { base = 'https://example.com/', title = 'Feed' } = {}) {
  const root = base.endsWith('/') ? base : `${base}/`
  const warnings = []
  const entries = []
  for (const { name, doc } of docs) {
    const updated = dateOf(doc)
    if (!updated) {
      warnings.push(`${name}: no meta.date, left out of the feed`)
      continue
    }
    const docTitle = typeof doc.title === 'string' && doc.title.trim() ? doc.title.trim() : name
    const href = new URL(`${encodeURIComponent(name)}.html`, root).href
    entries.push({ name, title: docTitle, updated, summary: toExcerpt(doc, { chars: 160 }), href, html: renderPortableDocument(doc) })
  }
  entries.sort((a, b) => b.updated.localeCompare(a.updated) || a.name.localeCompare(b.name))
  const body = entries.map(
    (e) => `  <entry>
    <title>${xml(e.title)}</title>
    <id>${xml(e.href)}</id>
    <link href="${xml(e.href)}"/>
    <updated>${e.updated}</updated>
    <summary>${xml(e.summary)}</summary>
    <content type="html">${xml(e.html)}</content>
  </entry>`,
  )
  const out = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${xml(title)}</title>
  <id>${xml(root)}</id>
  <link href="${xml(root)}"/>
  <updated>${entries[0]?.updated ?? '1970-01-01T00:00:00Z'}</updated>
${body.join('\n')}${body.length ? '\n' : ''}</feed>
`
  return { xml: out, entries: entries.map(({ html, ...e }) => e), warnings }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const root = new URL('../', import.meta.url)
  const dir = new URL('docs/', root)
  const docs = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ name: f.slice(0, -'.json'.length), doc: JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')) }))
  const feed = buildFeed(docs, { base: process.env.FEED_BASE ?? 'https://example.com/', title: 'Changelog' })
  for (const w of feed.warnings) console.warn(`warning: ${w}`)
  fs.writeFileSync(new URL('feed.xml', root), feed.xml)
  console.log(`wrote feed.xml: ${feed.entries.length} entries from ${docs.length} docs`)
}
