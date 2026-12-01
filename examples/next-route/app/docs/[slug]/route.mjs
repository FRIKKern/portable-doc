// GET /docs/<slug>: docs/<slug>.json as an HTML page for people, Markdown for agents or plain
// text, from one URL. ?format=html|md|text picks; without it the Accept header does (text/markdown,
// else text/plain without text/html, else HTML). Each answer has its content type, Vary: Accept and
// an ETag; a matching If-None-Match gets 304. A slug that is not letters, digits, - or _ (so no path
// separator) or names no doc gets 404; a doc failing validate gets 500 naming its first code.
// Only web Request and Response: nothing here comes from Next, so the handler runs as it is in a
// test (scripts/example-next-route.test.mjs). docs/ is read from the working folder, the app's root.
import { renderPortableDocument } from '@portable-doc/react'
import { toMarkdown, toPlainText } from '@portable-doc/text'
import { validate } from '@portable-doc/validate'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

const TYPES = { html: 'text/html', md: 'text/markdown', text: 'text/plain' }
const ALIASES = { html: 'html', md: 'md', markdown: 'md', text: 'text', txt: 'text' }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const plain = (status, text) => new Response(`${text}\n`, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })

function formatOf(request) {
  const asked = new URL(request.url).searchParams.get('format')
  if (asked !== null) return ALIASES[asked.toLowerCase()] ?? null
  const accept = (request.headers.get('accept') ?? '').toLowerCase()
  if (accept.includes('text/markdown')) return 'md'
  if (accept.includes('text/plain') && !accept.includes('text/html')) return 'text'
  return 'html'
}

function page(doc, slug) {
  const title = typeof doc.title === 'string' && doc.title.trim() ? doc.title : slug
  const body = renderPortableDocument(doc, { headingIds: true })
  return `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>${esc(title)}</title>\n</head>\n<body>\n<article>${body}</article>\n</body>\n</html>\n`
}

export async function GET(request, { params }) {
  const { slug } = await params
  if (typeof slug !== 'string' || !/^[\w-]+$/.test(slug)) return plain(404, 'no such doc')
  let doc
  try {
    doc = JSON.parse(await fs.readFile(path.join(process.cwd(), 'docs', `${slug}.json`), 'utf8'))
  } catch (e) {
    if (e?.code === 'ENOENT') return plain(404, 'no such doc')
    return plain(500, `docs/${slug}.json is not JSON`)
  }
  const result = validate(doc)
  if (!result.ok) return plain(500, `docs/${slug}.json fails validate: ${result.errors[0].code} at ${result.errors[0].path || '/'}`)

  const format = formatOf(request)
  if (!format) return plain(400, 'format is html, md or text')
  const text = format === 'html' ? page(doc, slug) : format === 'md' ? toMarkdown(doc, { frontMatter: true }) : toPlainText(doc)
  const etag = `"${crypto.createHash('sha256').update(format).update('\0').update(text).digest('base64url').slice(0, 27)}"`
  const headers = { 'content-type': `${TYPES[format]}; charset=utf-8`, etag, vary: 'Accept' }
  const seen = (request.headers.get('if-none-match') ?? '').split(',').map((s) => s.trim().replace(/^W\//, ''))
  if (seen.includes(etag) || seen.includes('*')) return new Response(null, { status: 304, headers })
  return new Response(text, { headers })
}
