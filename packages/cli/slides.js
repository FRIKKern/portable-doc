// SPDX-License-Identifier: Apache-2.0
// A doc as a talk: `portable-doc render --format slides` and examples/slides both call deck(doc).
// Each heading at the slide level or higher (the doc's top heading level unless `level` is given)
// starts a slide holding it and the blocks after it, up to the next; blocks before the first make
// a title slide under the doc's title. One file: paper-surface.css and a small script inline, a
// Content-Security-Policy that runs only that script (by its hash), the slide number in the URL hash.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { escapeHtml, headingAnchors, renderPortableDocument } from '@portable-doc/react';
import { toPlainText } from '@portable-doc/text';
import { pageLang } from './page-lang.js';
import { slideCut } from './slide-cut.js';

/** Words past which a slide likely runs off the screen; it is kept whole and named, never cut. */
export const MAX_WORDS = 150;

// With the script on, the screen is a column: the slide scrolls in the room above the bar, so the bar never lies over
// it. The auto margins centre a short slide and, unlike justify-content, leave the top of a long one in reach. With
// scripts off every slide shows in a row, without the bar; print has no bar either.
const STYLE = `html,body{margin:0}
.slide{box-sizing:border-box;min-height:100vh;padding:6vh 8vw;display:flex;flex-direction:column;justify-content:center}
.slide-nav{display:none}
html.js .slide:not(.on){display:none}
@media screen{html.js body{display:flex;flex-direction:column;height:100vh;height:100dvh}
html.js .slide{flex:1;min-height:0;overflow:auto;justify-content:flex-start}
html.js .slide>div{margin:auto 0}
.slide:focus,.slide [tabindex="-1"]:focus{outline:none}
html.js .slide-nav{display:flex;flex:none;align-items:center;justify-content:space-between;gap:8px;padding:8px 8vw;border-top:1px solid var(--paper-rule);font-size:1rem;color:var(--paper-ink)}
.slide-nav button{min-width:44px;min-height:44px;padding:8px 16px;font:inherit;color:inherit;background:none;border:1px solid var(--paper-ink-faint-line);border-radius:0;cursor:pointer}
.slide-nav button:focus-visible{outline:2px solid var(--paper-accent);outline-offset:2px}
.slide-nav button[aria-disabled="true"]{opacity:.4;cursor:default}}
@media print{.slide{display:flex!important;min-height:auto;break-after:page}.slide:last-of-type{break-after:auto}}`;

// What the address names, in this order: a slide by its number (#3), a heading by its id (#prices), else the slide
// already shown. A number is always the slide's, so a link in the deck to a heading named "3" is taken by the click
// listener, which goes to that heading's slide. `mine` is the address go() just wrote: it has shown the slide already.
// land() shows slide i and, given el, that heading in it. Focus stays on a button pressed (off is aria-disabled, as a
// disabled button would drop it), else moves to the heading, since the slide it was on is gone; opening moves nothing.
// Keys turn the slides only from the page itself, a spot land() focused (tabindex -1) or the bar, whose buttons keep
// space; anywhere else they belong to what has focus.
const SCRIPT = `(()=>{const s=[...document.querySelectorAll('.slide')];if(!s.length)return
const nav=document.querySelector('.slide-nav'),[prev,fwd]=nav?nav.querySelectorAll('button'):[]
let now=-1,mine=''
document.documentElement.classList.add('js')
const number=(h)=>/^#[0-9]+$/.test(h)?+h.slice(1):null
const slideOf=(e)=>s.findIndex((x)=>x.contains(e))
const named=(h)=>{const id=h.slice(1);let plain=id;try{plain=decodeURIComponent(id)}catch{}
const e=document.getElementById(id)||document.getElementById(plain);return e&&slideOf(e)>=0?e:null}
const land=(i,el,hold)=>{const first=now<0,top=s[i].firstElementChild.firstElementChild;now=i
s.forEach((e,k)=>e.classList.toggle('on',k===i))
if(nav){prev.setAttribute('aria-disabled',i===0);fwd.setAttribute('aria-disabled',i===s.length-1)
nav.querySelector('span').textContent='Slide '+(i+1)+' of '+s.length}
for(let p=el;p;p=p.parentElement)if(p.localName==='details')p.open=true
if(el&&el!==top)el.scrollIntoView();else s[i].scrollTop=0
if(first)return
if(hold)hold.focus()
else if(!nav||!nav.contains(document.activeElement)){const f=el||(top&&top.matches('h1,h2,h3')?top:s[i]);f.tabIndex=-1;f.focus({preventScroll:true})}}
const go=(i,el,hold)=>{i=Math.min(Math.max(i,0),s.length-1)
if(i!==now){mine='#'+(i+1);location.hash=mine;land(i,el,hold)}else if(el)land(i,el)}
const show=()=>{const h=location.hash,n=number(h),el=named(h),own=mine&&h===mine;mine=''
if(own)return
if(!h)land(0)
else if(n>=1&&n<=s.length)land(n-1)
else if(el)land(slideOf(el),el)
else if(n!==null)land(n?s.length-1:0)
else if(now<0)land(0)}
addEventListener('hashchange',show)
addEventListener('click',(e)=>{if(e.defaultPrevented||e.button||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
const a=e.target.closest('a[href]'),h=a?a.getAttribute('href'):'',el=number(h)===null?null:named(h)
if(el){e.preventDefault();go(slideOf(el),el)}})
addEventListener('keydown',(e)=>{const k=e.key,t=e.target.matches?e.target:document.body,bar=nav&&nav.contains(t)
if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||(bar?k===' ':!t.matches('body,html,[tabindex="-1"]')))return
const next=k==='ArrowRight'||k==='ArrowDown'||k==='PageDown'||(k===' '&&!e.shiftKey)
const back=k==='ArrowLeft'||k==='ArrowUp'||k==='PageUp'||(k===' '&&e.shiftKey)
if(next||back||k==='Home'||k==='End'){e.preventDefault();go(next?now+1:back?now-1:k==='Home'?0:s.length-1,null,bar?t:null)}})
if(nav){prev.addEventListener('click',()=>go(now-1,null,prev));fwd.addEventListener('click',()=>go(now+1,null,fwd))}
show()})()`;

