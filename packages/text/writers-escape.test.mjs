// No writer lets a doc's words turn into markup. Imported and pasted text holds other formats'
// markup as words: <script>, *stars*, [x](y), \section, a line opening with . or #. Each writer
// in the registry (scripts/lib/writers.mjs), and the email writer, writes a doc whose words hold
// markup of every format, and its output, read back by that format's reader (fromMarkdown for
// Markdown, fromHtml for HTML, fromAsciiDoc for AsciiDoc, the small LaTeX, roff, wikitext, rst, Org, Jira, Typst, Textile, BBCode, Creole, SSML, MJML, reveal.js and XML readers below for those, JSON.parse for search chunks, SSML's text, a DocBook article's or a DITA topic's text, an OPML outline's attributes), gives each
// place's words as written. Each HTML and XML output holds the elements and attributes the same doc
// with plain words gives, so no word becomes an element or an attribute. The HTML writers are
// @portable-doc/react's built dist: the root test run builds it first.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WRITERS, chunkText, docbookText, opmlText, ssmlText } from '../../scripts/lib/writers.mjs';
import { fromAsciiDoc, fromHtml, fromMarkdown, toEmailHtml, toMarkdown } from './index.js';
import { inlineText } from './inline.js';

// Markup of every format, as words.
const WORDS = [
  '<script>alert(1)</script>',
  '<img src=x onerror=y>',
  '&amp;',
  '*a* _b_ `c`',
  '[d](e) ![f](g)',
  '<h> | pipes |',
  '\\section{x} $x$ % & ~',
  ']]> and -->',
].join(' ');
const LINES = ['# at a line start', '1. at a line start', '> at a line start', '. at a line start', "' at a line start", '- at a line start'].join('\n');
const NO_LIST = '1. not a list *not em*';

/**
 * The doc, its words put through `w` (the plain twin's words are letters, digits and spaces), and
 * its places: [name, index of its block, the strings it holds]. Each string is unique in the doc,
 * so finding it in the words read back finds it in its place.
 */
function hostile(w = (s) => s) {
  const t = (value, marks) => (marks ? { type: 'text', value: w(value), marks } : { type: 'text', value: w(value) });
  const places = [
    ['a paragraph', 0, [`# ${WORDS} in a paragraph`]],
    ['a heading', 1, [`# ${WORDS} in a heading`]],
    ['a list item', 2, [`1. ${WORDS} in a list item`, '> in a list item', '# in a list item', '. in a list item', "' in a list item"]],
    ['a table cell', 3, [`> ${WORDS} in a table head`, '- in a table head', '. in a table cell', "' in a table cell", '1. in a table cell', `# ${WORDS} in a table cell`]],
    ['link words', 4, [`. ${WORDS} in a link`]],
    ['an image alt', 5, [`' ${WORDS} in an image alt`]],
    ['a callout title', 6, [`1. ${WORDS} in a callout title`]],
    ['a callout', 6, [`> ${WORDS} in a callout`]],
    ['lines of a paragraph', 7, [LINES]],
    ['a paragraph that is no list', 8, [NO_LIST]],
  ];
  const [para, heading, items, cells, link, alt, title, callout, lines, noList] = places.map(([, , s]) => s);
  const blocks = [
    { type: 'paragraph', content: [t(para[0])] },
    { type: 'heading', level: 2, content: [t(heading[0])] },
    { type: 'list', ordered: false, items: items.map((s) => [t(s)]) },
    { type: 'table', head: [[t(cells[0])], [t(cells[1])]], rows: [[[t(cells[2])], [t(cells[3])]], [[t(cells[4])], [t(cells[5])]]] },
    { type: 'paragraph', content: [t(link[0], [{ type: 'link', attrs: { href: 'https://example.com/' } }])] },
    { type: 'image', src: 'https://example.com/a.png', alt: w(alt[0]) },
    { type: 'callout', tone: 'warning', title: w(title[0]), content: [t(callout[0])] },
    { type: 'paragraph', content: [t(lines[0])] },
    { type: 'paragraph', content: [t(noList[0])] },
  ];
  return { blocks, places: places.map(([name, at, strings]) => [name, at, strings.map(w)]) };
}
const plainWords = (s) => s.replace(/[^A-Za-z0-9\s]/g, '');

