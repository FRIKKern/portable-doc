// Every writer that can carry an anchor gives each heading the one packages/cli/anchors.js computes
// (its own id, else a slug of its words, -2, -3 for a repeat), the anchor check and links resolve a
// #link by, and points each #link to a heading at that same anchor. Read back from each format:
// HTML and email ids, Markdown's {#id} (else the slug a Markdown host gives), LaTeX's \label,
// AsciiDoc's [[id]] or [#id], Org's CUSTOM_ID, rst's .. _id:, DocBook's xml:id and the rest below.
// The docs: each golden and shared case (fixtures/) with a heading, and the hard doc below; the
// writers: the registry's (scripts/lib/writers.mjs), each with the option that turns its anchors on.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { renderPage, renderPortableDocument } from '@portable-doc/react';
import { embedBlocks } from '@portable-doc/react/embed';
import { fieldBlocks } from '@portable-doc/react/field-blocks';
import { validate } from '@portable-doc/validate';
import { anchors } from '../cli/anchors.js';
import { outline } from '../cli/doc-anchors.js';
import { fragment, links } from '../cli/link-list.js';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { toMarkdown } from './index.js';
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
};
// The option that turns a writer's heading anchors on, as render --heading-ids and toMarkdown's headingIds do.
const ids = { headingIds: true };
const WITH_ANCHORS = {
  'readable Markdown': (blocks) => toMarkdown(blocks, ids),
  HTML: (blocks) => renderPortableDocument(blocks, ids),
  'HTML page': (blocks) => renderPage(blocks, ids),
  'HTML with field and embed blocks': (blocks) => renderPortableDocument(blocks, { ...ids, blocks: { ...fieldBlocks, ...embedBlocks() } }),
};

// What a writer does not keep, each with why: [writer, kind, why]. The kinds: 'heading', a heading
// anchored at its words written with no anchor or another one; 'id', the same for one with its own id; 'stray', an anchor on a heading that anchors.js gives no
// heading; 'link', a #link to a heading not written as a link to its anchor. This list only shrinks:
// each row must excuse a loss in this run.
const OWN_ID = (format, mark) => `${format} writes ${mark} only on a heading with its own id; a heading anchored at its words gets none`;
const AS_WORDS = (format) => `${format} writes a #link as its words alone, with no link to the heading`;
// A writer that writes no anchor on any heading: its words' and its own id's alike.
const HOST_SLUG = "the editor's export writes no {#id}; a Markdown host slugs a heading's words its own way: -1 for a repeat, a dash kept per space, its own id lost";
const MINTED = 'the editor gives each block it reads a new id, so a heading with no id of its own reads back anchored at that one';
const ANY_HEADING = (name, why) => [[name, 'heading', why], [name, 'id', why]];
const EXCUSED = [
  ...ANY_HEADING('LaTeX', 'the LaTeX body writes no \\label on a section, so no \\ref can reach it'),
  ['LaTeX', 'link', AS_WORDS('LaTeX')],
  ...ANY_HEADING('Confluence', 'Confluence storage format writes no anchor macro in a heading; Confluence anchors a heading at the page title and its words'),
  ['Confluence', 'link', AS_WORDS('Confluence storage format')],
  ...ANY_HEADING('wikitext', 'wikitext writes no id on a heading; MediaWiki anchors it at its words, spaces as underscores'),
  ['reStructuredText', 'heading', OWN_ID('rst', 'a .. _id: target')],
  ['Org', 'heading', OWN_ID('Org', 'a CUSTOM_ID')],
  ['AsciiDoc', 'heading', OWN_ID('AsciiDoc', '[[id]]')],
  ['DocBook', 'heading', OWN_ID('DocBook', 'an xml:id')],
  ...ANY_HEADING('Jira', 'Jira wiki markup writes no {anchor} macro on a heading'),
  ['Jira', 'link', AS_WORDS('Jira wiki markup')],
  ['Typst', 'heading', OWN_ID('Typst', 'a <label>')],
  ['Typst', 'link', 'Typst links a #link only to a heading with its own id, the one with a <label>; any other is its words alone'],
  ['DITA', 'heading', OWN_ID('DITA', 'an id')],
  ['Textile', 'heading', OWN_ID('Textile', 'h2(#id).')],
  ...ANY_HEADING('MJML', 'the email writes no id on a heading: mail clients drop in-page anchors'),
  ['MJML', 'link', 'the email writes a #link as its words and address in text: mail clients do not follow in-page links'],
  ...ANY_HEADING('reveal.js', "the slides write no id on a heading: reveal.js reaches a slide by its number, #/2"),
  ['reveal.js', 'link', 'the slides write a #link as its words and address in text, as the email does'],
  ['search chunks', 'heading', "a chunk starts at a heading at the top; one in a card, callout or list item is inside its section's chunk, with no anchor of its own"],
  ...ANY_HEADING('editor export', HOST_SLUG),
  ['editor export', 'stray', HOST_SLUG],
  ['editor source', 'heading', MINTED],
  ['editor source', 'stray', MINTED],
  ['editor source', 'link', "the editor's source mode writes a link mark as its words alone; it keeps only a link node's address"],
];
// Docs whose anchors.js anchor is not the one the renderer writes, each with why. Only shrinks.
const DOC_DIFFERS = [
  ['headings heading-inline-marks-and-link', "outline (packages/cli/doc-anchors.js) reads a heading's words through toPlainText, which writes a link's address after its words, so anchors.js slugs the address in; the renderer and toMarkdown slug the words alone"],
];

