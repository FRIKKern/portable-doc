import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { parse as parseJs } from 'acorn';
import { transformSync } from 'esbuild';
import { underBudget } from './lib/cpu-budget.mjs';
import { validate } from '@portable-doc/validate';
import { renderPortableDocument } from '@portable-doc/react';
import { bundlePlayground } from './playground/build.mjs';
import { playgroundExamples } from './playground/examples.mjs';
import { parseJson, prettyBytes, tidyJson } from './playground/parse.js';
import { decodeShare, encodeShare, MAX_DOC_BYTES, overCap, utf8Length } from './playground/share.js';
import { docFromMarkdown, outputsOf } from './playground/outputs.js';
import { docFromHtml } from './playground/paste-html.js';
import { shiftLines } from './playground/editing.js';
import * as waysIn from './playground/ways-in.js';
import { JSDOM } from 'jsdom';
import MarkdownIt from 'markdown-it';
import { DOCS_SITE } from '../packages/cli/lsp-explain.js';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { browserBuildSync as buildSync } from './playground/build.mjs';
import { TEXT_FORMATS } from '../packages/cli/text-formats.js';
import { MIN_BLOCK_GOLDENS } from './lib/pack.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

test('the playground bundle is byte-identical across builds and carries no paths or source map', () => {
  const first = bundlePlayground();
  assert.ok(first.equals(bundlePlayground()), 'two builds differ');
  const text = first.toString('utf8');
  assert.ok(first.length > 100_000, `${first.length} bytes: React or the renderer is missing`);
  assert.doesNotMatch(text, /sourceMappingURL|\/Users\/|\/Volumes\/|[A-Z]:\\\\/);
  assert.doesNotMatch(text, /\bprocess\.env\b/, 'NODE_ENV was not defined for the browser');
});

test('the example menu opens on the starter doc and covers every golden block type', () => {
  const examples = playgroundExamples();
  const types = fs.readdirSync(path.join(root, 'goldens', 'blocks')).filter((file) => file.endsWith('.golden.json')).map((file) => file.replace('.golden.json', '')).sort();
  assert.ok(types.length >= MIN_BLOCK_GOLDENS, `${types.length} goldens`);
  assert.deepEqual(examples.filter((example) => example.group === 'Block types').map((example) => example.doc.blocks[0].type).sort(), types);
  assert.equal(new Set(examples.map((example) => example.id)).size, examples.length, 'example ids repeat');
  const [starter] = examples;
  assert.equal(starter.id, 'starter');
  assert.deepEqual(validate(starter.doc), { ok: true });
  const blocks = starter.doc.blocks;
  for (const type of ['heading', 'paragraph', 'list', 'callout', 'code', 'table']) assert.ok(blocks.some((block) => block.type === type), `starter has no ${type}`);
  const marks = blocks.filter((block) => block.type === 'paragraph').flatMap((block) => block.content).flatMap((node) => node.marks ?? []).map((mark) => mark.type);
  for (const mark of ['bold', 'italic', 'code', 'link']) assert.ok(marks.includes(mark), `starter has no ${mark} mark`);
  assert.equal(validate(examples.find((example) => example.id === 'three-mistakes').doc).ok, false);
});

test('share links round-trip a doc, compressed or not, and bad JSON says its line and column', async () => {
  const text = JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Blåbær ✓ 🐕' }, ...Array.from({ length: 30 }, (_, i) => ({ type: 'paragraph', content: `line ${i}` }))] });
  const packed = await encodeShare(text);
  assert.match(packed, /^#doc=pack\.[A-Za-z0-9_-]+$/);
  assert.equal(await decodeShare(packed), text);
  const plain = await encodeShare(text, { compress: false });
  assert.match(plain, /^#doc=json\.[A-Za-z0-9_-]+$/);
  assert.equal(await decodeShare(plain), text);
  assert.equal(await decodeShare('#blocks'), null);
  await assert.rejects(decodeShare('#doc=zip.AAAA'), /unknown format "zip"/);
  assert.deepEqual(parseJson('{\n  "blocks": [\n    { "type": "x", }\n  ]\n}').error, { line: 3, column: 20, message: 'unexpected "}": JSON allows no comma after the last item' });
  assert.deepEqual(parseJson('[1, 2').error, { line: 1, column: 6, message: 'the text ends too early' });
  assert.deepEqual(parseJson('["\u{1F600}", nope]').error, { line: 1, column: 7, message: 'unexpected "n"' });
  assert.deepEqual(parseJson('').error, { line: null, column: null, message: 'the JSON is empty' });
  assert.deepEqual(parseJson('  \n').error, { line: null, column: null, message: 'the JSON is empty' });
  assert.equal(parseJson('['.repeat(50_000) + ']'.repeat(50_000)).ok, true);
  assert.deepEqual(parseJson('\uFEFF{"blocks":[]}'), { ok: true, value: { blocks: [] } });
  assert.equal(parseJson('\uFEFF[1, 2').error.column, 6);
});

test('a share link refuses a doc too big to open, packed or plain, and a damaged link says so', async () => {
  const huge = `{"blocks":[{"type":"paragraph","content":"${'a'.repeat(20_000_000)}"}]}`;
  const bomb = `#doc=deflate.${zlib.deflateRawSync(Buffer.from(huge), { level: 9 }).toString('base64url')}`;
  assert.ok(bomb.length < 40_000, `${bomb.length} chars`);
  await assert.rejects(decodeShare(bomb), /^Error: This link holds a doc too big to open \(over 2 MB\)$/);
  const over = 'a'.repeat(MAX_DOC_BYTES + 1);
  await assert.rejects(decodeShare(`#doc=json.${Buffer.from(over).toString('base64url')}`), /too big to open/);
  await assert.rejects(decodeShare(`#doc=deflate.${zlib.deflateRawSync(Buffer.from(over)).toString('base64url')}`), /too big to open/);
  await assert.rejects(encodeShare(over), /too big to share/);
  const fits = 'a'.repeat(MAX_DOC_BYTES);
  assert.equal(await decodeShare(await encodeShare(fits)), fits);
  await assert.rejects(decodeShare(`#doc=deflate.${Buffer.from('not deflate at all, just text').toString('base64url')}`), /^Error: This link is damaged: its compressed doc does not unpack$/);
  await assert.rejects(decodeShare(`#doc=json.${Buffer.from([0xff, 0xfe]).toString('base64url')}`), /not valid UTF-8/);
  await assert.rejects(decodeShare('#doc=json.A'), /^Error: This link is broken: it was cut short$/);
  await assert.rejects(decodeShare('#doc=json.'), /^Error: This link is broken: it holds no doc$/);
  await assert.rejects(decodeShare('#doc=deflate.'), /^Error: This link is broken: it holds no doc$/);
  await assert.rejects(decodeShare(`#doc=json.${Buffer.from('a longer doc text!').toString('base64url')}A`), /^Error: This link is broken: it was cut short$/);
});

test('a doc from a link is pretty-printed only while the laid-out text stays under the cap', () => {
  for (const { doc } of playgroundExamples()) assert.equal(prettyBytes(doc), Buffer.byteLength(JSON.stringify(doc, null, 2)));
  const nest = (depth) => '['.repeat(depth) + ']'.repeat(depth);
  assert.equal(tidyJson(nest(1000), MAX_DOC_BYTES).length, 2_000_000, 'depth 1000 lays out to exactly the cap');
  assert.equal(tidyJson(nest(1001), MAX_DOC_BYTES), nest(1001));
  // The size check is cheap: 500 ms of CPU.
  assert.equal(underBudget(500, () => tidyJson(nest(50_000), MAX_DOC_BYTES)), nest(50_000), 'deep nesting kept as sent, not 5 GB of spaces or a stack overflow');
  assert.equal(tidyJson('{"blocks":[]}', MAX_DOC_BYTES), '{\n  "blocks": []\n}');
  assert.equal(tidyJson('{"blocks":', MAX_DOC_BYTES), '{"blocks":');
});

test('the layout cap counts UTF-8 bytes, not characters, for pasted Markdown and links alike', () => {
  for (const odd of ['', 'a', 'é', '漢', '😀', '\0', '\u2028', '\ud800', 'x\udc00y', 'ø漢😀é\ud83d']) {
    assert.equal(utf8Length(odd), Buffer.byteLength(odd), JSON.stringify(odd));
  }
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'ø漢😀 '.repeat(40) }] }] };
  assert.equal(prettyBytes(doc), Buffer.byteLength(JSON.stringify(doc, null, 2)));
  const md = 'ø漢😀 '.repeat(40) + '\n\n' + '- 漢字 😀\n'.repeat(20);
  const compact = JSON.stringify({ blocks: JSON.parse(docFromMarkdown(md).text).blocks });
  const laid = JSON.stringify(JSON.parse(compact), null, 2);
  assert.ok(laid.length < Buffer.byteLength(laid));
  const limit = laid.length + Math.floor((Buffer.byteLength(laid) - laid.length) / 2);
  assert.ok(Buffer.byteLength(compact) <= limit && laid.length <= limit && Buffer.byteLength(laid) > limit);
  assert.equal(docFromMarkdown(md, limit).text, compact, 'laid out only while its UTF-8 bytes fit');
  assert.equal(tidyJson(compact, limit), compact);
  assert.equal(tidyJson(compact, Buffer.byteLength(laid)), laid);
});

