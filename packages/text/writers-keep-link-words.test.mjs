// Every writer keeps a link's words on its address, not only the address: writers-keep-links.test.mjs
// passes when a writer writes the address alone where the doc said "Read the guide", drops the
// title, or turns a mailto: address into text. This one reads each writer's output back for its
// links, in its format's link form ([words](url "title"), <a title>, \href{url}{words},
// url[words], [words|url], …), and holds each link of the goldens, the shared cases (fixtures/)
// and the hard cases below to: its words on its address, its bold, italic and code kept inside
// those words, its title where the format has one, and a mailto: or tel: address kept a link.
// A link here is a text leaf's first link mark, or a link node; each top block is written alone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, opmlText, rtfText } from '../../scripts/lib/writers.mjs';
import { toEmailHtml, toPlainText } from './index.js';
import { asList, isMap, safeUrl, str } from './util.js';

// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its links are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its links are pinned there first",
  SSML: 'speech: it says a link\'s words and no address, as a reader says them; writers-keep-words.test.mjs holds those words',
};
// Formats with no way to attach words to an address: they write the words, then the address. Each with why, and how its words read.
const WORDS_THEN_ADDRESS = {
  'plain text': ['plain text has no link form: the words, then the address in parentheses', (o) => o],
  'plain text with link notes': ['plain text has no link form: the words, a note number, and the address in the notes', (o) => o],
  'man page': ['a man page reader shows no link: the words, then the address in angle brackets', (o) => o.replace(/\\f\[[A-Z]*\]|\\&/g, '').replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\'))],
  OPML: ["an outline's text has no link form: its words, and the address in its url attribute or after the words", opmlText],
  'search chunks': ["a chunk's text is plain text: the words, the address after them and in its links list", (o) => o.split('\n').filter(Boolean).map((l) => JSON.parse(l).text).join('\n')],
};
// What a writer may lose of a link, each with why: [writers, kind, why]. A kind is 'title', 'marks',
// 'mailto', 'tel', 'words in <block type>', or 'words at the depth limit' (goldens/limits/). This list only shrinks: each row must excuse a link of each of its writers.
const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
const TITLED = ['readable Markdown', 'round-trip Markdown', ...HTML, 'email HTML', 'MJML', 'reveal.js', 'Confluence', 'DocBook', 'Textile'];
const EXCUSED = [
  [TITLED.filter((w) => w !== 'round-trip Markdown'), 'title', "no writer writes a link mark's title yet: the renderers read only its href; round-trip Markdown keeps it in its block's JSON"],
  [HTML, 'marks', "React writes a text leaf with a link mark and a code mark as the anchor alone, <a>code()</a>, the code lost; a link node keeps <code> inside"],
  [['reStructuredText'], 'marks', 'reStructuredText cannot nest inline markup in a hyperlink reference: its words are written plain'],
  [['BBCode'], 'mailto', "the BBCode writer links only http and https, which every forum's [url] takes: a mailto: link is its words, then the address as text"],
  [['BBCode'], 'tel', "the BBCode writer links only http and https, which every forum's [url] takes: a tel: link is its words, then the address as text"],
  [['MJML', 'reveal.js', 'email HTML', 'Slack messages', 'Discord messages'], 'tel', 'the email and chat writers link only http, https and mailto (emailHref in email-html.js), as a mail or chat app may not dial: a tel: link is its words, and in MJML and reveal.js the address after them'],
  [['BBCode'], 'words in table', 'BBCode has no table every forum knows: a table is a [code] block of aligned columns, where a link is its words, then the address'],
  [['Slack messages', 'Discord messages'], 'words in table', 'Slack and Discord have no tables: a table is a code block of aligned columns, where no link can be one'],
  [['Slack messages', 'Discord messages'], 'words at the depth limit', "the chat writers stop an inline tree at validate's MAX_DEPTH, not MAX_VALUE_DEPTH, so a link at the depth limit is its bare address; scripts/depth-limit-writers.test.mjs leaves them out for the same cut"],
];

const EXTRA = [
  { name: 'plain text with link notes', write: (blocks) => ({ output: toPlainText(blocks, { links: 'notes' }) }) },
  { name: 'email HTML', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
];
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];

const t = (value, marks = []) => ({ type: 'text', value, marks });
const link = (href, title) => ({ type: 'link', href, ...(title === undefined ? {} : { title }) });
const p = (...content) => ({ type: 'paragraph', content });
const HARD = {
  'link words that hold bold and code': p(t('Read '), t('the bold', [{ type: 'bold' }, link('https://example.com/marks')]), t(' and '), t('code()', [{ type: 'code' }, link('https://example.com/marks')]), t('.')),
  'a link node whose words hold bold and code': p({ type: 'link', href: 'https://example.com/node', children: [t('see '), t('this', [{ type: 'bold' }]), t(' '), t('run()', [{ type: 'code' }])] }),
  'a title with quotes and <': p(t('Read '), t('the guide', [link('https://example.com/guide', 'The "full" <guide> & more')]), t(' first.')),
  'a mailto: and a tel: link': p(t('Write to '), t('the team', [link('mailto:team@example.com')]), t(' or '), t('call the desk', [link('tel:+4712345678')]), t('.')),
  'words that equal the address': p(t('See '), t('https://example.com/same', [link('https://example.com/same')]), t('.')),
  'two links in one sentence': p(t('Pick '), t('the first one', [link('https://example.com/one')]), t(' or '), t('the second one', [link('https://example.com/two')]), t('.')),
  'a link in a table cell': { type: 'table', head: [[t('Name')], [t('Where')]], rows: [[[t('Guide')], [t('the cell guide', [link('https://example.com/cell')])]]] },
  'a link in a list item': { type: 'list', items: [{ content: [t('See '), t('the item notes', [link('https://example.com/item')])] }] },
  "a link in a callout's body": { type: 'callout', tone: 'info', title: 'Note', content: [p(t('Read '), t('the callout notes', [link('https://example.com/callout')]))] },
};

const MARKED = new Set(['bold', 'strong', 'italic', 'em', 'code']);
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const plain = (x) => (typeof x === 'string' ? x : Array.isArray(x) ? x.map(plain).join('') : isMap(x) ? (x.type === 'text' ? str(x.value) : plain(x.children ?? x.content)) : '');
const hasMark = (x) => (Array.isArray(x) ? x.some(hasMark) : isMap(x) && (asList(x.marks).some((m) => MARKED.has(markName(m))) || hasMark(x.children ?? x.content)));
const norm = (s) => s.replace(/[\s\u00a0]+/g, ' ').replace(/[\u200b\u2060]/g, '').trim();

/** Each link in `block`: its address, words, title, whether its words hold a mark, and the type of the block it sits in. */
function linksIn(block) {
  const out = [];
  const walk = (x, place, inLink) => {
    if (Array.isArray(x)) return x.forEach((y) => walk(y, place, inLink));
    if (!isMap(x)) return;
    if (x.type === 'link' && typeof x.href === 'string') {
      if (!inLink) out.push({ href: x.href, title: x.title, words: plain(x.children), marked: hasMark(x.children), place });
      return walk(x.children, place, true);
    }
    if (x.type === 'text') {
      const marks = asList(x.marks);
      const l = marks.find((m) => markName(m) === 'link');
      // A wikilink, tag, blockref or valueref mark puts other words in the leaf's place.
      if (!inLink && isMap(l) && typeof x.value === 'string' && !marks.some((m) => ['wikilink', 'tag', 'blockref', 'valueref'].includes(markName(m)))) {
        out.push({ href: str(isMap(l.attrs) ? l.attrs.href : l.href), title: isMap(l.attrs) ? l.attrs.title : l.title, words: x.value, marked: hasMark(x), place });
      }
      return;
    }
    const here = typeof x.type === 'string' && x.type !== '' ? x.type : place;
    for (const v of Object.values(x)) walk(v, here, inLink);
  };
  walk(block, str(block.type), false);
  return out.filter((l) => safeUrl(l.href) !== null && norm(l.words) !== '').map((l) => ({ ...l, url: safeUrl(l.href), title: typeof l.title === 'string' ? l.title : '' }));
}

/** Each top block of the goldens, the shared cases and the hard cases that holds a link, once. */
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
  const seen = new Set();
  const out = [];
  for (const [where, blocks] of docs) {
    for (const [i, block] of asList(blocks).entries()) {
      const found = isMap(block) ? linksIn(block) : [];
      const key = JSON.stringify(block);
      if (!found.length || seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${where} block ${i}`, blocks: [block], links: found });
    }
  }
  return out;
}

/* ── each format's links, read back as { href, raw, words, title } ── */

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const ents = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (e, x, d, n) => (x || d ? String.fromCodePoint(parseInt(x || d, x ? 16 : 10)) : (ENT[n] ?? e)));
const attr = (attrs, name) => ents(new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1] ?? '');
const all = (re, s, f) => [...s.matchAll(re)].map((m) => ({ at: m.index, ...f(m) }));
// An HTML or XML link: <a href>, DocBook's <link xlink:href>, DITA's <xref href>.
const xmlLinks = (o) => all(/<(a|link|xref)\s([^>]*)>([\s\S]*?)<\/\1>/g, o, ([, , a, raw]) => ({ href: attr(a, 'href') || attr(a, 'xlink:href'), raw, words: ents(raw.replace(/<[^>]*>/g, '')), title: attr(a, 'title') || attr(a, 'xlink:title') }));
// Markdown's escapes and mark characters: an escaped character is a word's, the rest markup.
const mdWords = (s) => s.replace(/\\(.)|[*_`~]+/g, (_, c) => c ?? '');
const md = (o) => [
  ...all(/\[((?:\\.|`[^`]*`|[^\]\\])*)\]\(<?([^\s>)]*)>?(?:\s+"((?:\\.|[^"\\])*)")?\)/g, o, ([, raw, href, title = '']) => ({ href: href.replace(/\\(.)/g, '$1'), raw, words: mdWords(raw), title: title.replace(/\\(.)/g, '$1') })),
  ...all(/<([a-z][a-z+.-]*:[^\s>|]+)>/gi, o, ([, href]) => ({ href, raw: href, words: href })),
];
/** `s` from `at`, a group between `open` and `close`, as [inside, end], counting nested pairs and skipping a backslash's next character. */
function group(s, at, open, close) {
  let n = 0;
  for (let i = at; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === open) n++;
    else if (s[i] === close && --n === 0) return [s.slice(at + 1, i), i + 1];
  }
  return ['', s.length];
}
const latex = (o) => all(/\\href\{/g, o, (m) => {
  const [href, end] = group(o, m.index + 5, '{', '}');
  const [raw] = group(o, end, '{', '}');
  return { href: decodeURI(href.replace(/\\([#%&])/g, '$1')), raw, words: raw.replace(/\\(?:textbf|textit|emph|texttt|underline|sout)\{|[{}]/g, '').replace(/\\([#$%&_{}])/g, '$1').replace(/\\textbackslash\b ?/g, '\\') };
});
const typst = (o) => all(/#link\("((?:\\.|[^"\\])*)"\)\[/g, o, (m) => {
  const [raw] = group(o, m.index + m[0].length - 1, '[', ']');
  return { href: m[1].replace(/\\(.)/g, '$1'), raw, words: mdWords(raw) };
});
// RTF's HYPERLINK field: {\field{\*\fldinst HYPERLINK "url"}{\fldrslt {\ul\cf1 words}}}, the words read as a word processor shows them.
const rtf = (o) => all(/\{\\field\{\\\*\\fldinst HYPERLINK "((?:\\.|[^"\\])*)"\}\{\\fldrslt /g, o, (m) => {
  const [raw] = group(o, m.index + m[0].length, '{', '}');
  const words = raw.replace(/^\\ul\\cf1 ?/, '');
  return { href: rtfText(m[1]), raw: words, words: rtfText(words) };
});
const READ = {
  'readable Markdown': md,
  'round-trip Markdown': md,
  'Discord messages': md,
  'Slack messages': (o) => all(/<([a-z][a-z+.-]*:[^\s|>]+)(?:\|([^>]*))?>/gi, o, ([, href, raw = href]) => ({ href: ents(href), raw, words: ents(raw.replace(/[*_`~]/g, '')) })),
  LaTeX: latex,
  Typst: typst,
  AsciiDoc: (o) => all(/(?:link:)?((?:https?|mailto|tel):[^\s[]*|link:[^\s[]+)\[((?:\\.|[^\]\\])*)\]/g, o, ([, href, raw]) => ({ href: href.replace(/^link:/, ''), raw, words: raw.replace(/\{empty\}|\+\+|\\(?=.)|[*_`#]/g, '') })),
  Jira: (o) => all(/\[((?:\\.|[^\]|\\])*)\|([^\]\s]+)\]/g, o, ([, raw, href]) => ({ href, raw, words: ents(raw.replace(/\{\{|\}\}|\\(?=.)|[*_]/g, '')) })),
  wikitext: (o) => all(/\[((?:https?|mailto|tel):[^\s\]]+|\/\/[^\s\]]+) ([^\]]*)\]/g, o, ([, href, raw]) => ({ href: ents(href), raw, words: ents(raw.replace(/<\/?(?:code|nowiki)>|'''|''/g, '')) })),
  reStructuredText: (o) => all(/`((?:\\.|[^`\\])*?)\s*<([^<>`\s]+)>`__?/g, o, ([, raw, href]) => ({ href: href.replace(/\\(.)/g, '$1'), raw, words: raw.replace(/\\(.)/g, '$1') })),
  Org: (o) => all(/\[\[([^\]]+)\]\[((?:[^\]]|\](?!\]))*)\]\]/g, o, ([, href, raw]) => ({ href, raw, words: raw.replace(/\u200b/g, '').replace(/(^|[\s(])[*/~=+_]+|[*/~=+_]+(?=$|[\s).,])/g, '$1') })),
  Textile: (o) => all(/"((?:[^"]|"(?!:))*?)(?:\(([^()]*)\))?":([^\s\]]+?)(?=[\]\s]|[.,;!?](?:\s|$)|$)/g, o, ([, raw, title = '', href]) => ({ href: ents(href), raw, words: ents(raw.replace(/\[?[*@_]\]?|^\[|\]$/g, '')), title: ents(title) })),
  RTF: rtf,
  BBCode: (o) => all(/\[url(?:=([^\]]+))?\]([\s\S]*?)\[\/url\]/g, o, ([, href, raw]) => ({ href: decodeURI(href ?? raw), raw, words: raw.replace(/\[\/?[a-z*]+(?:=[^\]]*)?\]|\u200b/g, '') })),
};
for (const w of [...HTML, 'email HTML', 'MJML', 'reveal.js', 'Confluence', 'DocBook', 'DITA']) READ[w] = xmlLinks;

const sameUrl = (a, b) => {
  const d = (u) => { try { return decodeURI(u); } catch { return u; } };
  return d(a) === d(b);
};

/** What `writer` loses of each link of `unit`: [kind, link] pairs. */
function lost(writer, unit) {
  const { output, readBack } = writer.write(unit.blocks);
  const out = [];
  const limit = unit.where.startsWith('goldens/limits/');
  if (Object.hasOwn(WORDS_THEN_ADDRESS, writer.name)) {
    const text = norm(WORDS_THEN_ADDRESS[writer.name][1](output));
    for (const l of unit.links) if (!text.includes(norm(l.words)) || !output.includes(l.url)) out.push([limit ? 'words at the depth limit' : `words in ${l.place}`, l]);
    return out;
  }
  // A writer whose output reads back as blocks (a portabledoc fence holds a block it cannot write as JSON) is read through them.
  const read = readBack ? asList(readBack).flatMap((b) => (isMap(b) ? linksIn(b) : [])).map((l) => ({ href: l.url, raw: l.marked ? '' : l.words, words: l.words, title: l.title })) : READ[writer.name](output);
  // A mark's form inside the link's words, or around the whole link: **[w](u)**, <b><a>w</a></b>.
  const around = (r) => r.at !== undefined && /(?:\*\*?|__?|`|<(?:strong|b|em|i|code|span)\b[^>]*>)$/.test(output.slice(0, r.at));
  for (const l of unit.links) {
    const words = norm(l.words);
    const on = read.filter((r) => sameUrl(r.href, l.url));
    // The links on its address that hold its words, or a piece of them: a writer may write a link node as one link per marked piece.
    const hit = on.filter((x) => norm(x.words).includes(words) || words.includes(norm(x.words)));
    if (!on.length && /^(mailto|tel):/i.test(l.url)) out.push([l.url.slice(0, l.url.indexOf(':')).toLowerCase(), l]);
    else if (!norm(hit.map((x) => x.words).join('')).includes(words)) out.push([limit ? 'words at the depth limit' : `words in ${l.place}`, l]);
    else if (l.marked && !hit.some((x) => norm(x.raw) !== norm(x.words) || around(x))) out.push(['marks', l]);
    else if (l.title && TITLED.includes(writer.name) && !hit.some((x) => x.title === l.title)) out.push(['title', l]);
  }
  return out;
}

test('every writer keeps each link\'s words on its address, its marks inside them, its title and its mailto: or tel: form', async () => {
  const units = await allUnits();
  const links = units.flatMap((u) => u.links);
  // No skip-pass (Z8): links of the shared cases, marks inside link words, a title, mailto: and tel:.
  assert.ok(links.length >= 25, `${links.length} links`);
  for (const [what, ok] of [['a marked link', (l) => l.marked], ['a title', (l) => l.title], ['a mailto: link', (l) => l.url.startsWith('mailto:')], ['a tel: link', (l) => l.url.startsWith('tel:')], ['a link in a table', (l) => l.place === 'table']]) {
    assert.ok(links.some(ok), `no ${what}`);
  }
  for (const w of ALL) assert.ok(Object.hasOwn(READ, w.name) || Object.hasOwn(WORDS_THEN_ADDRESS, w.name), `${w.name}: no link reader; add one to READ, or a row to WORDS_THEN_ADDRESS or UNREAD with why`);
  for (const [name, [why]] of Object.entries({ ...WORDS_THEN_ADDRESS, ...Object.fromEntries(Object.entries(UNREAD).map(([k, v]) => [k, [v]])) })) {
    assert.ok(why.trim(), `${name}: no reason`);
    assert.ok([...WRITERS, ...EXTRA].some((w) => w.name === name), `${name}: no such writer`);
  }
  const used = new Set();
  const wrong = [];
  const tally = {};
  for (const writer of ALL) {
    for (const unit of units) {
      for (const [kind, l] of lost(writer, unit)) {
        const row = EXCUSED.find(([names, k]) => names.includes(writer.name) && k === kind);
        if (row) used.add(`${writer.name} ${kind}`);
        else {
          wrong.push(`${writer.name}: ${kind}: [${l.words}](${l.url}${l.title ? ` "${l.title}"` : ''}) of ${unit.where}`);
          tally[`${writer.name}: ${kind}`] = (tally[`${writer.name}: ${kind}`] ?? 0) + 1;
        }
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 40), [], `${wrong.length} links lost: ${JSON.stringify(tally, null, 1)}`);
  for (const [, , why] of EXCUSED) assert.ok(why.trim(), 'an excused row with no reason');
  const stale = EXCUSED.flatMap(([names, kind]) => names.filter((name) => !used.has(`${name} ${kind}`)).map((name) => `${name} ${kind}`));
  assert.deepEqual(stale, [], 'excused rows no link needs: take them out');
});