const flat = (s) => s.replace(/\s+/g, ' ').trim();

// Fields that hold no words of a place: a node's name, an address, a setting.
const NOT_WORDS = new Set(['type', '_type', 'id', 'href', 'src', 'tone', 'lang', 'marks', 'level', 'align']);
const INLINE = new Set(['text', 'code', 'strong', 'em', 'strikethrough', 'link', 'wikilink', 'underline', 'highlight']);
const isInline = (n) => !!n && typeof n === 'object' && INLINE.has(n.type);
/** Every word field of some blocks read back, in order, each run of inline nodes joined as written. */
function blocksText(x) {
  if (typeof x === 'string') return x;
  if (Array.isArray(x)) return x.length && x.every(isInline) ? inlineText(x) : x.map(blocksText).join(' ');
  if (!x || typeof x !== 'object') return '';
  if (isInline(x)) return inlineText(x);
  return Object.entries(x)
    .filter(([k]) => !NOT_WORDS.has(k))
    .map(([, v]) => blocksText(v))
    .join(' ');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ENTITIES[e]);

/** Confluence storage format's words: its text, an image's alt, a CDATA section's source. */
const xmlWords = (xml) =>
  decode(
    xml
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]))
      .replace(/<[^>]*\bac:alt="([^"]*)"[^>]*>/g, ' $1 ')
      .replace(/<[^>]*>/g, ' '),
  );

