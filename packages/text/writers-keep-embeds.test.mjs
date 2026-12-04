// Every writer keeps an embed of a web address (a video, a map, a form, a slide deck) as a link a
// reader can follow, to its exact target, escaped for the format: a Markdown link, an HTML <a href>
// or <iframe src>, LaTeX's \href, and so on. The word test passes when a writer drops an embed (it
// has few words) or prints its address as bare words; this one does not. Each embed of the goldens,
// of the shared cases (fixtures/) and of the hard cases below is written by each writer in the
// registry (scripts/lib/writers.mjs). A target that is no web address (javascript:, data:text/html,
// file:) is never written as a link, only as the words-only marker every writer gives, ↪ and the
// target. A target that is no address at all is a doc's name, shown by name or expanded
// (text.test.mjs), and held by the word test. Nothing is fetched to make a preview.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, rtfText } from '../../scripts/lib/writers.mjs';
import { isMap, mdUrl, str } from './util.js';

const PLAIN = 'writes an embed as its plain-text words, ↪ and the address, with no link in its format; its link form is the next change';
const HTML_PARA = 'writes an embed as its plain-text words in a paragraph, with no <a href>; its link is the next change';
// What a writer may lose of an embed, each with why: [writer, 'link' | 'unsafe' | 'marker', why].
// This list only shrinks: each row must excuse an embed in this run.
const EXCUSED = [
  ...['LaTeX', 'Confluence', 'man page', 'wikitext', 'reStructuredText', 'Org', 'AsciiDoc', 'DocBook', 'OPML', 'Jira', 'Typst', 'DITA', 'Textile', 'BBCode', 'RTF', 'Slack messages', 'Discord messages'].map((w) => [w, 'link', PLAIN]),
  ['MJML', 'link', HTML_PARA],
  ['reveal.js', 'link', HTML_PARA],
  ...['HTML', 'HTML page'].flatMap((w) => ['link', 'marker'].map((what) => [w, what, 'the core renderer has no embed emitter (@portable-doc/react/embed is opt-in): an embed is its Unsupported block placeholder; the HTML with field and embed blocks writer writes it'])),
  ['HTML with field and embed blocks', 'link', 'the embed emitter draws a target with no pre-rendered HTML as the inert ↪ target placeholder, the Elixir reader\'s twin (goldens/blocks/embed.golden.json); a web target\'s link or frame lands in Barkpark first (Z9)'],
];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its embeds are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its embeds are pinned there first",
  'search chunks': "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, with each \" escaped for JSON",
};
const ALL = WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name));

const embed = (target) => ({ type: 'embed', target });
// Embeds every format has a way to lose: each a block written alone.
const HARD = {
  'a YouTube player': embed('https://www.youtube.com/embed/abc123XYZ_-'),
  'a Vimeo player': embed('https://player.vimeo.com/video/76979871?h=9'),
  'a map': embed('https://www.openstreetmap.org/export/embed.html?bbox=10.7,59.9,10.8,60.0&layer=mapnik'),
  'a form address with & and quotes': embed('https://forms.example.com/f?a=1&b="two"&c=\'three\''),
  'a slide deck embedded in a callout': { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'The deck:' }], slots: { body: [embed('https://slides.example.com/d/deck-1/embed')] } },
  'a javascript: target': embed('javascript:alert(1)'),
  'a data:text/html target': embed('data:text/html,<script>alert(2)</script>'),
  'a file: path': embed('file:///etc/passwd'),
};

const ADDRESS = /^[a-z][a-z0-9+.-]*:/i;
const WEB = /^https?:\/\/[^/\s]/i;

/** Each embed in `blocks` whose target is an address, as a unit: the top block holding it, written alone. */
function unitsIn(blocks, where, out, names) {
  const walk = (x, top) => {
    if (Array.isArray(x)) return x.forEach((y) => walk(y, top));
    if (!isMap(x)) return;
    if (x.type === 'embed') {
      const target = str(x.target);
      if (ADDRESS.test(target)) out.push({ where, blocks: [top], target, safe: WEB.test(target) });
      else names.push(where);
    }
    Object.values(x).forEach((y) => walk(y, top));
  };
  for (const b of blocks) walk(b, b);
}

/** Every unit of the goldens, the shared cases and the hard cases, each once, and where a doc's name was seen. */
async function allUnits() {
  const docs = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) docs.push([`${folder} ${name}`, blocks]);
  for (const [name, block] of Object.entries(HARD)) {
    assert.ok(validate({ blocks: [block] }).ok, name);
    docs.push([`this test: ${name}`, [block]]);
  }
  const out = [];
  const names = [];
  for (const [where, blocks] of docs) unitsIn(blocks, where, out, names);
  const seen = new Set();
  return { names, units: out.filter((u) => !seen.has(JSON.stringify(u.blocks)) && seen.add(JSON.stringify(u.blocks))) };
}

/* ── how each format links an address ── */

const escXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// An attribute holding the address, its ' as written or as any of its references.
const attr = (out, name, u) => ["'", '&#x27;', '&#39;', '&apos;'].some((q) => out.includes(`${name}="${escXml(u).replace(/'/g, q)}"`));
const htmlLink = (out, u) => attr(out, 'href', u) || (/<iframe\b/.test(out) && attr(out, 'src', u));
const latexAddr = (u) => u.replace(/[\\{}^\s]/g, (c) => encodeURIComponent(c)).replace(/[#%&]/g, (c) => `\\${c}`);
// roff's escapes read back, so an address with a - in it is found.
const unroff = (s) => s.replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\'));
// Whether `out` links `u` in the format: its link form, its address escaped as the format escapes
// one. Plain text has no link but the address itself; speech says no address, so it has none.
const LINKS = {
  markdown: (out, u) => out.includes(`](${mdUrl(u)})`) || out.includes(`<${u}>`),
  text: (out, u) => out.includes(u),
  html: htmlLink,
  mjml: htmlLink,
  revealjs: htmlLink,
  xml: (out, u) => attr(out, 'href', u) || attr(out, 'ri:value', u) || out.includes(`<ac:parameter ac:name="url">${escXml(u)}</ac:parameter>`),
  latex: (out, u) => out.includes(`\\href{${latexAddr(u)}}`) || out.includes(`\\url{${latexAddr(u)}}`),
  roff: (out, u) => out.includes(`.UR ${u}`),
  wikitext: (out, u) => out.includes(`[${u} `) || out.includes(`[${u}]`),
  rst: (out, u) => out.includes(`<${u}>\``),
  org: (out, u) => out.includes(`[[${u}]`),
  asciidoc: (out, u) => out.includes(`link:${u}[`) || out.includes(`link:++${u}++[`) || out.includes(`${u}[`),
  docbook: (out, u) => attr(out, 'xlink:href', u) || attr(out, 'url', u),
  dita: (out, u) => attr(out, 'href', u),
  opml: (out, u) => attr(out, 'url', u),
  jira: (out, u) => out.includes(`|${u}]`) || out.includes(`[${u}]`),
  typst: (out, u) => out.includes(`#link("${u.replace(/[\\"]/g, '\\$&')}")`),
  textile: (out, u) => out.includes(`":${u}`),
  bbcode: (out, u) => out.includes(`[url=${u}]`) || out.includes(`[url]${u}[/url]`),
  // RTF, read through rtfText: a HYPERLINK field's address.
  rtf: (out, u) => out.includes(`HYPERLINK "${u}"`),
  slack: (out, u) => [`<${u.replace(/[|<>\s]/g, encodeURIComponent)}>`, `<${u.replace(/[|<>\s]/g, encodeURIComponent)}|`].some((f) => out.includes(f)),
  discord: (out, u) => out.includes(`<${u.replace(/[<>\s]/g, encodeURIComponent)}>`),
  ssml: null,
};
// The words-only marker every writer gives an embed it does not link.
const MARKER = '↪';

/** What `writer` loses of the unit: 'link' for a web target it does not link, 'unsafe' for another it links, 'marker' when that one has no ↪. */
function losses(writer, unit) {
  const raw = writer.write(unit.blocks).output;
  const out = writer.writes === 'roff' ? unroff(raw) : writer.writes === 'rtf' ? rtfText(raw) : raw;
  const linked = LINKS[writer.writes];
  if (unit.safe) return linked && !linked(out, unit.target) ? ['link'] : [];
  const lost = [];
  if (linked && writer.writes !== 'text' && linked(out, unit.target)) lost.push('unsafe');
  if (!out.includes(MARKER)) lost.push('marker');
  return lost;
}

test('every writer keeps each embed of a web address as a link to its exact target, and links no other target, or a listed row excuses it', async () => {
  const { names, units } = await allUnits();
  // No skip-pass (Z8): the golden's embed of a doc's name, and each hard case.
  assert.ok(names.some((where) => where.startsWith('goldens/blocks/embed')), 'the embed golden was not read');
  assert.ok(units.filter((u) => u.safe).length >= 5, `${units.filter((u) => u.safe).length} web embeds`);
  assert.ok(units.filter((u) => !u.safe).length >= 3, `${units.filter((u) => !u.safe).length} unsafe embeds`);
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  assert.deepEqual(WRITERS.filter((w) => !Object.hasOwn(LINKS, w.writes) && !Object.hasOwn(UNREAD, w.name)).map((w) => w.name), [], 'a writer whose format this test has no link form for');
  const used = new Set();
  const wrong = [];
  for (const writer of ALL) {
    for (const unit of units) {
      for (const what of losses(writer, unit)) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} ${what === 'link' ? 'does not link' : what === 'unsafe' ? 'links the unsafe target' : 'gives no ↪ marker for'} ${unit.target} at ${unit.where}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} embeds lost or unsafe`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no embed needs: take them out');
});

test('readable Markdown links a web embed with its & escaped, and writes a javascript: one as words', () => {
  const md = (target) => WRITERS.find((w) => w.name === 'readable Markdown').write([embed(target)]).output;
  const web = md('https://maps.example.com/?q=a&z=3');
  assert.ok(web.startsWith('↪ [') && web.includes('](https://maps.example.com/?q=a\\&z=3)'), web);
  const unsafe = md('javascript:alert(1)');
  assert.ok(unsafe.startsWith('↪ ') && unsafe.includes('alert') && !unsafe.includes('](') && !unsafe.includes('<javascript'), unsafe);
});
