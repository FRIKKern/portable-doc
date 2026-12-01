// Mails a doc: `npm start` here writes out/starter.eml, a multipart/alternative message a mail app
// shows as HTML, or as plain text where HTML is off. The text part is the doc wrapped at 72 cells
// with its links as numbered notes; the HTML part is the React renderer's markup, field and embed
// blocks included. Both are UTF-8 in base64. emailOf(doc, { subject, from, to }) is the pure part
// (scripts/example-email.test.mjs runs it); the rest only reads the starter and writes the file.
import { renderPortableDocument } from '@portable-doc/react'
import { embedBlocks } from '@portable-doc/react/embed'
import { fieldBlocks } from '@portable-doc/react/field-blocks'
import { toPlainText } from '@portable-doc/text'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : [])
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim()
const escHtml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const crlf = (s) => s.replace(/\r?\n/g, '\r\n')
const base64 = (s) => Buffer.from(crlf(s), 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n').replace(/\r\n$/, '')

/** The doc's title, else its first heading's text, else 'PortableDoc'. */
export function subjectOf(doc) {
  if (!Array.isArray(doc) && typeof doc?.title === 'string' && oneLine(doc.title)) return oneLine(doc.title)
  const first = blocksOf(doc).find((b) => /^(heading|h[1-6])$/.test(b?.type))
  return (first && oneLine(toPlainText([first]))) || 'PortableDoc'
}

/** A header value on one line: ASCII as it is, else RFC 2047 encoded words of at most 45 UTF-8 bytes (75 characters), folded. */
export function headerText(value) {
  const s = oneLine(value)
  if (/^[\x20-\x7e]*$/.test(s)) return s
  const words = ['']
  for (const ch of s) {
    if (Buffer.byteLength(words.at(-1) + ch) > 45) words.push('')
    words[words.length - 1] += ch
  }
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString('base64')}?=`).join('\r\n ')
}

// An address header must stay as it is to be read, so it is ASCII on one line or a TypeError.
function address(value, name) {
  const s = oneLine(value)
  if (!/^[\x20-\x7e]+$/.test(s)) throw new TypeError(`emailOf: ${name} must be ASCII text, got ${JSON.stringify(value)}`)
  return s
}

/** The doc as an .eml: multipart/alternative, a text/plain part and a text/html part, CRLF line ends. */
export function emailOf(doc, { subject = subjectOf(doc), from = 'PortableDoc <doc@example.com>', to = 'reader@example.com' } = {}) {
  const title = oneLine(subject)
  const text = toPlainText(doc, { width: 72, links: 'notes' })
  const body = renderPortableDocument(blocksOf(doc), { blocks: { ...fieldBlocks, ...embedBlocks() } })
  const html = `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>${escHtml(title)}</title>\n</head>\n<body>\n<div class="bp-paper-surface">${body}</div>\n</body>\n</html>\n`
  // Named from the content, so the same doc gives the same file; base64 lines never start with "--".
  const boundary = `pd-alt-${crypto.createHash('sha256').update(text).update(html).digest('hex').slice(0, 24)}`
  const part = (type, s) => [`--${boundary}`, `Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', base64(s)]
  return [
    'MIME-Version: 1.0',
    `From: ${address(from, 'from')}`,
    `To: ${address(to, 'to')}`,
    `Subject: ${headerText(title)}`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    ...part('text/plain', text),
    ...part('text/html', html),
    `--${boundary}--`,
    '',
  ].join('\r\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const starter = new URL('../../../scripts/playground/starter.json', import.meta.url)
  const out = new URL('../out/', import.meta.url)
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(new URL('starter.eml', out), emailOf(JSON.parse(fs.readFileSync(starter, 'utf8'))))
  console.log(`wrote ${fileURLToPath(new URL('starter.eml', out))}`)
}