// As render --standalone's policy: only the deck's script runs (by its hash), inline styles apply,
// and the page loads nothing but the doc's own media.
const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

// The bar under the slide, for two slides or more. Its words are English, as the print button's are, and say so; the
// surface class gives it the slide's type and colours.
const bar = (count) => (count < 2 ? '' : `<nav class="slide-nav bp-paper-surface" aria-label="Slides" lang="en"><button type="button" aria-disabled="true">Previous</button><span role="status">Slide 1 of ${count}</span><button type="button" aria-disabled="false">Next</button></nav>\n`);

const wordsIn = (blocks) => toPlainText(blocks).split(/\s+/).filter(Boolean).length;

/**
 * The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null) and one HTML
 * page. `level` (1 to 6) is the lowest heading level that starts a slide; `blocks` the renderer's custom
 * block renderers; `long` the slides over MAX_WORDS. The page's headings carry the ids headingIds gives the
 * whole doc, so its links find them; a slide's own `html` carries none.
 */
export function deck(doc, { css = readCss(), level, blocks: renderers } = {}) {
  const { before, sections } = slideCut(doc, level);
  const anchors = headingAnchors(sections.map((cut) => cut[0]));
  const render = (list, more) => renderPortableDocument(list, { ...(renderers ? { blocks: renderers } : {}), ...more });
  const slides = sections.map((cut, k) => {
    const named = anchors.length === sections.length;
    return { anchor: (named && anchors[k].id) || `slide-${k + 1}`, text: named ? anchors[k].text.trim() : '', html: render(cut), words: wordsIn(cut) };
  });
  const own = typeof doc?.title === 'string' ? doc.title.trim() : '';
  if (before.length) slides.unshift({ anchor: null, text: own, html: render(before), words: wordsIn(before) });
  const title = own || slides.find((s) => s.text)?.text || 'PortableDoc slides';
  // Each slide is a render of its own, so they share one set of ids: a second "Prices" is prices-2 on any slide.
  const seen = new Set();
  const withId = (block, ctx, renderDefault) => {
    ctx.headingIds = seen;
    return renderDefault();
  };
  const blockOverrides = { heading: withId, h1: withId, h2: withId, h3: withId };
  const body = (before.length ? [before, ...sections] : sections).map((cut, k) => `<section class="slide"><div class="bp-paper-surface">${slides[k].anchor === null && own ? `<h1>${escapeHtml(own)}</h1>` : ''}${render(cut, { blockOverrides })}</div></section>`);
  const { lang = 'en', dir } = pageLang(doc);
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}"${dir ? ` dir="${dir}"` : ''}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${String(css).replace(/<\/style/gi, '<\\/style')}
${STYLE}
</style>
</head>
<body>
${body.join('\n')}
${bar(slides.length)}<script>${SCRIPT}</script>
</body>
</html>
`;
  return { slides, html, long: slides.flatMap((s, i) => (s.words > MAX_WORDS ? [{ number: i + 1, text: s.text, words: s.words, limit: MAX_WORDS }] : [])) };
}

function readCss() {
  return fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');
}