// The size guard finds every <, <=, > or >= with a size on one side, and every
// comparison, == and != too, with a cap-like name (cap, max, limit, quota, ...) or a
// number of 100,000 or more. A size is .length, .byteLength or .size, written with a
// dot or as ["length"], or a call to utf8Length or byteSize. A size compared with ==
// or != counts too, unless the other side is 0 or 1. It parses, so comments, strings
// and line breaks do not matter. A size rule belongs in overCap; any other match must
// be listed in SIZE_COMPARES on purpose.
const SIZE_WORDS = new Set(['cap', 'caps', 'max', 'limit', 'limits', 'stop', 'budget', 'bytes', 'byte', 'size', 'long', 'threshold', 'quota', 'ceiling', 'cutoff', 'allowance']);
const SIZE_PROPS = new Set(['length', 'byteLength', 'size']);
const SIZE_CALLS = new Set(['utf8Length', 'byteSize']);
const isCapName = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').split('_').some((word) => SIZE_WORDS.has(word.toLowerCase()));
// A member's property name: `.name`, or a string written as ["name"] or [`name`].
const propName = (node) => {
  if (!node.computed) return node.property.name;
  const p = node.property;
  if (p.type === 'Literal' && typeof p.value === 'string') return p.value;
  if (p.type === 'TemplateLiteral' && p.expressions.length === 0) return p.quasis[0].value.cooked;
  return null;
};
const calleeName = (node) => (node.callee.type === 'Identifier' ? node.callee.name : node.callee.type === 'MemberExpression' ? propName(node.callee) : null);

function sizeMarks(node, found = { size: false, cap: false, big: false }) {
  if (Array.isArray(node)) node.forEach((child) => sizeMarks(child, found));
  else if (node && typeof node === 'object') {
    if (node.type === 'Literal' && typeof node.value === 'number' && Math.abs(node.value) >= 100_000) found.big = true;
    if (node.type === 'Identifier' && isCapName(node.name)) found.cap = true;
    if (node.type === 'CallExpression' && SIZE_CALLS.has(calleeName(node))) found.size = true;
    if (node.type === 'MemberExpression') {
      const name = propName(node);
      if (SIZE_PROPS.has(name)) found.size = true;
      sizeMarks(node.object, found);
      // A property is a cap name too (opts.maxBytes), but a size property is only a size,
      // and Math.max is a function.
      if (node.computed) sizeMarks(node.property, found);
      else if (!SIZE_PROPS.has(name) && !(node.object.type === 'Identifier' && node.object.name === 'Math')) sizeMarks(node.property, found);
    } else for (const [key, value] of Object.entries(node)) if (key !== 'type') sizeMarks(value, found);
  }
  return found;
}

const zeroOrOne = (node) => node.type === 'Literal' && (node.value === 0 || node.value === 1);

function sizeCompares(source, loader = 'js') {
  const js = transformSync(source, { loader, format: 'esm' }).code;
  const hits = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.type === 'BinaryExpression' && /^(<|>|<=|>=|==|===|!=|!==)$/.test(node.operator)) {
      const marks = sizeMarks([node.left, node.right]);
      const relational = /[<>]/.test(node.operator);
      if (marks.cap || marks.big || (marks.size && (relational || !(zeroOrOne(node.left) || zeroOrOne(node.right))))) hits.push(js.slice(node.start, node.end));
    }
    for (const [key, value] of Object.entries(node)) if (key !== 'type') walk(value);
  };
  walk(parseJs(js, { ecmaVersion: 'latest', sourceType: 'module' }));
  return hits;
}