const t = (value) => ({ type: 'text', value });
const h = (level, s, id) => ({ type: 'heading', level, content: [t(s)], ...(id ? { id } : {}) });
const to = (href) => ({ type: 'paragraph', content: [t('See '), { type: 'text', value: href, marks: [{ type: 'link', href }] }] });
// An explicit id, two headings with the same words, accents, punctuation and an emoji, and a link to each.
const HARD_ANCHORS = ['café-menu', 'install', 'notes', 'notes-2', 'q-a-why', 'ünïcode-naïve-résumé'];
const HARD = [h(1, 'Café menu'), h(2, 'Setup', 'install'), h(2, 'Notes'), h(2, 'Notes'), h(2, 'Q&A: why? 🎉'), h(3, 'Ünïcode — naïve résumé'), ...HARD_ANCHORS.map((a) => to(`#${a}`))];

/** Each doc with a heading: the goldens, the shared cases and the hard doc. */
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
  return out.filter(([, blocks]) => outline(blocks).length);
}

/** A doc's headings, each with its anchors.js anchor, and its #links that land on one. */
function expected(blocks) {
  const heads = outline(blocks);
  const names = anchors(heads);
  const all = heads.map((x, i) => ({ ...x, anchor: names[i] }));
  const set = new Set(names);
  const hrefs = links(blocks).filter((l) => l.href.startsWith('#') && set.has(fragment(l.href)));
  return { all, heads: all.filter((x) => x.text !== ''), set, links: hrefs.map((l) => fragment(l.href)) };
}

/* ── each format's reader: { anchors, links }, the anchors on its headings and its in-page link targets ── */

const REFS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unXml = (s) => s.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-f]+));/gi, (_, e, d, x) => (e ? REFS[e] : String.fromCodePoint(d ? Number(d) : parseInt(x, 16))));
const got = (s, re) => [...s.matchAll(re)].map((m) => (m.slice(1).find((x) => x !== undefined) ?? '').trim());
const html = (out) => ({ anchors: got(out, /<h[1-6]\b[^>]*?\sid="([^"]*)"/g).map(unXml), links: got(out, /<a\b[^>]*?\shref="#([^"]*)"/g).map((x) => fragment(`#${unXml(x)}`)) });
const xml = (anchorRe, linkRe) => (out) => ({ anchors: got(out, anchorRe).map(unXml), links: got(out, linkRe).map(unXml) });
const noCode = (out) => out.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '');

// The slug a Markdown host gives a heading with no {#id}, GitHub's: lower case, punctuation out, each space a dash, -1, -2 for a repeat.
function hostSlugs(texts) {
  const seen = new Map();
  return texts.map((s) => {
    const base = s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  });
}
const mdWords = (s) => s.replace(/\\(.)/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '');

