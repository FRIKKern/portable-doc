// Every writer that can carry an anchor gives a heading the anchor a #link names: the one
// packages/cli/anchors.js computes over the doc's outline (its own id, else a slug of its words,
// else `section`; -2, -3 for a repeat), as check and links resolve a #link. Each writer in the
// registry (scripts/lib/writers.mjs) is read back by a small reader of its format, for each
// heading's anchor (an HTML id, Markdown {#id} or the slug GitHub gives a line without one, a
// LaTeX \label, AsciiDoc [[id]] or [#id], Org CUSTOM_ID, rst .. _id:, a DocBook xml:id, a DITA
// id, a Typst <label>, Textile (#id), wikitext's own anchor) and for each #link's target, and
// both must be what anchors.js gives. The docs: the goldens, the shared cases (fixtures/) and the
// hard doc below. A writer whose format has no anchor is on NO_ANCHORS, with why.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { renderPage, renderPortableDocument } from '@portable-doc/react';
import { embedBlocks } from '@portable-doc/react/embed';
import { fieldBlocks } from '@portable-doc/react/field-blocks';
import { validate } from '@portable-doc/validate';
import { anchors } from '../cli/anchors.js';
import { outline } from '../cli/doc-anchors.js';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { toMarkdown } from './index.js';
import { asList, isMap } from './util.js';

// Writers whose output has no anchor a link could name, each with why.
const NO_ANCHORS = {
  'plain text': 'plain text has no markup: a heading is a line of its words and a #link its words',
  'man page': 'man(7) has no anchors: a page is read top to bottom, and .SH names a section only by its words',
  SSML: 'speech has no place to jump to: a heading is said, a link is its words',
  'Slack messages': 'a chat message has no anchors; a heading is a bold line',
  'Discord messages': 'a chat message has no anchors; a heading is a bold line',
  BBCode: "phpBB's BBCode has no anchor tag; a heading is a bold line",
  OPML: 'an outline is outlines with text: OPML gives an outline no id a link could name',
  'search chunks': "a section's anchor is a field of its JSON line, the one anchors.js gives (chunks.js), not a place in a format",
};

// Writers whose anchors come with an option, run with it here.
const WITH_IDS = {
  'readable Markdown': (blocks) => toMarkdown(blocks, { headingIds: true }),
  HTML: (blocks) => renderPortableDocument(blocks, { headingIds: true }),
  'HTML page': (blocks) => renderPage(blocks, { headingIds: true }),
  'HTML with field and embed blocks': (blocks) => renderPortableDocument(blocks, { blocks: { ...fieldBlocks, ...embedBlocks() }, headingIds: true }),
};