// Each compare the guard allows, by file and code, with how often it appears and why.
const SIZE_COMPARES = {
  'share.js: byteSize(x) > limit': [1, 'overCap itself, the one place a size meets a cap'],
  'share.js: i < text.length': [1, 'utf8Length walks the text'],
  'share.js: i + 1 < text.length': [1, 'utf8Length looks one unit ahead for a surrogate pair'],
  'share.js: i < bytes.length': [1, 'the base64 encoder walks the bytes in chunks'],
  'share.js: at >= bytes.length': [1, 'the inflate stream ends at the end of its input'],
  'share.js: link.length < best.length': [1, 'picks the shortest of the links to the same doc'],
  'parse.js: i < text.length': [2, "the JSON reader's cursor against the end of the text"],
  'parse.js: j < text.length': [2, 'the error locator walks the JSON text to a place; an index, not a size'],
  'main.jsx: url.length > LONG_LINK': [1, 'a note that a share link is long; a URL is ASCII and nothing is refused'],
  'changes.js: chars.length > max': [1, 'the Changes tab cuts a long value, path, type or id for display; nothing is refused'],
  'changes.js: chars.length <= MAX_VALUE': [1, 'the Changes tab keeps a short unchanged run whole; display only'],
  'near.js: Math.abs(a.length - b.length) > MAX_EDITS': [1, 'two ids too far apart in length are not a near miss; an edit count, not a size'],
  'near.js: i <= a.length': [1, 'the edit distance walks one id'],
  'near.js: j <= b.length': [1, 'the edit distance walks the other id'],
  'near.js: Math.min(...next) > MAX_EDITS': [1, 'the edit distance stops once every path is past the limit; an edit count'],
  'near.js: d <= MAX_EDITS': [1, 'an example counts as close within MAX_EDITS edits; an edit count'],
  'epub.js: packed.length < data.length': [1, 'the EPUB zip keeps an entry deflated only when that is smaller; nothing is refused'],
  'paste-table.js: r.length === rows[0].length': [1, 'tab-separated lines are a range only when each has as many cells as the first; a cell count'],
  'paste-table.js: c < pending.length': [1, 'the pasted grid fills the columns a merged cell above still covers; an index'],
  'paste-table.js: (grid.length + 1) * wide > MAX_PASTE_CELLS': [1, 'a pasted range keeps whole rows within MAX_PASTE_CELLS cells; a cell count, not a size'],
};

test('every playground size rule counts UTF-8 bytes through overCap, and any other size compare is listed with a reason', () => {
  const dir = new URL('./playground/', import.meta.url);
  const found = {};
  for (const name of fs.readdirSync(dir).filter((f) => /\.(js|jsx|mjs)$/.test(f))) {
    for (const code of sizeCompares(fs.readFileSync(new URL(name, dir), 'utf8'), name.endsWith('.jsx') ? 'jsx' : 'js')) found[`${name}: ${code}`] = (found[`${name}: ${code}`] ?? 0) + 1;
  }
  const listed = Object.fromEntries(Object.entries(SIZE_COMPARES).map(([key, [count]]) => [key, count]));
  assert.deepEqual(found, listed, 'a size is compared outside overCap: route it through overCap, or list it in SIZE_COMPARES with a reason');
  const dodges = [
    'text.length > cap', 'text.length > 2_000_000', 'text.length > 2e6', 'MAX_DOC_BYTES - text.length < 0', '!(text.length <= max)',
    'Math.max(text.length, MAX_DOC_BYTES) !== MAX_DOC_BYTES', 'text.length < MAX', 'text.length >\n MAX_DOC_BYTES', 'text.length>MAX_DOC_BYTES',
    'bytes.length > LIMIT', 'text.length > maxBytes', 'url.length > LONG_LINK', 'blob.size > MAX_DOC_BYTES', 'text.length > limitBytes',
    'text["length"] > n', 'text[`byteLength`] >= n', 'utf8Length(text) > QUOTA', 'byteSize(text) >= n', 'share.utf8Length(text) > n',
    'text.length === n', 'text.length == 2', 'n !== text.length', 'text.length > ceiling', 'n > CUTOFF', 'text.length > dailyAllowance',
    'opts.maxBytes < n', 'blob.size === n',
  ];
  for (const dodge of dodges) assert.equal(sizeCompares(`f(${dodge});`).length, 1, dodge);
  assert.deepEqual(sizeCompares("// a doc over limit > 2 MB is refused\nconst msg = 'over the limit > cap';\nx.length === 0;\nx.length !== 1;\n0 === x.size;\nx[key] > n;"), []);
  assert.equal(overCap('é'.repeat(3), 5), true);
  assert.equal(overCap('é'.repeat(3), 6), false);
  assert.equal(overCap(new Uint8Array(7), 6), true);
});

test('the bundle carries the HTML, Markdown and text views, and pasted Markdown becomes a valid doc', () => {
  const text = bundlePlayground().toString('utf8');
  for (const label of ['Render', 'HTML', 'Markdown', 'Text', 'Paste Markdown', 'Make a doc']) assert.ok(text.includes(`"${label}"`), `bundle has no "${label}"`);
  const [starter] = playgroundExamples();
  const out = outputsOf(starter.doc);
  assert.deepEqual([out.markdown, out.text], [toMarkdown(starter.doc), toPlainText(starter.doc)]);
  assert.ok(out.markdown.includes('**') && !out.text.includes('**'), 'Markdown has marks, text has none');
  const made = docFromMarkdown('## Plan\n\nShip **it** with [docs](https://example.com).\n\n- [x] parse\n- [ ] render\n\n| a | b |\n| - | - |\n| 1 | 2 |\n');
  const parsed = parseJson(made.text);
  assert.ok(parsed.ok);
  assert.deepEqual(validate(parsed.value), { ok: true });
  assert.deepEqual(parsed.value.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'table']);
  assert.equal(made.blocks, 4);
  assert.equal(made.text, JSON.stringify(parsed.value, null, 2));
  for (const odd of ['', '<script>alert(1)</script>', '>'.repeat(5000)]) assert.deepEqual(validate(parseJson(docFromMarkdown(odd).text).value), { ok: true }, odd.slice(0, 20));
});

test('pasted Markdown whose import keeps a fence as code says so: one notice, and the status names its code', () => {
  const markdown = 'Intro\n\n```portabledoc\n[{"type": "divider"\n```\n';
  const made = docFromMarkdown(markdown);
  assert.deepEqual(made.notices.map((n) => [n.code, n.line]), [['fence_not_json', 3]]);
  assert.equal(waysIn.WAYS_IN.markdown(markdown).status, 'Made a doc of 2 blocks from the Markdown. 1 notice, the first fence_not_json at line 3.');
  assert.equal(waysIn.WAYS_IN.markdown('# Hi').status, 'Made a doc of 1 block from the Markdown.');
});

