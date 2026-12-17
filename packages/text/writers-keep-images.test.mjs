// Every writer keeps every image: its alt's words, its safe address (full when a baseUrl is
// given) and its size where the format holds one (HTML and email width= and height=, Confluence's
// ac:width and ac:height, DocBook's contentwidth and contentdepth, DITA's width and height in px, LaTeX's \includegraphics width), and a figure's caption. Each image,
// figure, field-image and card media item of the goldens, of the shared cases (fixtures/) and of
// the hard cases below is written alone by each writer in the registry (scripts/lib/writers.mjs),
// the chat messages too, and by the email writer. An unsafe address (javascript:, //host, data:, an svg too) is
// refused by one rule, safeImageUrl in util.js (React's safeMediaSrc), and is in no output.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, declared, excusedOf } from '../../scripts/lib/writers.mjs';
import { toEmailHtml, toLatex, toMarkdown, toPlainText } from './index.js';
import { isMap, mdUrl, safeImageUrl, str } from './util.js';
import { movedOut } from '../../scripts/lib/app-pack-types.mjs';
import { readBlockSchema } from '../validate/spec-schema.js';

// Barkpark's split moves field-image to an app pack (scripts/lib/app-pack-types.mjs). The writers still write it,
// for docs saved before, so its hard cases are still written; once the spec has no field-image, the one thing
// validate may say of one is that field-image is no block type.
const FIELD_IMAGE_MOVED = movedOut('field-image', readBlockSchema());
/** A hard case validates, or, once field-image is moved out, fails only for being a field-image. */
const validOrMoved = (block) => {
  const r = validate({ blocks: [block] });
  return r.ok || (FIELD_IMAGE_MOVED && r.errors.every((e) => e.code === 'unknown_block_type' && e.message === '"field-image" is not a PortableDoc block type'));
};

const HTML = ['HTML', 'HTML page'];
// What a writer may lose of an image, each with why: [writer, kind, 'alt' | 'address' | 'size' |
// 'caption' | 'unsafe', why]. This list only shrinks: each row must excuse an image in this run.
// Each writer's own, from its file: keeps['images'].excused in its file's keeps.
const EXCUSED = excusedOf('images');
// Writers this test does not read yet, each with why.
// Each writer's own, from its file: keeps['images'].unread in its file's keeps.
const UNREAD = declared('images', 'unread');
// Shared-case folders whose images this test does not read, each with why.
const FOLDERS_UNREAD = {
  'round-trip': "generated forms of each block with sample values ('Sample text' as a width, an address or a label), no images a writer owes a size or an address; round-trip.test.mjs reads each back",
};
// The email writer is no registry writer (NOT_A_WRITER), but it writes a doc's images.
const EXTRA = [{ name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) }];
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];

const CAPTION = 'The barn at noon, see https://example.com/barn';
const img = (src, alt, more = {}) => ({ type: 'image', src, alt, ...more });
// Images every format has a way to lose: each a block written alone.
const HARD = {
  'a figure of an alt with brackets and quotes, a path with spaces and parentheses, a width and a caption with a link': { type: 'figure', caption: CAPTION, child: img('my pic (1).png', 'Barn [north] "old" side', { width: 300 }) },
  'a width only': img('https://example.com/wide.png', 'A wide view', { width: 480 }),
  'a javascript: src': img('javascript:alert(1)', 'Unsafe one'),
  'a //host src': img('//evil.example/x.png', 'Unsafe two'),
  'a data:image/svg+xml src': img('data:image/svg+xml,<svg onload=alert(1)>', 'Unsafe three'),
  'a figure of a javascript: src with a caption': { type: 'figure', caption: 'Kept caption', child: img('javascript:alert(2)', 'Unsafe four') },
  'card media of a //host src': { type: 'card', slots: { media: [{ src: '//evil.example/m.png', alt: 'Unsafe media' }] } },
  'a field-image of a javascript: value': { type: 'field-image', label: 'Unsafe field', value: 'javascript:alert(3)' },
  // A safe one too, so a field-image is written with no golden of it (after Barkpark's split).
  'a field-image of a web address': { type: 'field-image', label: 'Safe field', value: 'https://example.com/field.png' },
};

/** An image's parts as this test reads them: its alt, its address and its size. */
const parts = (kind, x, alt = x.alt) => ({ kind, alt: str(alt), src: str(x.src).trim(), width: x.width, height: x.height });

