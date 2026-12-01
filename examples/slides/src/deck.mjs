// Shows a doc as a talk: `npm start -- talk.json` here writes talk.html, one slide per top-level
// heading (the heading and the blocks under it, cut by @portable-doc/react's section option).
// Blocks before the first heading make a title slide. Arrow keys and space move, the slide number
// sits in the URL hash, and paper-surface.css is inlined, so the one file works offline and prints
// a slide per page. deck(doc) → { slides, html } is the pure part (scripts/example-slides.test.mjs).
import { escapeHtml, headingAnchors, renderPortableDocument } from '@portable-doc/react'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : [])
const isHeading = (b) => typeof b?.type === 'string' && /^(heading|h[1-6])$/.test(b.type)
// The section option's levelOf: h1..h6 by name, else a whole number 1 to 6, else 2.
function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type)
  if (named) return Number(named[1])
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2
}

const STYLE = `html,body{margin:0}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
html.js .slide:not(.on){display:none}
@media print{.slide{display:flex!important;min-height:auto;height:100vh;break-after:page}}`

const SCRIPT = `(()=>{const s=[...document.querySelectorAll('.slide')];if(!s.length)return
document.documentElement.classList.add('js')
const at=()=>Math.min(Math.max((parseInt(location.hash.slice(1),10)||1)-1,0),s.length-1)
const show=()=>{const i=at();s.forEach((e,k)=>e.classList.toggle('on',k===i))}
const go=(i)=>{location.hash='#'+(Math.min(Math.max(i,0),s.length-1)+1)}
addEventListener('hashchange',show)
addEventListener('keydown',(e)=>{if(e.altKey||e.ctrlKey||e.metaKey)return;const k=e.key
const next=k==='ArrowRight'||k==='ArrowDown'||k==='PageDown'||(k===' '&&!e.shiftKey)
const back=k==='ArrowLeft'||k==='ArrowUp'||k==='PageUp'||(k===' '&&e.shiftKey)
if(next||back||k==='Home'||k==='End'){e.preventDefault();go(next?at()+1:back?at()-1:k==='Home'?0:s.length-1)}})
show()})()`

/** The doc as slides ({ anchor, text, html } each; the title slide's anchor is null) and one HTML page. */
export function deck(doc, { css = readCss() } = {}) {
  const blocks = blocksOf(doc)
  const heads = blocks.flatMap((b, i) => (isHeading(b) ? [i] : []))
  const top = Math.min(...heads.map((i) => levelOf(blocks[i])))
  const starts = heads.filter((i) => levelOf(blocks[i]) === top)
  const anchors = headingAnchors(starts.map((i) => blocks[i]))
  // Each slide heading carries its anchor as its id, so the section option finds it; a heading id
  // renders nothing without headingIds, so the markup is the doc's own.
  const withIds = blocks.slice()
  const marked = starts.map((i, k) => {
    let id = anchors.length === starts.length ? anchors[k].id : ''
    if (!id || blocks.some((b, j) => j !== i && b?.id === id)) id = `slide-${k + 1}`
    withIds[i] = { ...blocks[i], id }
    return { anchor: id, text: anchors.length === starts.length ? anchors[k].text.trim() : '' }
  })
  const slides = marked.map((m) => ({ ...m, html: renderPortableDocument(withIds, { section: m.anchor }) }))
  const before = blocks.slice(0, starts.length ? starts[0] : blocks.length)
  if (before.length) slides.unshift({ anchor: null, text: '', html: renderPortableDocument(before) })
  const title =
    (typeof doc?.title === 'string' && doc.title.trim()) || marked.find((m) => m.text)?.text || 'PortableDoc slides'
  const body = slides.map((s) => `<section class="slide"><div class="bp-paper-surface">${s.html}</div></section>`)
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${css.replace(/<\/style/gi, '<\\/style')}
${STYLE}
</style>
</head>
<body>
${body.join('\n')}
<script>${SCRIPT}</script>
</body>
</html>
`
  return { slides, html }
}

function readCss() {
  return fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const input = path.resolve(process.argv[2] ?? 'talk.json')
  const output = input.replace(/(\.json)?$/i, '.html')
  fs.writeFileSync(output, deck(JSON.parse(fs.readFileSync(input, 'utf8'))).html)
  console.log(`wrote ${output}`)
}