test('a doc made from pasted Markdown takes the share-link path: laid out only under the cap, and refused past it', () => {
  const markdown = Array.from({ length: 300 }, (_, i) => `- item ${i}\n  - nested ${i}`).join('\n');
  const compact = JSON.stringify({ blocks: (() => { const { text } = docFromMarkdown(markdown); return JSON.parse(text).blocks; })() });
  const laidOut = JSON.stringify(JSON.parse(compact), null, 2);
  // A cap between the compact and laid-out sizes: the doc fits, but only as sent.
  const cap = Math.floor((compact.length + laidOut.length) / 2);
  const fits = docFromMarkdown(markdown, cap);
  assert.equal(fits.text, tidyJson(compact, cap));
  assert.equal(fits.text, compact);
  assert.equal(fits.blocks, 1);
  assert.equal(docFromMarkdown(markdown, laidOut.length).text, laidOut, 'laid out when that fits');
  const over = docFromMarkdown(markdown, compact.length - 1);
  assert.equal(over.text, undefined);
  assert.match(over.error, /^The Markdown makes a doc too big for the editor \(over /);
  assert.equal(docFromMarkdown('# Hi').text, tidyJson(JSON.stringify(JSON.parse(docFromMarkdown('# Hi').text)), MAX_DOC_BYTES), 'the default cap is the share links\' MAX_DOC_BYTES');
});

test('the "last good render" note sits outside the tablist, which holds only tabs, and every panel takes focus', async () => {
  const { outputFiles } = buildSync({
    absWorkingDir: root,
    stdin: {
      contents: "import { createElement } from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { Outputs } from './scripts/playground/panes.jsx'; export const render = (view) => renderToStaticMarkup(createElement(Outputs, { view, onRenderClick() {} }));",
      resolveDir: root,
      loader: 'jsx',
    },
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false,
    logLevel: 'silent',
  });
  // The panes, React and its server renderer in one file, so they share one React.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-playground-'));
  let render;
  try {
    const file = path.join(dir, 'panes.cjs');
    fs.writeFileSync(file, outputFiles[0].contents);
    ({ render } = createRequire(import.meta.url)(file));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const html = render({ html: '<p>x</p>', markdown: 'x', text: 'x', stale: true });
  const tablist = /<div[^>]*role="tablist"[^>]*>(.*?)<\/div>/.exec(html)?.[1];
  assert.ok(tablist, 'a tablist');
  assert.deepEqual(tablist.replace(/<button[^>]*role="tab"[^>]*>[^<]*<\/button>/g, ''), '', 'nothing in the tablist but tabs');
  assert.ok(html.includes('last good render'), 'the note is still shown');
  const panels = html.match(/<div[^>]*role="tabpanel"[^>]*>/g) ?? [];
  // A writer file with a label (text-formats.js) adds a tab past the ten text tabs the playground had.
  assert.equal(panels.length, 17 + TEXT_FORMATS.length - 10, 'Render, HTML, Email, Markdown, Text, LaTeX, Confluence, Man page, Wikitext, reStructuredText, Org, AsciiDoc, Changes, Blocks, Lint, Check and Readability panels, and a tab added since');
  const labels = { latex: 'LaTeX', confluence: 'Confluence', man: 'Man page', wikitext: 'Wikitext', rst: 'reStructuredText', org: 'Org', asciidoc: 'AsciiDoc' };
  for (const row of TEXT_FORMATS.filter((r) => !['markdown', 'text', 'email'].includes(r.name))) labels[row.name] = row.label;
  for (const [id, label] of Object.entries(labels)) assert.match(html, new RegExp(`<button[^>]*id="pg-tab-${id}"[^>]*>${label}</button>`), `the ${id} tab`);
  for (const panel of panels) assert.match(panel, /tabindex="0"/, `every output panel takes keyboard focus: ${panel}`);
  assert.ok(!render({ html: '', markdown: '', text: '', stale: false }).includes('last good render'));
});

// ── The doors ───────────────────────────────────────────────────────────
// Every way a doc can come into the editor, the full list:
//   typing or pasting in the JSON editor, Tab in it, and Format JSON (way: typed);
//   Make a doc in the Paste Markdown box (markdown); the example picker (example);
//   a share link in the address, on load and on hashchange (link).
// There is no file open or drop, no restore from saved state and no query parameter.
// Each door is driven on the real page, the playground bundle mounted in jsdom, built with a
// 4 kB cap so the docs stay small: a byte over leaves the editor holding exactly what it held
// and shows the refusal; a doc right at the cap goes in, and the refusal is gone. One test
// runs the shipped bundle at its real cap, through the paste door.

const SMALL = 4000;
const compact = (doc) => JSON.stringify(doc);
const laidOut = (doc) => JSON.stringify(doc, null, 2);
/**
 * Text of exactly `bytes` UTF-8 bytes, mostly in letters of more than one byte: one 4-byte
 * emoji, then 'é' (2 bytes), with an ASCII letter to make the count. Its length in UTF-16
 * units is about half its bytes, so a cap that counts `.length` lets these docs through.
 */
function letters(bytes) {
  const text = `😀${'é'.repeat(Math.floor((bytes - 4) / 2))}${'a'.repeat((bytes - 4) % 2)}`;
  assert.equal(utf8Length(text), bytes);
  return text;
}
/** A one-paragraph doc whose JSON, written by `write`, is exactly `bytes` bytes, and far fewer UTF-16 units. */
function docOf(bytes, write) {
  const doc = (text) => ({ blocks: [{ type: 'paragraph', text }] });
  const made = doc(letters(bytes - utf8Length(write(doc('')))));
  assert.equal(utf8Length(write(made)), bytes);
  assert.ok(write(made).length < bytes * 0.6, 'the doc is mostly letters of more than one byte');
  return made;
}
const linkTo = (text) => `#doc=json.${Buffer.from(text).toString('base64url')}`;
// Markdown of n bytes of letters makes one paragraph; this many bytes of doc JSON come with it.
const MD_OVERHEAD = utf8Length(compact(JSON.parse(docFromMarkdown('a').text))) - 1;
// Pasted HTML of one <p> of n bytes of letters makes one paragraph; this many bytes of doc JSON come with it.
const HTML_OVERHEAD = utf8Length(compact(JSON.parse(docFromHtml('<p>a</p>').text))) - 1;
const pastedPage = (bytes) => `<p>${letters(bytes - HTML_OVERHEAD)}</p>`;
/** A paste event on `el` whose clipboard holds `html` as text/html, as a browser sends one. */
function pasteHtmlInto(page, el, html) {
  const event = new page.window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { getData: (type) => (type === 'text/html' ? html : '') } });
  el.dispatchEvent(event);
}
const TINY = { id: 'tiny', group: 'Block types', label: 'A tiny doc', doc: { blocks: [{ type: 'divider' }] } };
const OVER_EXAMPLE = { id: 'over', group: 'Block types', label: 'An example a byte over', doc: docOf(SMALL + 1, laidOut) };
const AT_EXAMPLE = { id: 'at', group: 'Block types', label: 'An example right at the cap', doc: docOf(SMALL, laidOut) };