// What a writer does not carry, each with why: [writer, kind or kinds, why, which headings (all when absent)].
// The kinds: 'id', a heading's own id not its anchor; 'derived', a slug or a -2 anchors.js gives one
// with no id not its anchor; 'link to id' and 'link to derived', a #link to either not pointing there.
// This list only shrinks: each row must excuse a loss in this run.
const OWN_ID = "it writes a heading's own id; one with none gets no anchor of the doc's, so a #link to its slug finds nothing";
const ADDRESS = "anchors.js slugs a heading's plain text, which writes a link's address after its words; this writer slugs the words alone";
const linked = (h) => /\w:\/\//.test(h.text);
const EXCUSED = [
  ['readable Markdown', 'derived', ADDRESS, linked],
  ['HTML', 'derived', ADDRESS, linked],
  ['HTML page', 'derived', ADDRESS, linked],
  ['HTML with field and embed blocks', 'derived', ADDRESS, linked],
  ['round-trip Markdown', 'derived', "{#slug} on a heading with no id would read back as an id the doc never had; GitHub's slug of the line drops & and counts a repeat -1"],
  ['LaTeX', ['id', 'derived'], 'the LaTeX writer writes no \\label on a section'],
  ['LaTeX', ['link to id', 'link to derived'], 'the LaTeX writer writes a #link as its words, with no \\hyperref'],
  ['AsciiDoc', 'derived', `${OWN_ID}; Asciidoctor's own is _words_with_underscores`],
  ['Org', 'derived', OWN_ID],
  ['reStructuredText', 'derived', `${OWN_ID}; Sphinx makes its own ids`],
  ['DocBook', 'derived', OWN_ID],
  ['DITA', 'derived', OWN_ID],
  ['Typst', 'derived', OWN_ID],
  ['Typst', 'link to derived', 'Typst links only to a <label>, and a heading with no id has none: the link is its words'],
  ['Textile', 'derived', OWN_ID],
  ['Confluence', ['id', 'derived', 'link to id', 'link to derived'], 'the Confluence writer writes no anchor macro, and a #link as its words'],
  ['wikitext', ['id', 'derived'], "MediaWiki makes a heading's words its anchor, spaces as _; the writer writes no {{anchor}}"],
  ['Jira', ['id', 'derived', 'link to id', 'link to derived'], 'an issue has no anchors, so Jira writes no {anchor} and a #link as its words'],
  ['MJML', ['id', 'derived', 'link to id', 'link to derived'], 'a mail client does not follow a link to a part of the same mail: no id, a #link as its words'],
  ['reveal.js', ['id', 'derived', 'link to id', 'link to derived'], 'a deck moves by slide (#/2), not by heading: no id, a #link as its words'],
  ['editor export', ['id', 'derived', 'link to id', 'link to derived'], "the editor's Markdown writes no {#id}, and is synced from Barkpark (0012): a fix lands there first"],
  ['editor source', ['id', 'derived', 'link to id', 'link to derived'], "the editor's Markdown writes no {#id}, and is synced from Barkpark (0012): a fix lands there first"],
];

const t = (value) => ({ type: 'text', value });
const to = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const h = (level, content, id) => ({ type: 'heading', level, ...(id ? { id } : {}), content });
// An explicit id, two headings with the same words, accents, punctuation and emoji, a link in a
// heading, then a link to each anchor. The anchors, by anchors.js:
const WANT = ['garden-guide', 'soil', 'watering', 'watering-2', 'café-crème', 'tools-tips-tricks', 'read-the-guide-https-example-com-guide'];
const HARD = [
  h(1, [t('Garden guide')]),
  h(2, [t('Soil and compost')], 'soil'),
  h(2, [t('Watering')]),
  { type: 'paragraph', content: [t('Water at dawn.')] },
  h(2, [t('Watering')]),
  h(2, [t('Café crème')]),
  h(2, [t('Tools, tips & tricks! 🌱')]),
  h(2, [t('Read '), to('the guide', 'https://example.com/guide')]),
  { type: 'paragraph', content: [t('See '), ...WANT.flatMap((a, i) => [...(i ? [t(' and ')] : []), to(`part ${i + 1}`, `#${a}`)])] },
];

/** Each doc: the goldens, the shared cases and the hard doc. */
async function docs() {
  const out = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) out.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) out.push([`${folder} ${name}`, asList(blocks)]);
  assert.ok(validate({ blocks: HARD }).ok, 'the hard doc is valid');
  out.push(['this test: the hard doc', HARD]);
  return out;
}

/** The doc's #links, each its target: a link mark or node whose address is # and a fragment. */
function hrefs(x, out = []) {
  if (Array.isArray(x)) for (const y of x) hrefs(y, out);
  else if (isMap(x)) {
    if (typeof x.href === 'string' && x.href.startsWith('#') && x.href.length > 1) out.push(x.href.slice(1));
    for (const v of Object.values(x)) if (v && typeof v === 'object') hrefs(v, out);
  }
  return out;
}

/* ── each format's reader: { ids, links }, every heading anchor and every #link target it holds ── */

const decode = (s) => {
  const u = s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  try {
    return decodeURIComponent(u);
  } catch {
    return u;
  }
};
const all = (out, re, k = 1) => [...out.matchAll(re)].map((m) => decode(m[k] ?? m[k + 1] ?? ''));