// A roff escape as the words it shows; any escape not named here shows as no word of the doc.
const ROFF = { '\\[rs]': '\\', '\\[dq]': '"', '\\[bu]': '•', '\\[em]': '—', '\\-': '-', '\\&': '', '\\e': '\\' };
/** A man page's words: its text lines, and the arguments of its requests (a request's name is no word). */
function roffWords(roff) {
  return roff
    .split('\n')
    .map((line) => (/^[.']/.test(line) ? line.replace(/^[.']\S*/, '').replace(/"/g, ' ') : line))
    .join('\n')
    .replace(/\\(\[[a-z]{2}\]|f\[[A-Z]*\]|f[A-Z]|.)/g, (e) => (Object.hasOwn(ROFF, e) ? ROFF[e] : /^\\f/.test(e) ? '' : '�'))
    .replace(/\t/g, ' ');
}

/**
 * Wikitext's words: a <nowiki> run as written; outside one, the markup toWikitext writes read away
 * (links and File: links as their words, tags, '' and ''' quotes, list, heading and table marks).
 * Markup a doc's words made would be read away too, and those words not found.
 */
function wikitextWords(wiki) {
  const kept = [];
  const held = wiki.replace(/<nowiki>([\s\S]*?)<\/nowiki>/g, (_, s) => `\u0000${kept.push(s) - 1}\u0000`);
  const text = held
    .replace(/\[\[File:[^|\]]*((?:\|[^\]]*)?)\]\]/g, (_, opts) => ` ${opts.split('|').filter((o) => o && o !== 'thumb').map((o) => o.replace(/^alt=/, '')).join(' ')} `)
    .replace(/\[\[[^|\]]*\|([^\]]*)\]\]|\[\[([^\]]*)\]\]|\[\S+ ([^\]]*)\]|\[(\S+)\]/g, (...m) => ` ${m.slice(1, 5).find((x) => x !== undefined)} `)
    .replace(/<[^>]*>/g, ' ')
    .replace(/'{2,}/g, '')
    .split('\n')
    .map((l) => l.replace(/^(?:\{\|.*|\|[-}])$/, '').replace(/^(?:[!|](?: style="[^"]*" \|)?|[*#:;]+|=+(?= )|-{4,})/, '').replace(/ =+$/, ''))
    .join('\n');
  return decode(text.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]));
}

/**
 * reStructuredText's words: the markup toRst writes read away (section adornments, labels,
 * directive and option names, list and table marks, ** * `` and roles around their words, a
 * link's address, footnote references), each backslash escape as its character and `\ ` as
 * nothing; an :alt: option as written. Markup a doc's words made would be read away too, and
 * those words not found.
 */
function rstWords(rst) {
  const kept = [];
  const hold = (s) => `\u0000${kept.push(s) - 1}\u0000`;
  const text = rst
    .split('\n')
    .map((l) => l.replace(/^\s*:alt: (.*)$/, (_, alt) => ` ${hold(alt)}`))
    .join('\n')
    .replace(/\\([\s\S])/g, (_, ch) => (/\s/.test(ch) ? '' : hold(ch)))
    .split('\n')
    .map((l) =>
      l
        .replace(/^\s*(?:([=\-~^"'])\1{3,}|\.\. _[^:]*:|\.\.)$/, '')
        .replace(/^\s*\.\. (?:[\w-]+::|\[#[^\]]*\])\s?/, ' ')
        .replace(/^\s*:[\w-]+:(?= |$)/, ' ')
        .replace(/^\s*(?:\* - |- |\* |#\. |\d+\. |-- )/, ' '),
    )
    .join('\n')
    .replace(/:(?:ref|doc):`([^`<]*?) ?<[^`]*>`|`([^`<]*?) ?<[^`]*>`__|:\w+:`([^`]*)`|``([^`]*)``|\*\*([^*]*)\*\*|\*([^*]*)\*/g, (...m) => hold(m.slice(1, 7).find((x) => x !== undefined)))
    .replace(/\[#[^\]]*\]_/g, '');
  let out = text;
  while (/\u0000\d+\u0000/.test(out)) out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
  return out;
}

/**
 * An Org file's words: a #+CAPTION's or #+TITLE's words and an #+ATTR_HTML's :alt; a link as its
 * words; outside them, the markup toOrg writes read away (#+ lines, heading stars, list marks and
 * boxes, table bars and rules, \vert{} as |, a \\ line break, the zero-width spaces it parts markup with).
 * Markup a doc's words made would be read away too, and those words not found.
 */
function orgWords(org) {
  return org
    .split('\n')
    .map((l) => {
      const kw = /^[ \t]*#\+(\w+):[ \t]*(.*)$/.exec(l);
      if (kw) return /^(?:TITLE|CAPTION|AUTHOR|DATE)$/.test(kw[1]) ? kw[2] : kw[1] === 'ATTR_HTML' ? (/(?:^| ):alt (.*?)(?: :width \S+)?$/.exec(kw[2])?.[1] ?? '') : '';
      if (/^[ \t]*#\+(?:BEGIN|END)_\w+/.test(l) || /^[ \t]*\|-/.test(l)) return '';
      const cells = /^[ \t]*\| (.*) \|$/.exec(l);
      return (cells ? cells[1].split(' | ').join(' ') : l.replace(/^\*+ /, '').replace(/^[ \t]*(?:-|\d+\.)(?: \[[ X]\])?(?: |$)/, '')).replace(/ \\\\$/, '');
    })
    .join('\n')
    .replace(/\[\[[^\]\n]*\]\[([^\n]*?)\]\]/g, ' $1 ')
    .replace(/\[\[[^\]\n]*\]\]/g, ' ')
    .replace(/\\vert\{\}/g, '|')
    .replace(/\u200b/g, '');
}

/**
 * Jira wiki markup's words: each backslash escape and character reference as its character, an
 * image's alt= and a panel's title= as written; outside them, the markup toJira writes read away
 * (h1. and bq. at a line start, list marks and (/) (x) boxes, macro lines, a link's address, ||
 * and | cells, the effect characters, \\ breaks, zero-width spaces). Markup a doc's words made
 * would be read away too, and those words not found.
 */
function jiraWords(jira) {
  const kept = [];
  const hold = (s) => `\u0000${kept.push(s) - 1}\u0000`;
  const text = jira
    .replace(/\\\\/g, ' ')
    .replace(/\\([{}[\]|*_\-+^~!#])/g, (_, ch) => hold(ch))
    .replace(/&#(\d+);|&amp;/g, (_, n) => hold(n ? String.fromCodePoint(Number(n)) : '&'))
    .replace(/!([^!\s|]+)(?:\|([^!]*))?!/g, (_, src, opts = '') => ` ${/(?:^|, )alt=([^,]*)/.exec(opts)?.[1] ?? ''} `)
    .replace(/^\{\w+(?::([^}]*))?\}$/gm, (_, opts = '') => (opts.startsWith('title=') ? opts.slice(6) : ''))
    .replace(/\[(?:([^|\]]*)\|)?[^\]]*\]/g, (_, words = '') => ` ${words} `)
    .split('\n')
    .map((l) => l.replace(/^(?:h[1-6]\. |bq\. |[*#-]+ (?:\((?:\/|x)\) )?)/, ''))
    .join('\n')
    .replace(/[{}|*_+^~!-]/g, ' ')
    .replace(/\u200b/g, '');
  return text.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
}

/**
 * Typst markup's words: each backslash escape as its character (a \ before a space or a line end, a
 * line break, as a space), a raw block's and a raw span's code and a string's text as written; outside
 * them, the markup toTypst writes read away (#calls, <labels>, * _ $ [ ] and heading and list marks
 * at a line start). Markup a doc's words made would be read away too, and those words not found.
 */
function typstWords(typ) {
  const kept = [];
  const hold = (s) => `\u0000${kept.push(s) - 1}\u0000`;
  const text = typ
    .replace(/^(`{3,})[^\n]*\n([\s\S]*?)\n\1$/gm, (_, fence, src) => hold(src))
    .replace(/\\(\S)|\\(?=\s)|`([^`\n]*)`|"((?:\\.|[^"\\])*)"/g, (_, ch, raw, s) => (ch !== undefined ? hold(ch) : raw !== undefined ? hold(raw) : s !== undefined ? ` ${hold(s.replace(/\\(.)/g, '$1'))} ` : ' '))
    .replace(/^[ \t]*(?:=+|[-+]|\d+\.)(?: [☐☒])?(?= |$)/gm, ' ')
    .replace(/#[\w.]*|<[\p{L}\p{N}_:.-]+>|[*_$[\]]/gu, ' ');
  return text.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
}
const TEXTILE_NAMED = { amp: '&', lt: '<', gt: '>' };
/**
 * Textile's words: an image's alt and a link's words as written; outside them, the markup toTextile
 * writes read away (h1. p. bq. bc. fnN. at a line start, list marks and ☐ ☒ boxes, |_. and | cells,
 * the effect characters and the [ ] around them, <pre> and <code> tags), then each character
 * reference read. Markup a doc's words made would be read away too, and those words not found.
 */
const textileWords = (textile) =>
  textile
    .replace(/!([^\s!(]+)(?:\(([^)]*)\))?!/g, (_, src, alt = '') => ` ${alt} `)
    .replace(/"([^"\n]*)":[^\s\]]+/g, ' $1 ')
    .replace(/<\/?(?:pre|code)\b[^>]*>/g, ' ')
    .split('\n')
    .map((l) => l.replace(/^(?:h[1-6](?:\(#[\w-]+\))?\. |p\. |bq\. |bc\. |fn\d+\. |[*#]+ (?:[☐☒] )?)/, ''))
    .join('\n')
    .replace(/\|_\. |[|*_+@[\]-]/g, ' ')
    .replace(/&(?:#(\d+)|(amp|lt|gt));/g, (_, n, e) => (n ? String.fromCodePoint(Number(n)) : TEXTILE_NAMED[e]));
/**
 * BBCode's words: the tags toBBCode writes read away (an [url=…] with its address), then the
 * zero-width space after each escaped [ taken out. A tag the doc's words made would be read away
 * too, and those words not found.
 */
/** MJML's words: an image's alt, then its text with each tag a space and each reference read, as an HTML writer's. */
const mjmlWords = (mjml) => decode(mjml.replace(/<[^>]*\balt="([^"]*)"[^>]*>/g, ' $1 ').replace(/<[^>]*>/g, ' '));

const bbcodeWords = (bb) =>
  bb
    .replace(/\[\/?(?:b|i|u|s|strike|code|url|img|list|olist|quote|size|hr|h[1-6]|table|tr|th|td|\*)(?:=[^\]\n]*)?\]/gi, ' ')
    .replace(/\u200b/g, '');

/**
 * Creole's words: a {{{ }}} span's code and each ~ escape's character as written; outside them, the
 * markup toCreole writes read away ({{src|alt}} as its alt, [[address|words]] as its words, heading,
 * list and box marks at a line start, |= and | cells, ** // __ ^^ ,, and \\ breaks). Markup a doc's
 * words made would be read away too, and those words not found.
 */
function creoleWords(cr) {
  const kept = [];
  const hold = (s) => `\u0000${kept.push(s) - 1}\u0000`;
  const text = cr
    .replace(/\{\{\{(.*?\}*)\}\}\}/g, (_, s) => hold(s))
    .replace(/~(.)/g, (_, ch) => hold(ch))
    .replace(/\{\{[^|}]*(?:\|((?:[^}]|\}(?!\}))*))?\}\}/g, (_, alt = '') => ` ${alt} `)
    .replace(/\[\[([^|\]]*)(?:\|((?:[^\]]|\](?!\]))*))?\]\]/g, (_, page, words) => ` ${words ?? page} `)
    .split('\n')
    .map((l) => l.replace(/^(?:=+ |[*#]+ (?:[☐☒] )?)/, ''))
    .join('\n')
    .replace(/\|=?|\*\*|\/\/|__|\^\^|,,|\\\\/g, ' ');
  return text.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[Number(i)]);
}

// A LaTeX command that writes one character, and the commands whose first argument (or two) is no word.
const TEX_CHARS = { textbackslash: '\\', textasciitilde: '~', textasciicircum: '^' };
const TEX_ARGS = { href: 1, begin: 1, end: 1, includegraphics: 1, setcounter: 2 };
/** A LaTeX body's words: escapes as their characters, commands and braces as no word, & and \\ as a space. */
function latexWords(tex) {
  let out = '';
  // Past the brace group at i, its own braces and escaped braces counted.
  const group = (i) => {
    if (tex[i] !== '{') return i;
    let depth = 0;
    for (let j = i; j < tex.length; j++) {
      if (tex[j] === '\\') j++;
      else if (tex[j] === '{') depth++;
      else if (tex[j] === '}' && --depth === 0) return j + 1;
    }
    return tex.length;
  };
  for (let i = 0; i < tex.length; ) {
    const c = tex[i];
    if (c === '\\') {
      const name = /^[A-Za-z]+/.exec(tex.slice(i + 1))?.[0];
      if (name === undefined) {
        const next = tex[i + 1];
        out += next === '\\' ? ' ' : '#$%&_{}'.includes(next) ? next : '�';
        i += 2;
        continue;
      }
      i += 1 + name.length;
      if (Object.hasOwn(TEX_CHARS, name)) {
        out += TEX_CHARS[name];
        if (tex.startsWith('{}', i)) i += 2;
        continue;
      }
      let skip = TEX_ARGS[name] ?? 0;
      if (name === 'begin' && tex.startsWith('{tabular}', i)) skip = 2;
      for (; skip > 0; skip--) i = group(i);
      out += ' ';
    } else if (c === '{' || c === '}') i++;
    else if (c === '%') i = tex.includes('\n', i) ? tex.indexOf('\n', i) : tex.length;
    else {
      // & parts table cells and ~ is a space; $, #, ^ and _ bare would be math or an error.
      out += c === '&' || c === '~' ? ' ' : '$#^_'.includes(c) ? '�' : c;
      i++;
    }
  }
  return out;
}

const READERS = {
  markdown: (output, readBack) => blocksText(readBack ?? fromMarkdown(output)),
  text: (output) => output,
  // Search chunks: each line parsed on its own, so a word that broke out of its JSON string fails here.
  jsonl: chunkText,
  latex: latexWords,
  xml: xmlWords,
  // DocBook: its text, tags as spaces and entities read, an image's alt its <alt> element's text.
  docbook: docbookText,
  // DITA: read as DocBook's, an image's alt its <alt> element's text.
  dita: docbookText,
  // OPML: each outline's text and _note attribute, its entities read.
  opml: opmlText,
  roff: roffWords,
  wikitext: wikitextWords,
  rst: rstWords,
  org: orgWords,
  jira: jiraWords,
  typst: typstWords,
  textile: textileWords,
  bbcode: bbcodeWords,
  creole: creoleWords,
  // SSML: its text, tags left out and references read; its table cells are lost (said as the table's size).
  ssml: ssmlText,
  mjml: mjmlWords,
  revealjs: mjmlWords,
  asciidoc: (output) => blocksText(fromAsciiDoc(output).doc.blocks),
  html: (output) => blocksText(fromHtml(output)),
};

// Writers this test cannot read back, each with why.
const UNREAD = {
  'Slack messages': 'mrkdwn has no escape for * _ ~ or `, so its words cannot be read back as written',
  'Discord messages': 'no Discord Markdown reader here: packages/text/chat.test.mjs pins its escapes',
};
// The email writer is no registry writer (its blocks are the ones a mail app shows), but it writes HTML of a doc's words.
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), { name: 'email HTML', writes: 'html', write: (blocks) => ({ output: toEmailHtml(blocks) }) }];

/** Each element of an HTML or XML output, as its name and its attributes' names, sorted. */
const elements = (markup) =>
  [...markup.matchAll(/<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g)]
    .map(([, name, attrs]) => `${name.toLowerCase()}[${[...attrs.matchAll(/([^\s"'=<>`/]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g)].map((a) => a[1].toLowerCase()).sort().join(' ')}]`)
    .sort();

// Leaks of the synced editor's export, fixed in Barkpark and taken out here by the sync, as the
// word test's editor-losses.mjs counts its losses. Its Markdown writes &amp; as written, which a
// Markdown reader shows as &; an image's alt as written, brackets dropped; and a list item or a
// callout line opening with 1. or > as written, which reads as a list or a quote.
const EDITOR_EXPORT = 'the editor export escapes & and an image alt, and guards a list item or callout line';
const KNOWN = {
  'editor export: a paragraph': EDITOR_EXPORT,
  'editor export: a heading': EDITOR_EXPORT,
  'editor export: a list item': EDITOR_EXPORT,
  'editor export: a table cell': EDITOR_EXPORT,
  'editor export: link words': EDITOR_EXPORT,
  'editor export: an image alt': EDITOR_EXPORT,
  'editor export: a callout title': EDITOR_EXPORT,
  'editor export: a callout': EDITOR_EXPORT,
};

test('every writer writes words that hold markup of every format as those words, read back by its format', () => {
  const { blocks, places } = hostile();
  const leaks = [];
  const checked = new Map();
  for (const writer of ALL) {
    const read = READERS[writer.writes];
    assert.ok(read, `${writer.name}: no reader for ${writer.writes}`);
    const { output, lost = [], readBack } = writer.write(blocks);
    const words = flat(read(output, readBack));
    for (const [name, at, strings] of places) {
      // A place the writer says it did not write is its lost list's, not a leak.
      if (lost.some((l) => l === `/blocks/${at}` || l.startsWith(`/blocks/${at}/`))) continue;
      checked.set(writer.name, (checked.get(writer.name) ?? 0) + 1);
      const missing = strings.filter((s) => !words.includes(flat(s)));
      if (missing.length) leaks.push(`${writer.name}: ${name}`);
    }
  }
  // No skip-pass: each writer checked most of the places.
  assert.deepEqual(ALL.filter((w) => !((checked.get(w.name) ?? 0) >= places.length - 1)).map((w) => w.name), [], 'writers that checked too few places');
  assert.deepEqual(leaks, Object.keys(KNOWN), 'a new leak is a bug to fix; a fixed one takes its row out of KNOWN');
});

test('no HTML or XML writer writes an element or an attribute the doc did not ask for', () => {
  const hostileDoc = hostile().blocks;
  const plainDoc = hostile(plainWords).blocks;
  let seen = 0;
  for (const writer of ALL.filter((w) => w.writes === 'html' || w.writes === 'xml' || w.writes === 'docbook' || w.writes === 'dita' || w.writes === 'opml' || w.writes === 'ssml' || w.writes === 'mjml' || w.writes === 'revealjs')) {
    const { output } = writer.write(hostileDoc);
    const { output: plain } = writer.write(plainDoc);
    assert.deepEqual(elements(output), elements(plain), `${writer.name}: elements the words made`);
    const made = elements(output);
    assert.ok(made.length > 10, `${writer.name}: ${made.length} elements`);
    assert.deepEqual(made.filter((e) => /^(?:script|h)\[|[[ ]on\w*[ \]]/.test(e)), [], `${writer.name}: a script, an <h> or an on* attribute`);
    // The doc's one image is the only <img>, and its src is the doc's.
    if (writer.writes === 'html') assert.deepEqual([...output.matchAll(/<img\b[^>]*?\bsrc="([^"]*)"/g)].map((m) => m[1]), ['https://example.com/a.png'], `${writer.name}: images`);
    seen++;
  }
  assert.equal(seen, 11, 'the HTML writers, the email writer, Confluence, DocBook, DITA, OPML, SSML, MJML and reveal.js');
});

test('readable Markdown of a paragraph "1. not a list *not em*" imports back as that paragraph', () => {
  const back = fromMarkdown(toMarkdown([{ type: 'paragraph', content: [{ type: 'text', value: NO_LIST }] }]));
  assert.equal(back.length, 1);
  assert.equal(back[0].type, 'paragraph');
  assert.equal(inlineText(back[0].content), NO_LIST);
});

test('an HTML table cell holding Markdown reads back as its words, its tags and a bare address as before', () => {
  const [table] = fromHtml('<table><tr><th>*a* _b_ `c`</th><th>[d](e) ![f](g) ~~s~~ snake_case</th></tr><tr><td><b>bold</b> \\* https://example.com/a_b</td><td>&amp;amp;</td></tr></table>');
  assert.equal(table.type, 'table');
  assert.deepEqual(table.head.map((c) => inlineText(c)), ['*a* _b_ `c`', '[d](e) ![f](g) ~~s~~ snake_case']);
  const [cell, entity] = table.rows[0];
  assert.deepEqual(cell[0], { type: 'strong', children: [{ type: 'text', value: 'bold' }] });
  assert.equal(inlineText(cell), 'bold \\* https://example.com/a_b');
  assert.deepEqual(cell.find((n) => n.type === 'link')?.href, 'https://example.com/a_b');
  assert.equal(inlineText(entity), '&amp;');
});