const bundles = new Map();
const pages = [];
after(() => pages.forEach((window) => window.close()));
/** The playground page built with `cap`, mounted in jsdom on `hash`, once the editor shows. */
async function mountPage({ cap = SMALL, hash = '', storage, examples = [TINY, OVER_EXAMPLE, AT_EXAMPLE] } = {}) {
  if (!bundles.has(cap)) bundles.set(cap, bundlePlayground({ cap }).toString('utf8'));
  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: `https://playground.example/${hash}`, runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  pages.push(window);
  document.getElementById('pd-examples').textContent = JSON.stringify(examples);
  const dark = Object.assign(new window.EventTarget(), { matches: false });
  window.matchMedia = (query) => query === '(prefers-color-scheme: dark)' ? dark : { matches: false, addEventListener() {} };
  document.execCommand = () => false; // as a browser that has no insertText command
  Object.assign(window, { TextDecoder, TextEncoder }); // browsers have them; jsdom does not
  if (storage) Object.defineProperty(window, 'localStorage', { value: storage });
  window.eval(bundles.get(cap));
  const area = () => document.querySelector('textarea[aria-label="PortableDoc JSON"]');
  const page = {
    window,
    text: () => area().value,
    status: () => document.querySelector('.pg-status').textContent,
    click: (label) => [...document.querySelectorAll('button')].find((b) => b.textContent === label).click(),
    type(el, value) {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(el, value);
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    },
    area,
    /** Wait for `check` to hold: a hang bound, counted in polls. */
    async until(check, what) {
      for (let i = 0; i < 2_000; i++) {
        if (check()) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      assert.fail(`the page never showed ${what()}`);
    },
  };
  await page.until(() => area(), () => 'the editor');
  return page;
}

const MB = (cap) => cap / 1_000_000;
const refusal = (message) => `${message}. The editor still holds your doc.`;
const tooBig = (cap) => refusal(`The doc is too big for the editor (over ${MB(cap)} MB)`);
const typeIn = (page, text) => page.type(page.area(), text);

// E01 in the mounted Playground. Drive real textarea input and let the save
// effect settle. Only storage crosses into a fresh page. This checks local
// drafts in jsdom, not native keystrokes, server sync or closing mid-debounce.
test('E01 typing a paragraph saves the latest edit across a fresh opening', { timeout: 30_000 }, async () => {
  const page = await mountPage({ examples: [TINY] });
  const storage = page.window.localStorage;
  const key = 'portable-doc:playground-draft';
  const first = '{"blocks":[{"type":"paragraph","text":"Meet at noon"}]}';
  const last = '{"blocks":[{"type":"paragraph","text":"Meet at noon by the café."}]}';
  assert.deepEqual(JSON.parse(page.text()), TINY.doc);
  assert.equal(storage.getItem(key), null);

  typeIn(page, first);
  await page.until(() => storage.getItem(key) === first, () => 'the first saved paragraph');
  typeIn(page, last);
  await page.until(() => storage.getItem(key) === last, () => 'the updated saved paragraph');

  const reopened = await mountPage({ examples: [TINY], storage });
  assert.equal(reopened.text(), last);
  assert.equal(storage.getItem(key), last, 'opening a draft must not consume it');
});

// The Theme selector promises a choice kept in this browser. Start a fresh
// page with a saved override opposite the light system. No painted-colour claim.
test('E10 reopening the Playground honours a saved Dark choice', { timeout: 20_000 }, async () => {
  // No live first page can overwrite this previous visit's saved choice.
  const { window } = new JSDOM('', { url: 'https://playground.example/' });
  pages.push(window);
  const storage = window.localStorage;
  const key = 'portable-doc:playground-theme';
  storage.setItem(key, 'dark');
  const reopened = await mountPage({ examples: [TINY], storage });
  const { document } = reopened.window;
  const label = [...document.querySelectorAll('label')].find((el) => el.querySelector('span')?.textContent === 'Theme');
  assert.equal(label.querySelector('select').value, 'dark', 'restored toolbar choice');
  assert.equal(document.documentElement.dataset.pgTheme, 'dark');
  assert.equal(document.documentElement.dataset.theme, 'dark');
  assert.equal(storage.getItem(key), 'dark');
});

/** Each door: how to send it a doc of `bytes`, what the page says over and at the cap, and the text that goes in. */
const DOORS = [
  {
    door: 'typing or pasting in the JSON editor', way: 'typed',
    send: (page, bytes) => typeIn(page, compact(docOf(bytes, compact))),
    over: tooBig(SMALL), at: '', text: (bytes) => compact(docOf(bytes, compact)),
  },
  {
    door: 'Tab in the JSON editor', way: 'typed',
    async prepare(page, bytes) {
      typeIn(page, compact(docOf(bytes - 2, compact)));
      await page.until(() => page.text() === compact(docOf(bytes - 2, compact)), () => 'the text before Tab');
    },
    send(page) {
      const area = page.area();
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
      area.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    },
    over: tooBig(SMALL), at: '', text: (bytes) => `${compact(docOf(bytes - 2, compact))}  `,
  },
  {
    door: 'Format JSON', way: 'typed',
    async prepare(page, bytes) {
      typeIn(page, compact(docOf(bytes, laidOut)));
      await page.until(() => page.text() === compact(docOf(bytes, laidOut)), () => 'the text before Format');
    },
    send: (page) => page.click('Format JSON'),
    over: tooBig(SMALL), at: 'Formatted.', text: (bytes) => laidOut(docOf(bytes, laidOut)),
  },
  {
    door: 'Make a doc in the Paste Markdown box', way: 'markdown',
    async send(page, bytes) {
      const box = () => page.window.document.querySelector('.pg-markdown');
      if (!box()) page.click('Paste Markdown');
      await page.until(box, () => 'the Markdown box');
      page.type(box(), letters(bytes - MD_OVERHEAD));
      await page.until(() => !page.window.document.querySelector('.pg-paste button').disabled, () => 'Make a doc enabled');
      page.click('Make a doc');
    },
    over: refusal(`The Markdown makes a doc too big for the editor (over ${MB(SMALL)} MB)`), at: 'Made a doc of 1 block from the Markdown.',
    text: (bytes) => docFromMarkdown(letters(bytes - MD_OVERHEAD), SMALL).text,
  },
  {
    door: 'HTML pasted in the Paste Markdown box', way: 'html',
    async send(page, bytes) {
      const box = () => page.window.document.querySelector('.pg-markdown');
      if (!box()) page.click('Paste Markdown');
      await page.until(box, () => 'the Markdown box');
      pasteHtmlInto(page, box(), pastedPage(bytes));
    },
    over: refusal(`The pasted page makes a doc too big for the editor (over ${MB(SMALL)} MB)`), at: 'Made a doc of 1 block from the pasted page.',
    text: (bytes) => docFromHtml(pastedPage(bytes), SMALL).text,
  },
  {
    door: 'the example picker', way: 'example',
    send(page, bytes) {
      const select = page.window.document.querySelector('select');
      select.value = bytes > SMALL ? OVER_EXAMPLE.id : AT_EXAMPLE.id;
      select.dispatchEvent(new page.window.Event('change', { bubbles: true }));
    },
    over: refusal(`${OVER_EXAMPLE.label} is too big for the editor (over ${MB(SMALL)} MB)`), at: `Loaded ${AT_EXAMPLE.label}.`, text: () => laidOut(AT_EXAMPLE.doc),
  },
  {
    door: 'a share link, on hashchange', way: 'link',
    send: (page, bytes) => void (page.window.location.hash = linkTo(compact(docOf(bytes, compact)))),
    over: refusal(`This link holds a doc too big to open (over ${MB(SMALL)} MB)`), at: 'Opened the doc from the link.', text: (bytes) => compact(docOf(bytes, compact)),
  },
  {
    door: 'Open file', way: 'file',
    send(page, bytes) {
      const input = page.window.document.querySelector('input[type="file"]');
      Object.defineProperty(input, 'files', { configurable: true, value: [new File([compact(docOf(bytes, compact))], 'doc.json')] });
      input.dispatchEvent(new page.window.Event('change', { bubbles: true }));
    },
    over: refusal(`doc.json is too big for the editor (over ${MB(SMALL)} MB)`), at: 'Opened doc.json as JSON.', text: (bytes) => compact(docOf(bytes, compact)),
  },
];

/** Send `door` a doc a byte over the cap, then one right at it, checking what the page shows. */
async function holds(page, door, cap = SMALL) {
  await door.prepare?.(page, cap + 1);
  const before = page.text();
  await door.send(page, cap + 1);
  await page.until(() => page.status() === door.over, () => `${door.door}: "${door.over}", not "${page.status().slice(0, 120)}"`);
  assert.ok(page.text() === before, `${door.door}: a byte over leaves the editor's doc as it was (${page.text().length} bytes, was ${before.length})`);
  await door.prepare?.(page, cap);
  await door.send(page, cap);
  await page.until(() => page.status() === door.at && page.text() === door.text(cap), () => `${door.door}: a doc at the cap going in (${page.text().length} bytes, "${page.status().slice(0, 120)}")`);
}

test('every door holds the cap on the real page: a byte over leaves the editor as it was and says so; a doc at the cap goes in and the refusal is gone', async () => {
  assert.deepEqual([...new Set(DOORS.map((d) => d.way))].sort(), Object.keys(waysIn.WAYS_IN).sort(), 'a door for every way in ways-in.js, and no door without one');
  const page = await mountPage();
  for (const door of DOORS) await holds(page, door);
});

test('the README links to the docs and opens its editable callout in the playground', async () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const doc = JSDOM.fragment(new MarkdownIt({ html: true }).render(readme));
  assert.ok(doc.querySelector(`a[href="${DOCS_SITE}"]`), 'missing docs link');
  const link = doc.querySelector(`a[href="${DOCS_SITE}playground.html#example=onboarding"]`);
  assert.ok(link, 'missing playground link to Onboarding');

  const page = await mountPage({ cap: MAX_DOC_BYTES, hash: link.hash, examples: playgroundExamples() });
  const { after } = JSON.parse(fs.readFileSync(path.join(root, 'goldens/ops/insert-after.json'), 'utf8'));
  assert.deepEqual(JSON.parse(page.text()), after);
  assert.deepEqual(validate(after), { ok: true });
  const callout = () => page.window.document.querySelector('#pg-panel-render .bp-callout span')?.textContent;
  assert.match(callout(), /five minutes/);
  typeIn(page, page.text().replace('five minutes', 'ten minutes'));
  await page.until(() => callout()?.includes('ten minutes'), () => 'the edited callout in the preview');
  page.click('Markdown');
  const markdown = () => page.window.document.querySelector('#pg-panel-markdown:not([hidden]) pre')?.textContent;
  await page.until(() => markdown()?.includes('ten minutes'), () => 'the edit in Markdown');
});