/** Each image, figure with a caption, field-image and card media item in `blocks`, as a unit holding it alone. */
function unitsIn(blocks, where, out) {
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!isMap(x)) return;
    if (x.type === 'image' && str(x.src).trim() !== '') out.push({ where, blocks: [x], ...parts('image', x) });
    if (x.type === 'figure' && str(x.caption).trim() !== '') {
      const child = isMap(x.child) && x.child.type === 'image' ? parts('figure', x.child) : { kind: 'figure', alt: '', src: '' };
      out.push({ where, blocks: [x], ...child, caption: str(x.caption) });
    }
    if (x.type === 'field-image' && typeof x.value === 'string' && x.value.trim() !== '') out.push({ where, blocks: [x], ...parts('field-image', { src: x.value }, x.label) });
    if (x.type === 'card' && isMap(x.slots)) {
      for (const m of Array.isArray(x.slots.media) ? x.slots.media : []) if (isMap(m) && str(m.src).trim() !== '') out.push({ where, blocks: [{ type: 'card', slots: { media: [m] } }], ...parts('card media', m) });
    }
    Object.values(x).forEach(walk);
  };
  walk(blocks);
}

/** Every unit of the goldens, the shared cases and the hard cases, each once. */
async function allUnits() {
  const docs = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their images only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) if (!Object.hasOwn(FOLDERS_UNREAD, folder)) docs.push([`${folder} ${name}`, blocks]);
  for (const [name, block] of Object.entries(HARD)) {
    assert.ok(validOrMoved(block), name);
    docs.push([`this test: ${name}`, [block]]);
  }
  const out = [];
  for (const [where, blocks] of docs) unitsIn(blocks, where, out);
  const seen = new Set();
  return out.filter((u) => {
    const key = JSON.stringify(u.blocks);
    return !seen.has(key) && seen.add(key);
  });
}

/* ── how each format holds an image ── */

// A word of an alt or a caption: letters and digits, which every format's escapes leave whole.
const words = (s) => s.match(/[\p{L}\p{N}]+/gu) ?? [];
const latexAddr = (u) => u.replace(/[\\{}^\s]/g, (c) => encodeURIComponent(c)).replace(/[#%&]/g, (c) => `\\${c}`);
const escXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// An address as each format writes it: as is, URL-encoded, a Markdown destination, a LaTeX argument, an XML attribute.
const forms = (u) => [u, encodeURI(u), mdUrl(u), latexAddr(u), escXml(u)];
// roff's escapes read back, so an address with a - in it is found.
const unroff = (s) => s.replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\'));

const WEB = /^https?:/i;
// Whether a format keeps this address: a mail reader and a chat load only a web address, and
// pdflatex reads only a file inside the doc's folder (never /etc/…, ~/… or ../…) or links a web one.
const KEEPS_ADDRESS = {
  email: (u) => WEB.test(u),
  slack: (u) => WEB.test(u),
  discord: (u) => WEB.test(u),
  // Speech says an image as its alt text, no address.
  ssml: () => false,
  latex: (u) => WEB.test(u) || (!/^[/\\~|"]/.test(u) && !/(^|[/\\])\.\.([/\\]|$)/.test(u)),
};
const sized = (u, k) => Number.isInteger(u[k]) && u[k] > 0;
// A size as each format holds one, where it has a place.
const HOLDS_SIZE = {
  html: (out, u) => ['width', 'height'].every((k) => !sized(u, k) || out.includes(` ${k}="${u[k]}"`)),
  email: (out, u) => ['width', 'height'].every((k) => !sized(u, k) || out.includes(` ${k}="${u[k]}"`)),
  xml: (out, u) => ['width', 'height'].every((k) => !sized(u, k) || out.includes(` ac:${k}="${u[k]}"`)),
  docbook: (out, u) => [['width', 'contentwidth'], ['height', 'contentdepth']].every(([k, a]) => !sized(u, k) || out.includes(` ${a}="${u[k]}px"`)),
  dita: (out, u) => ['width', 'height'].every((k) => !sized(u, k) || out.includes(` ${k}="${u[k]}px"`)),
  // A web image is a link in LaTeX, with no size: only an included file has one.
  latex: (out, u) => !out.includes('\\includegraphics') || !sized(u, 'width') || out.includes(`\\includegraphics[width=${u.width}px]`),
};
// The marks of an unsafe address, which no output may hold.
const UNSAFE_MARKS = ['javascript:', 'evil.example', 'data:'];
// A portabledoc fence holds blocks as JSON, code no reader loads: import checks its addresses itself.
const unfenced = (s) => s.replace(/^(`{3,}|~{3,})portabledoc\n[\s\S]*?\n\1$/gm, '');

/** What `writer` loses of the unit: 'alt', 'address', 'size', 'caption' or, for an unsafe address, 'unsafe' when it writes it. */
function losses(writer, unit) {
  const raw = writer.write(unit.blocks).output;
  const out = writer.writes === 'roff' ? unroff(raw) : raw;
  const lost = [];
  const url = unit.src === '' ? null : safeImageUrl(unit.src);
  if (unit.src !== '' && url === null) {
    const live = unfenced(out);
    if (live.includes(unit.src) || UNSAFE_MARKS.some((m) => unit.src.toLowerCase().includes(m) && live.toLowerCase().includes(m))) lost.push('unsafe');
  } else if (url !== null) {
    if (!words(unit.alt).every((w) => out.includes(w))) lost.push('alt');
    const kept = KEEPS_ADDRESS[writer.writes]?.(url) ?? true;
    if (kept && !forms(url).some((f) => out.includes(f))) lost.push('address');
    if (kept && HOLDS_SIZE[writer.writes] && !HOLDS_SIZE[writer.writes](out, unit)) lost.push('size');
  }
  if (unit.caption !== undefined && !words(unit.caption).every((w) => out.includes(w))) lost.push('caption');
  return lost;
}

test("every writer keeps each image's alt, safe address, size and caption as its format allows, and writes no unsafe address, or a listed row excuses it", async () => {
  const units = await allUnits();
  // No skip-pass (Z8): the goldens' image, figure and field-image, the shared cases' card media and each hard case.
  assert.ok(units.length >= Object.keys(HARD).length + 4, `${units.length} images`);
  for (const kind of ['image', 'figure', 'field-image', 'card media']) assert.ok(units.some((u) => u.kind === kind && u.src !== '' && safeImageUrl(u.src) !== null), `no safe ${kind} to write`);
  for (const kind of ['image', 'figure', 'field-image', 'card media']) assert.ok(units.some((u) => u.kind === kind && u.src !== '' && safeImageUrl(u.src) === null), `no unsafe ${kind} to refuse`);
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  for (const writer of ALL) {
    for (const unit of units) {
      for (const what of losses(writer, unit)) {
        const row = EXCUSED.find(([w, kind, a]) => w === writer.name && kind === unit.kind && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} ${what === 'unsafe' ? 'writes the unsafe address' : `loses the ${what}`} of the ${unit.kind} at ${unit.where}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} images lose a part`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, kind, a]) => `${w} ${kind} ${a}`), [], 'excused rows no image needs: take them out');
});