const READERS = {
  html,
  mjml: html,
  revealjs: html,
  markdown: (out) => {
    const src = noCode(out);
    const lines = got(src, /^(?:[ \t]*>)*[ \t]*#{1,6}[ \t]+(.*?)[ \t]*$/gm);
    const slugs = hostSlugs(lines.map((l) => mdWords(l.replace(/[ \t]*\{#[^}]*\}$/, ''))));
    return { anchors: lines.map((l, i) => /\{#([^}\s]+)\}$/.exec(l)?.[1] ?? slugs[i]), links: got(src, /\]\(#([^)\s]*)\)/g).map((x) => fragment(`#${x}`)) };
  },
  latex: (out) => ({ anchors: got(out, /^\\(?:(?:sub){0,2}section|(?:sub)?paragraph)\*?\{.*\\label\{([^}]*)\}/gm), links: got(out, /\\hyperref\[([^\]]*)\]|\\(?:auto|name)?ref\{([^}]*)\}|\\href\{\\#([^}]*)\}/g) }),
  asciidoc: (out) => ({ anchors: got(out, /^(?:\[\[([^\],]+)[^\]]*\]\]|\[#([^\].,%]+)[^\]]*\])\n={1,6} /gm), links: got(out, /<<([^,>]+)|xref:#?([^[\s]+)\[/g) }),
  rst: (out) => ({ anchors: got(out, /^\.\. _([^:]+):\n\n(?:\S.*\n[=\-~^"'`#*+.:_]{4,}$|\s*\.\. rubric::)/gm), links: got(out, /:ref:`[^`<]*<([^>]+)>`|:ref:`([^`<]+)`|`[^`]*<#([^>]+)>`_/g) }),
  org: (out) => ({ anchors: got(out, /^\*+ .*\n:PROPERTIES:\n(?::\w+:.*\n)*?:CUSTOM_ID: (.+)$/gm), links: got(out, /\[\[#([^\]]+)\]/g) }),
  wikitext: (out) => ({ anchors: got(out, /^=+.*(?:\{\{anchor\|([^}|]+)|<span id="([^"]+)")/gm).map(unXml), links: got(out, /\[\[#([^|\]]+)/g) }),
  xml: xml(/<h[1-6]>\s*<ac:structured-macro ac:name="anchor"[^>]*>\s*<ac:parameter ac:name="">([^<]*)</g, /ac:anchor="([^"]*)"|href="#([^"]*)"/g),
  docbook: xml(/<section\b[^>]*?\sxml:id="([^"]*)"/g, /linkend="([^"]*)"|xlink:href="#([^"]*)"/g),
  dita: xml(/<section\b[^>]*?\sid="([^"]*)"|<p\b[^>]*?\sid="([^"]*)"[^>]*outputclass="h[1-6]"/g, /href="#(?:[^/"]*\/)?([^"]*)"/g),
  typst: (out) => ({ anchors: got(out, /^=+ .*<([^>]+)>[ \t]*$/gm), links: got(out, /#link\(<([^>]+)>\)|@([\p{L}\p{N}_:.-]+)/gu) }),
  textile: (out) => ({ anchors: got(out, /^h[1-6]\([^)#]*#([^)]+)\)\./gm), links: got(out, /":#([^\s"]+)/g) }),
  jira: (out) => ({ anchors: got(out, /^h[1-6]\. .*\{anchor:([^}]+)\}/gm), links: got(out, /\[[^|\]]*\|#([^\]]+)\]|\[#([^\]]+)\]/g) }),
  jsonl: (out) => {
    const lines = out.split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return { anchors: lines.map((l) => l.anchor).filter((a) => typeof a === 'string'), links: lines.flatMap((l) => asList(l.links)).filter((x) => x.startsWith('#')).map(fragment) };
  },
};

/** What `writer` does not keep of the doc's anchors, as [kind, line]: none when its blocks read back with the same ones. */
function losses(writer, blocks, run = WITH_ANCHORS[writer.name]) {
  const want = expected(blocks);
  const { output, readBack } = run ? { output: run(blocks) } : writer.write(blocks);
  // A writer that reads back as blocks is read through them: their anchors and #links, as anchors.js gives them.
  const read = readBack
    ? { anchors: expected(readBack).all.map((x) => x.anchor), links: links(readBack).filter((l) => l.href.startsWith('#')).map((l) => fragment(l.href)) }
    : READERS[writer.writes](output);
  const anchorSet = new Set(read.anchors);
  const linkSet = new Set(read.links);
  const lost = [];
  for (const x of want.heads) if (!anchorSet.has(x.anchor)) lost.push([x.id === null ? 'heading' : 'id', `h${x.level} "${x.text}" has no anchor "${x.anchor}"`]);
  for (const a of new Set(read.anchors)) if (!want.set.has(a)) lost.push(['stray', `a heading's anchor "${a}" is none anchors.js gives`]);
  for (const a of want.links) if (!linkSet.has(a)) lost.push(['link', `#${a}, to "${want.all.find((x) => x.anchor === a).text}", is not a link to "${a}"`]);
  return lost;
}

const anchored = WRITERS.filter((w) => !(w.name in NO_ANCHORS));

test('every writer that can carry an anchor gives each heading the anchors.js anchor and points each #link at it', async () => {
  const all = await docs();
  // The hard doc, the goldens' headings and the shared heading cases (Z8: no skip-pass).
  assert.ok(all.length >= 30, `${all.length} docs with a heading`);
  for (const name of Object.keys(NO_ANCHORS)) assert.ok(WRITERS.some((w) => w.name === name), `${name} is on NO_ANCHORS but not in the registry`);
  for (const [name, why] of [...Object.entries(NO_ANCHORS), ...EXCUSED.map(([n, k, w]) => [`${n} ${k}`, w]), ...DOC_DIFFERS]) assert.ok(why.trim().length > 10, `${name}: say why`);
  const wrong = [];
  const excused = new Set();
  const differs = new Set();
  for (const writer of anchored) {
    assert.ok(READERS[writer.writes], `${writer.name}: no anchor reader for ${writer.writes}; read its anchors or put it on NO_ANCHORS with why`);
    for (const [where, blocks] of all) {
      for (const [kind, line] of losses(writer, blocks)) {
        const row = EXCUSED.findIndex(([name, k]) => name === writer.name && k === kind);
        const doc = DOC_DIFFERS.findIndex(([w]) => w === where);
        if (doc !== -1) differs.add(doc);
        else if (row === -1) wrong.push(`${writer.name}, ${where}: ${line}`);
        else excused.add(row);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} anchors lost`);
  assert.deepEqual(EXCUSED.filter((_, i) => !excused.has(i)).map(([name, kind]) => `${name} ${kind}`), [], 'an excused writer now keeps that: take its row off EXCUSED');
  assert.deepEqual(DOC_DIFFERS.filter((_, i) => !differs.has(i)).map(([w]) => w), [], 'a doc on DOC_DIFFERS now gets its anchors: take its row off');
});

test("the hard doc: anchors.js gives the second Notes -2, and the writers with no excuse write each anchor and link to it", () => {
  assert.deepEqual(anchors(outline(HARD)), HARD_ANCHORS);
  for (const writer of anchored) {
    const lost = losses(writer, HARD).filter(([kind]) => !EXCUSED.some(([name, k]) => name === writer.name && k === kind));
    assert.deepEqual(lost, [], writer.name);
  }
  for (const name of ['readable Markdown', 'HTML', 'search chunks']) {
    const { anchors: written, links: to } = READERS[WRITERS.find((w) => w.name === name).writes](WITH_ANCHORS[name]?.(HARD) ?? WRITERS.find((w) => w.name === name).write(HARD).output);
    assert.ok(written.includes('notes-2') && to.includes('notes-2'), `${name} writes notes-2 and links to it`);
  }
});

test('a writer that slugs a heading another way fails, naming the heading', () => {
  const md = WRITERS.find((w) => w.name === 'readable Markdown');
  const lost = losses(md, HARD, (blocks) => toMarkdown(blocks, ids).replace('{#notes-2}', '{#notes-1}'));
  assert.deepEqual(lost.map(([kind]) => kind), ['heading', 'stray']);
  assert.match(lost[0][1], /h2 "Notes" has no anchor "notes-2"/);
});