test('the README five-line example opens the same JSON and renders edits in the playground', async () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const doc = JSDOM.fragment(new MarkdownIt({ html: true }).render(readme));
  const link = doc.querySelector(`a[href="${DOCS_SITE}playground.html#example=ten-lines"]`);
  assert.ok(link, 'missing playground link to the five-line example');

  const page = await mountPage({ cap: MAX_DOC_BYTES, hash: link.hash, examples: playgroundExamples() });
  const example = JSON.parse(fs.readFileSync(path.join(root, 'examples/ten-lines/doc.json'), 'utf8'));
  assert.deepEqual(JSON.parse(page.text()), example);
  assert.deepEqual(validate(example), { ok: true });
  const preview = page.window.document.querySelector('#pg-panel-render');
  assert.equal(preview.querySelector('h1').textContent, example.blocks[0].text);
  assert.equal(preview.querySelector('p').textContent, example.blocks[1].content[0].value);
  example.blocks[0].text = 'Hello, reader!';
  typeIn(page, JSON.stringify(example));
  await page.until(() => preview.querySelector('h1')?.textContent === 'Hello, reader!', () => 'the edited heading');
});

// E09, semantic parity after a live Markdown edit. Both views use the React
// renderer. Check the editor-only scroll markers before dropping block attributes,
// then pin tags and text. This does not measure pixels or other hosts.
test('E09 live Markdown preview and standalone reader show the same edited blocks', { timeout: 20_000 }, async () => {
  const page = await mountPage({ examples: [TINY] });
  const { document } = page.window;
  const preview = document.querySelector('#pg-panel-render .bp-paper-article');
  assert.ok(preview.querySelector('.bp-section-divider'), 'the starter divider rendered');
  page.click('Edit as Markdown');
  const editor = () => document.querySelector('textarea[aria-label="The doc as Markdown"]');
  await page.until(editor, () => 'the Markdown editor');
  const markdown = '## Ferry times\n\nLeave **early** for *Bergen*.';
  page.type(editor(), markdown);
  await page.until(() => preview.textContent.includes('Bergen'), () => 'the live edit before leaving Markdown mode');
  assert.equal(editor().value, markdown);

  const expected = '<h2>Ferry times</h2><p>Leave <span style="font-weight:bold">early</span> for <span style="font-style:italic">Bergen</span>.</p>';
  const shape = (root) => Array.from(root.childNodes, (el) => {
    assert.equal(el.nodeType, 1, 'each top-level node is a block');
    assert.equal(el.matches('[hidden], [aria-hidden="true"]'), false, 'edited block hidden from readers');
    const tag = el.localName;
    return `<${tag}>${el.innerHTML}</${tag}>`;
  }).join('');
  assert.deepEqual(Array.from(preview.children, (el) => el.getAttribute('data-pg-block')), ['0', '1']);
  assert.equal(shape(preview), expected, 'live editor');
  page.click('Edit as JSON');
  await page.until(page.area, () => 'the edited JSON');
  const { blocks } = JSON.parse(page.text());
  assert.deepEqual(blocks.map((block) => block.type), ['heading', 'paragraph']);
  const reader = JSDOM.fragment(renderPortableDocument(blocks));
  const checkReader = (root) => {
    assert.equal(root.querySelector('[data-pg-block]'), null, 'reader contains preview markers');
    assert.equal(shape(root), expected, 'standalone reader');
  };
  checkReader(reader);
  // Both impostors have the right normalized HTML. A reference check alone
  // would miss the second one.
  assert.throws(() => checkReader(preview), /reader contains preview markers/);
  assert.throws(() => checkReader(JSDOM.fragment(preview.innerHTML)), /reader contains preview markers/);
});

