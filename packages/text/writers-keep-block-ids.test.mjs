// Every writer that can carry an anchor gives each block with an id, not only a heading, an anchor
// with that exact id, and points each #link to it at that id: a link may name any block's id
// (#install-command on a code block, #limits on a table), and check resolves it, so the written doc
// should have a place the link lands. Read back from each format: HTML and email ids, Markdown's
// <a id> or {#id}, LaTeX's \label, AsciiDoc's [[id]] or [#id], Org's <<id>>, rst's .. _id:, DocBook's
// xml:id, DITA's id and the rest below. The docs: each golden and shared case (fixtures/) with a
// block id, and the hand-made doc below; the writers: the registry's (scripts/lib/writers.mjs).
// Headings are writers-keep-anchors.test.mjs's.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { renderPortableDocument } from '@portable-doc/react';
import { validate } from '@portable-doc/validate';
import { eachBlock, isHeading } from '../cli/block-walk.js';
import { fragment, links } from '../cli/link-list.js';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { asList, isMap } from './util.js';

// A writer whose format has no anchor a link can reach, each with why.
const NO_ANCHORS = {
  'plain text': 'plain text has no links, so no place a link can land',
  'man page': 'a man(7) page has no anchors: a reader pages through it',
  OPML: 'an outline holds text and notes; it has no anchors or in-page links',
  BBCode: 'forum BBCode has no anchors a post can link inside itself',
  SSML: 'speech has no anchors: it is heard, not linked into',
  gemtext: 'gemtext has no anchors: a Gemini client shows a page as lines, with no fragment to scroll to',
  'Slack messages': 'a chat message has no anchors inside it',
  'Discord messages': 'a chat message has no anchors inside it',
  'search chunks': "a chunk is one section, its anchor its heading's; a search hit opens the section, not a block inside it",
};

// What a writer does not keep, each with why: [writer, kind, why]. The kinds: 'block', a block with an
// id written with no anchor of that id; 'link', a #link to such a block not written as a link to that
// id. This list only shrinks: each row must excuse a loss in this run.
const HEADINGS_ONLY = (format, how) => `${format} writes ${how} on a heading only; a paragraph, callout, table, code block, list item or image with an id gets no anchor`;
const AS_WORDS = (format) => `${format} writes a #link to a block as its words alone, with no link to the id`;
const EXCUSED = [
  ['readable Markdown', 'block', 'Markdown has no anchor of its own for a block; toMarkdown writes no <a id> before one, so a #link to it lands nowhere on a Markdown host'],
  ['LaTeX', 'block', 'the LaTeX body writes no \\label after a block, so no \\ref can reach it'],
  ['LaTeX', 'link', AS_WORDS('LaTeX')],
  ['Confluence', 'block', 'Confluence storage format writes no anchor macro before a block'],
  ['Confluence', 'link', AS_WORDS('Confluence storage format')],
  ['wikitext', 'block', 'wikitext writes no {{anchor}} or <span id> before a block'],
  ['reStructuredText', 'block', HEADINGS_ONLY('rst', 'a .. _id: target')],
  ['Org', 'block', 'Org writes a CUSTOM_ID on a heading only, and no <<id>> target before any other block'],
  ['AsciiDoc', 'block', HEADINGS_ONLY('AsciiDoc', '[[id]]')],
  ['DocBook', 'block', HEADINGS_ONLY('DocBook', 'an xml:id, on its section')],
  ['Jira', 'block', 'Jira wiki markup writes no {anchor} macro before a block'],
  ['Jira', 'link', AS_WORDS('Jira wiki markup')],
  ['Typst', 'block', HEADINGS_ONLY('Typst', 'a <label>')],
  ['Typst', 'link', 'Typst links a #link only to a heading with its own id, the one with a <label>; any other is its words alone'],
  ['DITA', 'block', HEADINGS_ONLY('DITA', 'an id, on its section')],
  ['Textile', 'block', HEADINGS_ONLY('Textile', '(#id)')],
  ['MJML', 'block', 'the email writes no id on a block: mail clients drop in-page anchors'],
  ['MJML', 'link', 'the email writes a #link as its words and address in text: mail clients do not follow in-page links'],
  ['reveal.js', 'block', 'the slides write no id on a block: reveal.js reaches a slide by its number, #/2'],
  ['reveal.js', 'link', 'the slides write a #link as its words and address in text, as the email does'],
  ['round-trip Markdown', 'block', "round-trip Markdown carries a block's id as data its own reader takes back (^id, a portabledoc fence), not as an anchor a Markdown host gives a link"],
  ['HTML', 'block', 'the renderer writes an id on a heading only, with headingIds; no other block carries its id'],
  ['HTML page', 'block', "the page is the renderer's HTML, which writes an id on a heading only"],
  ['HTML with field and embed blocks', 'block', "the renderer writes an id on a heading only; the field and embed blocks do not add a block's id either"],
  ['editor export', 'block', "the editor's export writes a block as Markdown with no <a id> before it"],
  ['editor source', 'block', "the editor's source mode carries a block's id as JSON in a comment, for its own reader, not as an anchor"],
  ['editor source', 'link', "the editor's source mode writes a link mark as its words alone; it keeps only a link node's address"],
];