test('a relative src is written full against baseUrl in Markdown and plain text, and an unsafe one is still refused', () => {
  const baseUrl = 'https://docs.example.com/guide/';
  const doc = [img('my pic (1).png', 'Barn'), { type: 'card', slots: { media: [{ src: 'img/card.png', alt: 'Card' }] } }, img('//evil.example/x.png', 'Unsafe')];
  const md = toMarkdown(doc, { baseUrl });
  assert.ok(md.includes('![Barn](https://docs.example.com/guide/my%20pic%20%281%29.png)'), md);
  assert.ok(md.includes('![Card](https://docs.example.com/guide/img/card.png)'), md);
  const text = toPlainText(doc, { baseUrl });
  assert.ok(text.includes('Image: Barn (https://docs.example.com/guide/my%20pic%20(1).png)'), text);
  for (const out of [md, text]) assert.ok(!out.includes('evil.example') && out.includes('Unsafe'), out);
});

test('a figure of alt a [b] "c", src my pic (1).png, width 300 and a captioned link keeps them in readable Markdown, HTML, LaTeX and email', () => {
  const fig = (src) => [{ type: 'figure', caption: CAPTION, child: img(src, 'a [b] "c"', { width: 300 }) }];
  const md = toMarkdown(fig('my pic (1).png'));
  assert.ok(md.includes('![a \\[b\\] "c"](my%20pic%20%281%29.png)'), md);
  assert.ok(md.includes('https://example.com/barn'), md);
  const html = WRITERS.find((w) => w.name === 'HTML').write(fig('my pic (1).png')).output;
  assert.ok(html.includes('src="./my pic (1).png" alt="a [b] &quot;c&quot;"'), html);
  assert.ok(html.includes(' width="300"') && html.includes('https://example.com/barn</figcaption>'), html);
  const tex = toLatex(fig('my pic (1).png'), { body: true });
  assert.ok(tex.includes('% a [b] "c"\n\\includegraphics[width=300px]{my\\%20pic\\%20(1).png}'), tex);
  assert.ok(tex.includes('\\caption{The barn at noon, see https://example.com/barn}'), tex);
  // A mail reader loads only a web address: a path is its alt, and a web address an <img> with its width.
  const mail = toEmailHtml(fig('my pic (1).png'));
  assert.ok(mail.includes('>a [b] &quot;c&quot;</p>') && mail.includes('>The barn at noon, see https://example.com/barn</p>'), mail);
  assert.doesNotMatch(mail, /<img/);
  const web = toEmailHtml(fig('https://example.com/my pic (1).png'));
  assert.ok(web.includes('<img src="https://example.com/my pic (1).png" alt="a [b] &quot;c&quot;"') && web.includes(' width="300"'), web);
});