test('a share link on load holds the cap too: a byte over opens the first example and says why; a doc at the cap opens', async () => {
  const over = await mountPage({ hash: linkTo(compact(docOf(SMALL + 1, compact))) });
  assert.equal(over.status(), `This link holds a doc too big to open (over ${MB(SMALL)} MB). Showing ${TINY.label} instead.`);
  assert.ok(over.text() === laidOut(TINY.doc), `a byte over opens the first example (${over.text().length} bytes)`);
  const at = await mountPage({ hash: linkTo(compact(docOf(SMALL, compact))) });
  assert.equal(at.status(), 'Opened the doc from the link.');
  assert.ok(at.text() === compact(docOf(SMALL, compact)), `a doc at the cap opens (${at.text().length} bytes)`);
});

test(`the shipped page carries the real cap, ${MAX_DOC_BYTES} bytes: pasted JSON a byte over is refused, and a doc at the cap goes in`, async () => {
  const page = await mountPage({ cap: MAX_DOC_BYTES, examples: [TINY] });
  await holds(page, { ...DOORS[0], over: tooBig(MAX_DOC_BYTES) }, MAX_DOC_BYTES);
  page.window.close(); // before the doc settles: rendering 2 MB is not what this checks
});

test('Copy on the HTML tab on broken JSON copies the last good render and says so', async () => {
  const page = await mountPage({ examples: [TINY] });
  const copied = [];
  Object.defineProperty(page.window.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => void copied.push(text) } });
  const stale = () => page.window.document.querySelector('.pg-stale');
  page.click('HTML');
  await page.until(() => page.window.document.querySelector('#pg-tab-html')?.getAttribute('aria-selected') === 'true', () => 'the HTML tab open');
  page.click('Copy');
  await page.until(() => copied.length === 1, () => 'a first copy');
  const good = copied[0];
  assert.ok(good.length > 0, 'the example rendered some HTML');
  await page.until(() => page.status() === `Copied ${good.length} characters of HTML.`, () => `a fresh copy, not "${page.status()}"`);
  typeIn(page, '{"blocks": [');
  await page.until(stale, () => 'the "last good render" note');
  page.click('Copy');
  await page.until(() => copied.length === 2, () => 'a second copy');
  assert.equal(copied[1], good, 'the HTML of the last good render is what was copied');
  await page.until(() => page.status() === `Copied ${good.length} characters of HTML of the last good render.`, () => `the stale wording, not "${page.status()}"`);
});

test('Copy as rich text puts HTML and plain text on the clipboard, and the text alone where the browser has no ClipboardItem', async () => {
  const page = await mountPage({ examples: [TINY] });
  const items = [];
  const texts = [];
  page.window.ClipboardItem = class {
    constructor(parts) {
      this.types = Object.keys(parts);
    }
  };
  Object.defineProperty(page.window.navigator, 'clipboard', { configurable: true, value: { write: async (list) => void list.forEach((item) => items.push(item)), writeText: async (text) => void texts.push(text) } });
  page.click('Copy as rich text');
  await page.until(() => items.length === 1, () => 'one rich write');
  assert.deepEqual(items[0].types.sort(), ['text/html', 'text/plain']);
  await page.until(() => page.status() === 'Copied the doc as rich text: it pastes formatted into a doc or an email.', () => `the rich wording, not "${page.status()}"`);
  delete page.window.ClipboardItem;
  page.click('Copy as rich text');
  await page.until(() => texts.length === 1, () => 'a plain-text copy');
  assert.equal(items.length, 1, 'no second rich write');
  await page.until(() => page.status() === 'The browser blocked rich copying, so the doc went on the clipboard as plain text.', () => `the fallback note, not "${page.status()}"`);
});

test('Copy on the HTML tab of a page that never rendered says there is nothing to copy and copies nothing', async () => {
  const broken = '{"blocks": [';
  const page = await mountPage({ hash: linkTo(broken), examples: [TINY] });
  assert.equal(page.text(), broken, 'the link opens its broken JSON as typed');
  assert.equal(page.status(), 'Opened the doc from the link.');
  const copied = [];
  Object.defineProperty(page.window.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => void copied.push(text) } });
  page.click('HTML');
  await page.until(() => page.window.document.querySelector('#pg-tab-html')?.getAttribute('aria-selected') === 'true', () => 'the HTML tab open');
  page.click('Copy');
  const said = 'Nothing to copy: the HTML tab is empty.';
  await page.until(() => page.status() === said, () => `"${said}", not "${page.status()}"`);
  assert.deepEqual(copied, [], 'the clipboard was not written');
});

test('Share link on broken JSON names the line and column and says the link opens it as typed', async () => {
  const page = await mountPage({ examples: [TINY] });
  const copied = [];
  Object.defineProperty(page.window.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => void copied.push(text) } });
  const broken = '{\n  "blocks": [\n    { "type": "x", }\n  ]\n}';
  typeIn(page, broken);
  await page.until(() => page.window.document.querySelector('.pg-stale'), () => 'the "last good render" note');
  page.click('Share link');
  await page.until(() => copied.length === 1, () => 'the link copied');
  const url = copied[0];
  assert.equal(await decodeShare(new URL(url).hash), broken, 'the link holds the text as typed');
  const said = `Link copied: ${url.length} characters. The JSON does not parse (line 3, column 20: unexpected "}": JSON allows no comma after the last item); the link opens it as typed.`;
  await page.until(() => page.status() === said, () => `"${said}", not "${page.status()}"`);
  assert.equal(page.window.document.querySelector('[role="status"]').textContent, said, 'the role=status region says it');
});

test('past MAX_ERRORS the Check banner counts every error and the list ends with how many were not listed', async () => {
  const many = { id: 'many', group: 'Block types', label: 'Many errors', doc: { blocks: Array(1003).fill(5) } };
  const page = await mountPage({ cap: MAX_DOC_BYTES, examples: [many] });
  const { document } = page.window;
  const banner = () => document.querySelector('.pg-banner[data-state="invalid"] strong')?.textContent;
  await page.until(() => banner() === '1003 errors.', () => `"1003 errors.", not "${banner()}"`);
  const items = document.querySelectorAll('.pg-errors > li');
  assert.equal(items.length, 1001, '1000 listed errors and the not-listed line');
  assert.equal(items[items.length - 1].textContent, '3 more errors, not listed');
});

test("opening another doc's link by hash drops the share box, which showed the old doc's link", async () => {
  const page = await mountPage({ examples: [TINY] });
  Object.defineProperty(page.window.navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } });
  const box = () => page.window.document.querySelector('.pg-link');
  page.click('Share link');
  await page.until(box, () => 'the share box');
  const other = { blocks: [{ type: 'paragraph', text: 'another doc' }] };
  page.window.location.hash = linkTo(compact(other));
  await page.until(() => page.text() === laidOut(other) && page.status() === 'Opened the doc from the link.', () => `the other doc opened, not "${page.status()}"`);
  await page.until(() => !box(), () => `no share box, not one holding ${box()?.value}`);
});