const t = (value) => ({ type: 'text', value });
const to = (href) => ({ type: 'paragraph', content: [t('See '), { type: 'text', value: href, marks: [{ type: 'link', href }] }] });
// An id on a paragraph, a callout, a table, a code block, a list item and an image, and a link to each.
const HAND_IDS = ['why-it-matters', 'mind-the-gap', 'limits', 'install-command', 'run-it', 'cover'];
const HAND = [
  { type: 'heading', level: 2, content: [t('Setup')] },
  { type: 'paragraph', id: 'why-it-matters', content: [t('Why it matters.')] },
  { type: 'callout', id: 'mind-the-gap', tone: 'warn', title: 'Mind the gap', content: [t('Back up first.')] },
  { type: 'table', id: 'limits', head: [[t('Plan')], [t('Limit')]], rows: [[[t('Free')], [t('Ten')]]] },
  { type: 'code', id: 'install-command', lang: 'sh', value: 'npm install portable-doc' },
  { type: 'list', ordered: true, items: [{ content: [t('Download it.')] }, { id: 'run-it', content: [t('Run it.')] }] },
  { type: 'image', id: 'cover', src: 'https://example.com/cover.png', alt: 'The cover' },
  ...HAND_IDS.map((id) => to(`#${id}`)),
];

/** Each non-heading block's non-blank id, nested blocks too, as check resolves a #link by, and each list item's. */
function blockIds(blocks) {
  const out = new Map();
  eachBlock(blocks, (b) => {
    if (!isHeading(b) && typeof b.id === 'string' && b.id.trim() !== '') out.set(b.id, b.type);
    if (b.type === 'list') for (const item of asList(b.items)) if (isMap(item) && typeof item.id === 'string' && item.id.trim() !== '') out.set(item.id, 'list item');
  });
  return out;
}

/** Each doc with a block id: the goldens, the shared cases and the hand-made doc. */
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
  assert.ok(validate({ blocks: HAND }).ok, 'the hand-made doc is valid');
  out.push(['this test: the hand-made doc', HAND]);
  return out.filter(([, blocks]) => blockIds(blocks).size);
}

/** A doc's block ids, each with its type, and its #links that land on one. */
function expected(blocks) {
  const ids = blockIds(blocks);
  const to = links(blocks).filter((l) => l.href.startsWith('#') && ids.has(fragment(l.href)));
  return { ids, links: to.map((l) => fragment(l.href)) };
}

/* ── each format's reader: { anchors, links }, every anchor it writes and its in-page link targets ── */

