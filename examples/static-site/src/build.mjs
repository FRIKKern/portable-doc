// A static site from a folder of docs: `npm start` here reads every .json doc under docs/ (or the
// folder named first on the command line) and writes out/ (or the second one): one <name>.html page
// per doc, an index.html listing each page by its title, and a copy of
// @portable-doc/react/paper-surface.css. Each page has its title, a meta description from toExcerpt
// and ids on its headings; a link to another doc's .json (./b.json, ./b.json#part) points at its
// .html instead, while an address with a scheme (https:, mailto:) is left as it is.
// buildSite([{ name, doc }]) → [{ file, html }] is the pure part (scripts/example-static-site.test.mjs
// runs it); the rest only reads the folder and writes files.
import { PortableDoc, escapeAttr, escapeHtml, headingAnchors } from '@portable-doc/react'
import { toExcerpt } from '@portable-doc/text'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

/** ./b.json, ../x/b.json#part, b.json?v=1 → the same address ending .html; anything else as it is. */
export function pageHref(href) {
  if (typeof href !== 'string' || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return href
  return href.replace(/^([^?#]*)\.json(?=$|[?#])/i, '$1.html')
}

/** A copy of the doc with every link's .json address pointing at its page; the doc is not changed. */
function relink(value) {
  if (Array.isArray(value)) return value.map(relink)
  if (!value || typeof value !== 'object') return value
  const out = {}
  for (const [key, v] of Object.entries(value)) out[key] = relink(v)
  if (value.type === 'link' && typeof value.href === 'string') out.href = pageHref(value.href)
  return out
}

function titleOf(doc, name) {
  if (typeof doc?.title === 'string' && doc.title.trim()) return doc.title.trim()
  return headingAnchors(doc).find((a) => a.text.trim())?.text.trim() || name
}

function page({ title, description, body, css }) {
  const meta = description ? `<meta name="description" content="${escapeAttr(description)}">\n` : ''
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${meta}<link rel="stylesheet" href="${escapeAttr(css)}">
</head>
<body>
${body}
</body>
</html>
`
}

/**
 * [{ name, doc }] → [{ file, html }]: <name>.html for each doc, in the order given, then
 * index.html linking each page by its title. A name may hold folders (guides/setup); its page
 * links the stylesheet at the site's root, so out/ can be served or opened as files.
 */
export function buildSite(docs) {
  const pages = docs.map(({ name, doc }) => {
    const file = `${name}.html`
    const up = '../'.repeat(name.split('/').length - 1)
    const body = renderToStaticMarkup(createElement(PortableDoc, { value: relink(doc), headingIds: true }))
    const title = titleOf(doc, name)
    const description = toExcerpt(doc, { chars: 160 })
    return { file, title, html: page({ title, description, body, css: `${up}paper-surface.css` }) }
  })
  const items = pages.map((p) => `<li><a href="${escapeAttr(encodeURI(p.file))}">${escapeHtml(p.title)}</a></li>`)
  const index = page({
    title: 'Docs',
    description: '',
    body: `<main class="bp-paper-surface">\n<h1>Docs</h1>\n<ul>\n${items.join('\n')}\n</ul>\n</main>`,
    css: 'paper-surface.css',
  })
  return [...pages.map(({ file, html }) => ({ file, html })), { file: 'index.html', html: index }]
}

/** Every .json under dir as { name, doc }, name its path from dir without .json, sorted. */
export function readDocs(dir) {
  return fs
    .readdirSync(dir, { recursive: true })
    .map((f) => String(f).split(path.sep).join('/'))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({ name: f.slice(0, -'.json'.length), doc: JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const here = fileURLToPath(new URL('..', import.meta.url))
  const docsDir = path.resolve(process.argv[2] ?? path.join(here, 'docs'))
  const outDir = path.resolve(process.argv[3] ?? path.join(here, 'out'))
  fs.mkdirSync(outDir, { recursive: true })
  for (const { file, html } of buildSite(readDocs(docsDir))) {
    fs.mkdirSync(path.dirname(path.join(outDir, file)), { recursive: true })
    fs.writeFileSync(path.join(outDir, file), html)
  }
  fs.copyFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), path.join(outDir, 'paper-surface.css'))
  console.log(`wrote ${path.join(outDir, 'index.html')}`)
}