test('every built-in example is under the cap', () => {
  for (const example of playgroundExamples()) assert.equal(waysIn.enter('example', example, '').entered, true, example.label);
});

test("the editor's doc is created in ways-in.js and only its door is handed out: no setter is exported or returned", () => {
  assert.deepEqual(Object.keys(waysIn).sort(), ['WAYS_IN', 'enter', 'opening', 'useEditorDoc']);
  let doc;
  renderToString(createElement(() => ((doc = waysIn.useEditorDoc({ text: '{}' })), null)));
  assert.deepEqual(Object.keys(doc).sort(), ['base', 'say', 'settled', 'status', 'take', 'text', 'undo']);
});

test('Tab on whole selected lines indents only them, not the line the selection ends at the start of; Shift+Tab undoes it', () => {
  const { window } = new JSDOM('<!doctype html><textarea></textarea>');
  window.document.execCommand = () => false; // jsdom has none; editing.js falls back to setRangeText
  const saved = { Event: globalThis.Event };
  Object.assign(globalThis, { document: window.document, Event: window.Event });
  try {
    const area = window.document.querySelector('textarea');
    area.value = 'a\nb\nc';
    area.setSelectionRange(0, 4);
    shiftLines(area, false);
    assert.equal(area.value, '  a\n  b\nc');
    assert.deepEqual([area.selectionStart, area.selectionEnd], [0, 8], 'the two lines and their newline stay selected');
    shiftLines(area, true);
    assert.equal(area.value, 'a\nb\nc');
    assert.deepEqual([area.selectionStart, area.selectionEnd], [0, 4]);
  } finally {
    delete globalThis.document;
    Object.assign(globalThis, saved);
    window.close();
  }
});

test('Shift+Tab with no selection outdents the whole caret line, the caret staying on its text', () => {
  const { window } = new JSDOM('<!doctype html><textarea></textarea>');
  window.document.execCommand = () => false;
  const saved = { Event: globalThis.Event };
  Object.assign(globalThis, { document: window.document, Event: window.Event });
  try {
    const area = window.document.querySelector('textarea');
    for (const [at, caret] of [[0, 0], [1, 0], [2, 0], [3, 1]]) {
      area.value = 'x\n  a\ny';
      area.setSelectionRange(2 + at, 2 + at);
      shiftLines(area, true);
      assert.equal(area.value, 'x\na\ny', `caret at ${at}`);
      assert.deepEqual([area.selectionStart, area.selectionEnd], [2 + caret, 2 + caret], `caret at ${at}`);
    }
  } finally {
    delete globalThis.document;
    Object.assign(globalThis, saved);
    window.close();
  }
});

// E10, the mounted Playground's dark mode. Change the OS signal independently
// of the toolbar. The explicit override and the effective preview theme must
// diverge in System mode. jsdom does not prove phone layout or painted colours.
function themeMenu(document) {
  const label = [...document.querySelectorAll('label')].find((el) => el.querySelector('span')?.textContent === 'Theme');
  return label.querySelector('select');
}

async function checkTheme(page) {
  const { window } = page;
  const { document, localStorage } = window;
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const menu = themeMenu(document);
  assert.deepEqual([...menu.options].map((o) => o.value), ['system', 'light', 'dark']);
  const key = 'portable-doc:playground-theme';
  const check = (choice, effective) => {
    const override = choice === 'system' ? null : choice;
    assert.equal(menu.value, choice);
    assert.equal(localStorage.getItem(key), override, 'stored choice');
    assert.equal(root.getAttribute('data-pg-theme'), override, 'Playground override');
    assert.equal(root.getAttribute('data-theme'), effective, 'effective preview theme for ' + choice);
  };
  const pick = async (choice) => {
    assert.ok(menu.matches(':enabled') && !menu.closest('[inert], [hidden], [aria-disabled="true"]'), 'theme selector enabled');
    menu.focus();
    assert.ok(document.activeElement === menu, 'theme selector takes focus');
    assert.ok([...menu.options].some((o) => o.value === choice && !o.disabled), 'theme option enabled');
    menu.value = choice;
    menu.dispatchEvent(new window.Event('change', { bubbles: true }));
    await page.until(() => localStorage.getItem(key) === (choice === 'system' ? null : choice), () => 'stored choice ' + choice);
  };
  const changeSystem = (matches) => {
    system.matches = matches;
    system.dispatchEvent(new window.Event('change'));
  };

  check('system', 'light');
  await pick('dark');
  check('dark', 'dark');
  changeSystem(true);
  changeSystem(false);
  check('dark', 'dark');
  await pick('system');
  check('system', 'light');
  changeSystem(true);
  check('system', 'dark');
  changeSystem(false);
  check('system', 'light');
  changeSystem(true);
  check('system', 'dark');
  await pick('light');
  check('light', 'light');
  changeSystem(false);
  check('light', 'light');
  changeSystem(true);
  check('light', 'light');
  await pick('system');
  check('system', 'dark');
  changeSystem(false);
  check('system', 'light');
}

test('E10 Playground follows live system changes unless the user overrides the theme', { timeout: 20_000 }, async () => {
  await checkTheme(await mountPage({ examples: [TINY] }));
});

// Run the same walk on fresh pages with one fault each. Require the intended
// assertion, so a broken mount or a timeout cannot count as a caught fault.
test('E10 rejects a one-shot OS listener, a lost Light override and a disabled selector', { timeout: 20_000 }, async () => {
  const once = await mountPage({ examples: [TINY] });
  const signal = once.window.matchMedia('(prefers-color-scheme: dark)');
  const add = signal.addEventListener.bind(signal);
  signal.addEventListener = (type, fn) => add(type, fn, { once: true });
  await assert.rejects(checkTheme(once), { code: 'ERR_ASSERTION', message: /effective preview theme for system/ });

  const light = await mountPage({ examples: [TINY] });
  const os = light.window.matchMedia('(prefers-color-scheme: dark)');
  const dispatch = os.dispatchEvent.bind(os);
  os.dispatchEvent = (event) => {
    const result = dispatch(event);
    const root = light.window.document.documentElement;
    if (root.dataset.pgTheme === 'light') root.dataset.theme = os.matches ? 'dark' : 'light';
    return result;
  };
  await assert.rejects(checkTheme(light), { code: 'ERR_ASSERTION', message: /effective preview theme for light/ });

  const disabled = await mountPage({ examples: [TINY] });
  themeMenu(disabled.window.document).disabled = true;
  await assert.rejects(checkTheme(disabled), { code: 'ERR_ASSERTION', message: /theme selector enabled/ });
});
