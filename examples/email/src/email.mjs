// Mails a doc: `npm start` here writes out/starter.eml, a multipart/alternative message of the
// playground's starter doc that a mail app opens as it is. Its text/plain part is the doc wrapped at
// 72 cells with each link a [n] note; its text/html part is the doc as HTML. Both are UTF-8 in base64.
// emailOf(doc, { subject, from, to }) is the pure part (scripts/example-email.test.mjs runs it).
import { renderPortableDocument } from '@portable-doc/react'
import { embedBlocks } from '@portable-doc/react/embed'
import { fieldBlocks } from '@portable-doc/react/field-blocks'
import { toPlainText } from '@portable-doc/text'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

// Base64 never holds '_', so no line of either part can match this boundary.
const BOUNDARY = 'portable-doc_alternative'

/** The subject a doc gives: its `title`, else its first heading's words, else 'PortableDoc'. */
export function subjectOf(doc) {
  if (typeof doc?.title === 'string' && doc.title.trim()) return doc.title.trim()
  const blocks = Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []
  const first = blocks.find((b) => b?.type === 'heading')
  return (first && toPlainText([first]).trim()) || 'PortableDoc'
}

// One header line: a line break in a value would start a header of its own.
const oneLine = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim()

/** A subject as is when ASCII, else RFC 2047 encoded words of at most 45 bytes each. */
export function encodeHeader(value) {
  const s = oneLine(value)
  if (/^[\x20-\x7e]*$/.test(s)) return s
  const words = []
  let chunk = ''
  for (const ch of s) {
    if (Buffer.byteLength(chunk + ch) > 45) words.push(chunk), (chunk = '')
    chunk += ch
  }
  words.push(chunk)
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString('base64')}?=`).join('\r\n ')
}

const base64 = (s) => (Buffer.from(s).toString('base64').match(/.{1,76}/g) ?? []).join('\r\n')
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const part = (type, body) => [`--${BOUNDARY}`, `Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', base64(body)].join('\r\n')

/** The doc as one .eml message: headers, then a text/plain and a text/html part. */
export function emailOf(doc, { subject, from, to } = {}) {
  const title = oneLine(subject) || subjectOf(doc)
  const text = toPlainText(doc, { width: 72, links: 'notes' })
  const inner = renderPortableDocument(doc, { blocks: { ...fieldBlocks, ...embedBlocks() } })
  const html = `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>${escapeHtml(title)}</title>\n</head>\n<body>\n${inner}\n</body>\n</html>\n`
  const head = [
    ...(from ? [`From: ${oneLine(from)}`] : []),
    ...(to ? [`To: ${oneLine(to)}`] : []),
    `Subject: ${encodeHeader(title)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${BOUNDARY}"`,
  ]
  return [...head, '', part('text/plain', text), part('text/html', html), `--${BOUNDARY}--`, ''].join('\r\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const starter = new URL('../../../scripts/playground/starter.json', import.meta.url)
  const out = new URL('../out/', import.meta.url)
  fs.mkdirSync(out, { recursive: true })
  const doc = JSON.parse(fs.readFileSync(starter, 'utf8'))
  fs.writeFileSync(new URL('starter.eml', out), emailOf(doc, { from: 'PortableDoc <docs@example.com>', to: 'reader@example.com' }))
  console.log(`wrote ${fileURLToPath(new URL('starter.eml', out))}`)
}
