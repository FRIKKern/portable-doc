// Renders the playground's starter doc to a full HTML page: `npm start` here writes
// out/index.html with a copy of @portable-doc/react/paper-surface.css beside it, so opening
// out/index.html in a browser shows the doc as a styled page. renderPage(doc) is the pure part
// (scripts/example-react-app*.test.mjs run it); the rest only reads the starter and writes files.
// Beside the doc sits a Contents sidebar from headingAnchors: the same ids headingIds writes, so
// each link lands on its heading. A doc with no headings gets no sidebar.
import { PortableDoc, escapeAttr, escapeHtml, headingAnchors } from '@portable-doc/react'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const SIDEBAR_STYLE = `<style>
.page{display:grid;grid-template-columns:minmax(10rem,16rem) minmax(0,1fr);gap:2rem;align-items:start}
.page>nav{position:sticky;top:1rem}
.page>nav ul{list-style:none;margin:0;padding:0}
.page>nav .toc-l2{padding-left:1rem}
.page>nav .toc-l3{padding-left:2rem}
@media (max-width:40rem){.page{grid-template-columns:minmax(0,1fr)}.page>nav{position:static}}
</style>
`

function contents(anchors) {
  const items = anchors.map(
    (a) => `<li class="toc-l${a.level}"><a href="#${escapeAttr(a.id)}">${escapeHtml(a.text.trim() || a.id)}</a></li>`,
  )
  return `<nav aria-label="Contents">\n<ul>\n${items.join('\n')}\n</ul>\n</nav>\n`
}

export function renderPage(doc) {
  const body = renderToStaticMarkup(createElement(PortableDoc, { value: doc, headingIds: true }))
  const anchors = headingAnchors(doc)
  const title =
    (typeof doc?.title === 'string' && doc.title.trim()) || anchors.find((a) => a.text.trim())?.text.trim() || 'PortableDoc example'
  const main = anchors.length ? `<div class="page">\n${contents(anchors)}<main>\n${body}\n</main>\n</div>` : body
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="paper-surface.css">
${anchors.length ? SIDEBAR_STYLE : ''}</head>
<body>
${main}
</body>
</html>
`
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const starter = new URL('../../../scripts/playground/starter.json', import.meta.url)
  const out = new URL('../out/', import.meta.url)
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(new URL('index.html', out), renderPage(JSON.parse(fs.readFileSync(starter, 'utf8'))))
  fs.copyFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), new URL('paper-surface.css', out))
  console.log(`wrote ${fileURLToPath(new URL('index.html', out))}`)
}