const REFS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unXml = (s) => s.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-f]+));/gi, (_, e, d, x) => (e ? REFS[e] : String.fromCodePoint(d ? Number(d) : parseInt(x, 16))));
const got = (s, re) => [...s.matchAll(re)].map((m) => (m.slice(1).find((x) => x !== undefined) ?? '').trim());
const html = (out) => ({ anchors: got(out, /<[a-z][\w:-]*\b[^>]*?\sid="([^"]*)"|<a\b[^>]*?\sname="([^"]*)"/gi).map(unXml), links: got(out, /<a\b[^>]*?\shref="#([^"]*)"/g).map((x) => fragment(`#${unXml(x)}`)) });
const xml = (anchorRe, linkRe) => (out) => ({ anchors: got(out, anchorRe).map(unXml), links: got(out, linkRe).map(unXml) });
const noCode = (out) => out.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '');

const READERS = {
  html,
  mjml: html,
  revealjs: html,
  // Raw HTML's <a id>, an attribute list's {#id} or {: #id }, MyST's (id)= target.
  markdown: (out) => {
    const src = noCode(out);
    return { anchors: got(src, /<a\b[^>]*?\s(?:id|name)="([^"]*)"|\{:?[ \t]*#([^\s}]+)[^}]*\}|^\(([^)\s]+)\)=[ \t]*$/gm).map(unXml), links: got(src, /\]\(#([^)\s]*)\)/g).map((x) => fragment(`#${x}`)) };
  },
  latex: (out) => ({ anchors: got(out, /\\label\{([^}]*)\}|\\hypertarget\{([^}]*)\}/g), links: got(out, /\\hyperref\[([^\]]*)\]|\\(?:auto|name)?ref\{([^}]*)\}|\\href\{\\#([^}]*)\}/g) }),
  asciidoc: (out) => ({ anchors: got(out, /\[\[([^\],\s]+)[^\]]*\]\]|^\[#([^\].,%\s]+)[^\]]*\]$|anchor:([^[\s]+)\[/gm), links: got(out, /<<([^,>]+)|xref:#?([^[\s]+)\[/g) }),
  rst: (out) => ({ anchors: got(out, /^\.\. _([^:]+):[ \t]*$/gm), links: got(out, /:ref:`[^`<]*<([^>]+)>`|:ref:`([^`<]+)`|`[^`]*<#([^>]+)>`_/g) }),
  org: (out) => ({ anchors: got(out, /<<([^<>\n]+)>>|^[ \t]*:CUSTOM_ID: (.+)$|^#\+NAME: (.+)$/gm), links: got(out, /\[\[#([^\]]+)\]/g) }),
  wikitext: (out) => ({ anchors: got(out, /\{\{anchor\|([^}|]+)|\sid="([^"]*)"/g).map(unXml), links: got(out, /\[\[#([^|\]]+)/g) }),
  xml: xml(/<ac:structured-macro ac:name="anchor"[^>]*>\s*<ac:parameter ac:name="">([^<]*)</g, /ac:anchor="([^"]*)"|href="#([^"]*)"/g),
  docbook: xml(/\sxml:id="([^"]*)"/g, /linkend="([^"]*)"|xlink:href="#([^"]*)"/g),
  dita: xml(/\sid="([^"]*)"/g, /href="#(?:[^/"]*\/)?([^"]*)"/g),
  typst: (out) => ({ anchors: got(out, /(?<!link\()<([\p{L}\p{N}_:.-]+)>/gu), links: got(out, /#link\(<([^>]+)>\)|@([\p{L}\p{N}_:.-]+)/gu) }),
  textile: (out) => ({ anchors: got(out, /^[a-z][a-z0-9]*\([^)#\n]*#([^)\s]+)\)/gm), links: got(out, /":#([^\s"]+)/g) }),
  jira: (out) => ({ anchors: got(out, /\{anchor:([^}]+)\}/g), links: got(out, /\[[^|\]]*\|#([^\]]+)\]|\[#([^\]]+)\]/g) }),
};

/**
 * What `writer` does not keep of the doc's block ids, as [kind, line]: none when each has an anchor
 * and each #link to one points at it. Anchors are read from what the writer writes, since a host
 * reaches only those; a writer that reads back as blocks has its links read through them, as the
 * heading anchor test reads them.
 */
function losses(writer, blocks, run) {
  const want = expected(blocks);
  const { output, readBack } = run ? { output: run(blocks) } : writer.write(blocks);
  const read = READERS[writer.writes](output);
  const linked = readBack ? links(readBack).filter((l) => l.href.startsWith('#')).map((l) => fragment(l.href)) : read.links;
  const anchorSet = new Set(read.anchors);
  const linkSet = new Set(linked);
  const lost = [];
  for (const [id, type] of want.ids) if (!anchorSet.has(id)) lost.push(['block', `${type} "${id}" has no anchor "${id}"`]);
  for (const id of want.links) if (!linkSet.has(id)) lost.push(['link', `#${id} is not a link to "${id}"`]);
  return lost;
}

const anchored = WRITERS.filter((w) => !(w.name in NO_ANCHORS));

test('every writer that can carry an anchor gives each block id an anchor and points each #link to it there', async () => {
  const all = await docs();
  // The hand-made doc and the goldens' and shared cases' blocks with an id (Z8: no skip-pass).
  assert.ok(all.length >= 5, `${all.length} docs with a block id`);
  for (const name of Object.keys(NO_ANCHORS)) assert.ok(WRITERS.some((w) => w.name === name), `${name} is on NO_ANCHORS but not in the registry`);
  for (const [name, kind] of EXCUSED) assert.ok(anchored.some((w) => w.name === name) && ['block', 'link'].includes(kind), `EXCUSED ${name} ${kind}: no such anchored writer or kind`);
  for (const [name, why] of [...Object.entries(NO_ANCHORS), ...EXCUSED.map(([n, k, w]) => [`${n} ${k}`, w])]) assert.ok(why.trim().length > 10, `${name}: say why`);
  const wrong = [];
  const excused = new Set();
  for (const writer of anchored) {
    assert.ok(READERS[writer.writes], `${writer.name}: no anchor reader for ${writer.writes}; read its anchors or put it on NO_ANCHORS with why`);
    for (const [where, blocks] of all) {
      for (const [kind, line] of losses(writer, blocks)) {
        const row = EXCUSED.findIndex(([name, k]) => name === writer.name && k === kind);
        if (row === -1) wrong.push(`${writer.name}, ${where}: ${line}`);
        else excused.add(row);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} block anchors or links lost`);
  assert.deepEqual(EXCUSED.filter((_, i) => !excused.has(i)).map(([name, kind]) => `${name} ${kind}`), [], 'an excused writer now keeps that: take its row off EXCUSED');
});

test('the hand-made doc holds an id on a paragraph, callout, table, code block, list item and image, and a link to each', () => {
  assert.ok(validate({ blocks: HAND }).ok);
  const want = expected(HAND);
  assert.deepEqual([...want.ids.keys()].sort(), [...HAND_IDS].sort());
  assert.deepEqual([...want.ids.values()].sort(), ['callout', 'code', 'image', 'list item', 'paragraph', 'table']);
  assert.deepEqual(want.links, HAND_IDS);
});

test('a writer that anchors each block id passes, and one that drops a #link fails naming it', () => {
  const htmlWriter = WRITERS.find((w) => w.name === 'HTML');
  const anchoredHtml = (blocks) => `${HAND_IDS.map((id) => `<a id="${id}"></a>`).join('')}${renderPortableDocument(blocks)}`;
  assert.deepEqual(losses(htmlWriter, HAND, anchoredHtml), []);
  const lost = losses(htmlWriter, HAND, (blocks) => anchoredHtml(blocks).replace('href="#limits"', 'href="https://example.com/limits"'));
  assert.deepEqual(lost, [['link', '#limits is not a link to "limits"']]);
  assert.deepEqual(losses(htmlWriter, HAND).map(([kind]) => kind), HAND_IDS.map(() => 'block'));
});
