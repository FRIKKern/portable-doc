// Serves a folder of docs over HTTP with node:http and no framework: `npm start` here answers
// GET /<name> with docs/<name>.json as an HTML page, as Markdown for `Accept: text/markdown` or
// ?format=md, as text for `Accept: text/plain` or ?format=txt; GET / lists the docs by title.
// createServer({ dir }) is the reusable part (scripts/example-node-server.test.mjs runs it); it
// only listens when this file is run as main (PORT, default 3000).
import { renderPortableDocument } from '@portable-doc/react'
import { toMarkdown, toPlainText } from '@portable-doc/text'
import { validate } from '@portable-doc/validate'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const TYPES = { html: 'text/html', md: 'text/markdown', txt: 'text/plain' }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const titleOf = (doc, name) => (typeof doc?.title === 'string' && doc.title.trim()) || name

/** html, md or txt: ?format= first, else the Accept type with the highest q, else html. */
function formatOf(url, accept = '') {
  const asked = url.searchParams.get('format')
  if (asked && TYPES[asked]) return asked
  const ranked = accept.split(',').map((part, i) => {
    const [type, ...params] = part.split(';').map((s) => s.trim().toLowerCase())
    const q = Number(params.find((p) => p.startsWith('q='))?.slice(2) ?? 1)
    return { type, q: Number.isFinite(q) ? q : 0, i }
  }).filter((t) => t.q > 0).sort((a, b) => b.q - a.q || a.i - b.i)
  const hit = ranked.find((t) => Object.values(TYPES).includes(t.type))
  return hit ? Object.keys(TYPES).find((k) => TYPES[k] === hit.type) : 'html'
}

function page(title, description, lang, body) {
  const meta = typeof description === 'string' ? `\n<meta name="description" content="${esc(description)}">` : ''
  const l = typeof lang === 'string' ? ` lang="${esc(lang)}"` : ''
  return `<!doctype html>\n<html${l}>\n<head>\n<meta charset="utf-8">\n<title>${esc(title)}</title>${meta}\n</head>\n<body>\n<main class="bp-paper-surface">${body}</main>\n</body>\n</html>\n`
}

/** An http.Server, not yet listening, that serves each <dir>/<name>.json at /<name>. */
export function createServer({ dir }) {
  const root = dir instanceof URL ? fileURLToPath(dir) : path.resolve(dir)
  const send = (res, status, format, text) => {
    res.writeHead(status, { 'content-type': `${TYPES[format]}; charset=utf-8`, vary: 'Accept' })
    res.end(text)
  }
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const format = formatOf(url, req.headers.accept)
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' })
      return res.end()
    }
    if (url.pathname === '/') {
      const docs = fs.readdirSync(root).filter((f) => f.endsWith('.json')).sort().map((f) => {
        const name = f.slice(0, -'.json'.length)
        try { return { name, title: titleOf(JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')), name) } }
        catch { return { name, title: name } }
      })
      if (format === 'md') return send(res, 200, format, docs.map((d) => `- [${d.title}](/${d.name})\n`).join(''))
      if (format === 'txt') return send(res, 200, format, docs.map((d) => `${d.title}  /${d.name}\n`).join(''))
      return send(res, 200, format, page('Docs', undefined, undefined, `<h1>Docs</h1>\n<ul>\n${docs.map((d) => `<li><a href="/${esc(d.name)}">${esc(d.title)}</a></li>\n`).join('')}</ul>`))
    }
    let name
    try { name = decodeURIComponent(url.pathname.slice(1)) } catch { name = '' }
    const file = path.join(root, `${name}.json`)
    if (!name || /[\\/\0]/.test(name) || name.startsWith('.') || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      return send(res, 404, 'txt', `no doc named ${JSON.stringify(name)}\n`)
    }
    let doc
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return send(res, 500, 'txt', `${name}.json is not JSON\n`) }
    const result = validate(doc)
    if (!result.ok) return send(res, 500, 'txt', result.errors.map((e) => `${e.code} at ${e.path || '/'}: ${e.message}\n`).join(''))
    if (format === 'md') return send(res, 200, format, toMarkdown(doc, { frontMatter: true, headingIds: true }))
    if (format === 'txt') return send(res, 200, format, toPlainText(doc))
    send(res, 200, format, page(titleOf(doc, name), doc.meta?.description, doc.meta?.lang, renderPortableDocument(doc, { headingIds: true })))
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const port = Number(process.env.PORT) || 3000
  createServer({ dir: new URL('../docs/', import.meta.url) }).listen(port, () => console.log(`serving docs/ on http://localhost:${port}/`))
}