// A heading line's anchor where it writes no {#id}: GitHub's slug, a repeat -1, -2.
function markdownIds(out) {
  const ids = [];
  const seen = new Map();
  let fence = null;
  for (const raw of out.split('\n')) {
    const line = raw.replace(/^(?:[ \t]*>)*[ \t]*/, '');
    const f = /^(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence !== null) {
      if (f && f[0] === fence[0] && f.length >= fence.length) fence = null;
      continue;
    }
    if (f) fence = f;
    const m = fence === null && /^#{1,6}[ \t]+(.*?)[ \t]*$/.exec(line);
    if (!m) continue;
    const own = /\{#([^}\s]+)\}$/.exec(m[1]);
    if (own) ids.push(decode(own[1]));
    else {
      const base = m[1].replace(/\]\([^)]*\)/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      ids.push(n ? `${base}-${n}` : base);
    }
  }
  return ids;
}

const READERS = {
  markdown: (out) => ({ ids: markdownIds(out), links: all(out, /\]\(#([^)\s]+)\)/g) }),
  html: (out) => ({ ids: all(out, /<h[1-6]\b[^>]*?\sid="([^"]*)"/g), links: all(out, /\shref="#([^"]+)"/g) }),
  mjml: (out) => READERS.html(out),
  revealjs: (out) => READERS.html(out),
  latex: (out) => ({ ids: all(out, /\\label\{([^}]*)\}/g), links: all(out, /\\hyperref\[([^\]]*)\]/g) }),
  asciidoc: (out) => ({ ids: [...all(out, /^\[\[([^\],]+)(?:,[^\]]*)?\]\]$/gm), ...all(out, /^\[#([^\].%,]+)/gm)], links: [...all(out, /<<([^,>]+)(?:,|>>)/g), ...all(out, /xref:#([^[\s]+)\[/g)] }),
  org: (out) => ({ ids: all(out, /^:CUSTOM_ID:[ \t]*(\S+)[ \t]*$/gm), links: all(out, /\[\[#([^\]]+)\]/g) }),
  rst: (out) => ({ ids: [...all(out, /^[ \t]*\.\. _([^:]+):[ \t]*$/gm), ...all(out, /^[ \t]+:name: (\S+)$/gm)], links: [...all(out, /:ref:`(?:[^`<]*<([^>`]+)>|([^`<]+))`/g), ...all(out, /<#([^>`]+)>`__/g)] }),
  docbook: (out) => ({ ids: all(out, /<section xml:id="([^"]+)"/g), links: [...all(out, /<(?:link|xref) linkend="([^"]+)"/g), ...all(out, /xlink:href="#([^"]+)"/g)] }),
  dita: (out) => ({ ids: all(out, /<(?:section|p) id="([^"]+)"/g), links: all(out, /<xref href="#([^"]+)"(?! type="fn")/g).map((s) => s.replace(/^[^/]*\//, '')) }),
  typst: (out) => ({ ids: all(out, /^=+ .*<([^<>\s]+)>[ \t]*$/gm), links: all(out, /#link\(<([^>]+)>\)/g) }),
  textile: (out) => ({ ids: all(out, /^h[1-6]\(#([^)]+)\)\./gm), links: all(out, /":#([^\s\]]+)/g) }),
  xml: (out) => ({ ids: all(out, /ac:name="anchor">\s*<ac:parameter ac:name="">([^<]+)</g), links: all(out, /ac:anchor="([^"]+)"/g) }),
  // MediaWiki's own anchor: a heading's words, spaces as _; an {{anchor}} too.
  wikitext: (out) => ({ ids: [...all(out, /^(={1,6})(.+?)\1[ \t]*$/gm, 2).map((s) => s.replace(/<[^>]*>/g, '').trim().replace(/ /g, '_')), ...all(out, /\{\{anchor\|([^}|]+)/g)], links: all(out, /\[\[#([^|\]]+)/g) }),
  jira: (out) => ({ ids: all(out, /\{anchor:([^}]+)\}/g), links: all(out, /\[[^|\]\n]*\|#([^\]]+)\]/g) }),
};

/** What `writer` does not carry of the doc's anchors, as [kind, heading, line]. */
function losses(writer, blocks) {
  const heads = outline(blocks);
  const want = anchors(heads);
  const output = WITH_IDS[writer.name] ? WITH_IDS[writer.name](blocks) : writer.write(blocks).output;
  const got = READERS[writer.writes](output);
  const ids = new Set(got.ids);
  const links = new Set(got.links);
  const kind = (i) => (heads[i].id !== null && heads[i].id.trim() !== '' ? 'id' : 'derived');
  const lost = [];
  // A heading with no words is counted, as anchors.js counts it, but not read: most writers write no line for it.
  heads.forEach((head, i) => {
    if (head.text !== '' && !ids.has(want[i])) lost.push([kind(i), head, `h${head.level} "${head.text}" has no anchor ${want[i]}`]);
  });
  for (const target of new Set(hrefs(blocks))) {
    const i = want.indexOf(target);
    if (i !== -1 && heads[i].text !== '' && !links.has(target)) lost.push([`link to ${kind(i)}`, heads[i], `a #link to "${heads[i].text}" does not point at ${target}`]);
  }
  return lost;
}

const kindsOf = (row) => [row[1]].flat();
const excuses = (row, name, kind, head) => row[0] === name && kindsOf(row).includes(kind) && (!row[3] || row[3](head));

test('every writer that can carry an anchor gives each heading the anchors.js anchor and points each #link at it', async () => {
  const docsRead = await docs();
  // The goldens, the shared heading cases and the hard doc (Z8: no skip-pass).
  assert.ok(docsRead.filter(([, b]) => outline(b).length).length >= 10, 'docs with a heading');
  assert.deepEqual(WRITERS.filter((w) => !NO_ANCHORS[w.name] && !READERS[w.writes]).map((w) => w.name), [], 'a writer with neither a reader nor a NO_ANCHORS row');
  assert.deepEqual(Object.keys(NO_ANCHORS).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'a NO_ANCHORS row names no writer');
  for (const [name, why] of Object.entries(NO_ANCHORS)) assert.ok(why.trim().length > 20, `${name}: say why`);
  for (const row of EXCUSED) assert.ok(WRITERS.some((w) => w.name === row[0]) && row[2].trim().length > 20, `${row[0]}: no such writer, or no why`);
  const wrong = [];
  const used = new Set();
  for (const writer of WRITERS.filter((w) => !NO_ANCHORS[w.name])) {
    for (const [where, blocks] of docsRead) {
      for (const [kind, head, line] of losses(writer, blocks)) {
        const row = EXCUSED.findIndex((r) => excuses(r, writer.name, kind, head));
        if (row === -1) wrong.push(`${writer.name}, ${where}: ${line}`);
        else used.add(row);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} anchors not carried`);
  assert.deepEqual(EXCUSED.filter((_, i) => !used.has(i)).map((r) => `${r[0]} ${kindsOf(r).join(', ')}`), [], 'an excused writer now carries that: take its row off EXCUSED');
});

test("the hard doc: Markdown with headingIds and each HTML writer give every heading anchors.js's anchor, the repeat's -2 too, and point each #link at it", () => {
  const heads = outline(HARD);
  assert.deepEqual(anchors(heads), WANT);
  for (const name of Object.keys(WITH_IDS)) {
    const writer = WRITERS.find((w) => w.name === name);
    const got = READERS[writer.writes](WITH_IDS[name](HARD));
    // The linked heading is excused above: the writer slugs its words alone.
    for (const a of WANT.slice(0, -1)) assert.ok(got.ids.includes(a), `${name}: no heading anchor ${a}`);
    for (const a of WANT) assert.ok(got.links.includes(a), `${name}: no #link to ${a}`);
  }
});

test("a writer's slug that differs from anchors.js fails, naming the heading", () => {
  const writer = WRITERS.find((w) => w.name === 'readable Markdown');
  const lost = losses({ ...writer, name: 'a changed slug', write: (b) => ({ output: toMarkdown(b, { headingIds: true }).replace(/\{#watering-2\}/, '{#watering_2}') }) }, HARD);
  assert.ok(lost.some(([kind, , line]) => kind === 'derived' && line.includes('"Watering" has no anchor watering-2')), JSON.stringify(lost));
});
