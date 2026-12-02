// Every writer keeps code byte for byte. The word test (writers-keep-words.test.mjs) reads words
// only, so a writer that turned tabs into spaces, trimmed a trailing space or ended a fence early on
// a line of backticks would pass it. Here each code, code-tabs and diff block of every shared case
// and golden, at the top of a doc or in a terminal there, and each hard case below, is written by
// every writer in the registry (scripts/lib/writers.mjs), its code taken back out of the output (a
// fence's body, a pre's text, a verbatim or lstlisting body, a code macro's CDATA, or the blocks a
// writer's output reads back as), and it must equal the source, with its language where the format
// has a place for one. Every format drops a source's last line breaks, as import does. A block
// nested in a list or a callout carries that place's indent or quote marks; the word test holds those.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { codeSource } from './blocks-prose.js';
import { LANGUAGES } from './confluence.js';
import { LISTINGS } from './latex.js';
import { fieldOf, itemOf, readField, readItem } from './read-aliases.js';
import { asList, isMap, str } from './util.js';

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
const EDITOR = ['editor export', 'editor source'];
// What a writer may write short, each row with the writers it excuses, when, and why. This list
// only shrinks: each row must excuse a block in this run, so a row a fix makes stale turns it red.
const EXCUSED = [
  [HTML, (c) => c.kind === 'diff', 'draws a diff as rows: the git header lines left out, each line\'s mark shown as its colour'],
  [EDITOR, (c, name) => name.startsWith('fixtures/aliases/') || c.old, "the synced editor reads old field names, and source mode a code block's value only as a string, its own way (editor-losses.mjs)"],
];

/** Each code a list of blocks holds, at the top or in a terminal there: { path, kind, source, lang, old }. */
function codesOf(blocks) {
  const out = [];
  const add = (b, path) => {
    if (!isMap(b)) return;
    // `old`: the code is read from an old field name, or from an inline array.
    if (b.type === 'code') {
      const value = readField(b, 'value');
      out.push({ path, kind: 'code', source: codeSource(b), lang: str(fieldOf(b, 'lang')), old: value.name !== 'value' || readField(b, 'lang').name !== 'lang' || Array.isArray(value.value) });
    }
    if (b.type === 'diff') out.push({ path, kind: 'diff', source: str(b.diff), lang: str(b.lang), old: false });
    if (b.type === 'code-tabs') {
      asList(b.tabs).forEach((t, i) => isMap(t) && out.push({ path: `${path}/tabs/${i}`, kind: 'code-tabs', source: str(itemOf(t, 'code-tabs.tabs[]', 'value')), lang: str(t.language), old: readItem(t, 'code-tabs.tabs[]', 'value').name !== 'value' }));
    }
  };
  asList(blocks).forEach((b, i) => {
    add(b, `/blocks/${i}`);
    if (!isMap(b) || b.type !== 'terminal') return;
    const children = readField(b, 'children');
    const at = out.length;
    asList(children.value).forEach((c, j) => add(c, `/blocks/${i}/children/${j}`));
    if (children.name !== 'children') for (const c of out.slice(at)) c.old = true;
  });
  return out.map((c) => ({ ...c, source: c.source.replace(/\n+$/, '') })).filter((c) => c.source.trim() !== '');
}

/** Each fenced block of Markdown at its left edge: { source, lang }, its info string's first word as lang. */
function fences(md) {
  const out = [];
  const lines = md.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const open = /^(`{3,})([^`]*)$|^(~{3,})(.*)$/.exec(lines[i]);
    if (!open) continue;
    const mark = open[1] ?? open[3];
    const close = new RegExp(`^ {0,3}${mark[0]}{${mark.length},} *$`);
    let j = i + 1;
    while (j < lines.length && !close.test(lines[j])) j++;
    out.push({ source: lines.slice(i + 1, j).join('\n').replace(/\n+$/, ''), lang: (open[2] ?? open[4]).trim().split(/\s+/)[0] });
    i = j;
  }
  return out;
}

/** Each verbatim, Verbatim or lstlisting body of LaTeX, up to the first line that ends it as TeX reads it. */
function verbatims(tex) {
  const out = [];
  const re = /\\begin\{(verbatim|Verbatim|lstlisting)\}(?:\[language=([^\]\n]*)\])?\n/g;
  for (let m; (m = re.exec(tex)); ) {
    const end = tex.indexOf(`\\end{${m[1]}}`, re.lastIndex);
    if (end < 0) break;
    out.push({ source: tex.slice(re.lastIndex, end).replace(/\n$/, ''), lang: m[2] ?? null });
    re.lastIndex = end;
  }
  return out;
}

/** Each Confluence code macro: its CDATA sections joined, and its language parameter. */
function codeMacros(xml) {
  const out = [];
  const re = /<ac:structured-macro ac:name="code">(?:<ac:parameter ac:name="language">([^<]*)<\/ac:parameter>)?<ac:plain-text-body>/g;
  for (let m; (m = re.exec(xml)); ) {
    let source = '';
    const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/y;
    cdata.lastIndex = re.lastIndex;
    for (let c; (c = cdata.exec(xml)); re.lastIndex = cdata.lastIndex) source += c[1];
    out.push({ source: source.replace(/\n+$/, ''), lang: m[1] ?? null });
  }
  return out;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const unescape = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);
/** Each code pre of the HTML, its text unescaped; a code tab's panel gives its data-lang. */
const pres = (html) =>
  [...html.matchAll(/(?:<div class="bp-code-tabs__panel" data-lang="([^"]*)">)?<pre class="bp-codeblock"[^>]*>([\s\S]*?)<\/pre>/g)].map(([, lang, body]) => ({
    source: unescape(body.replace(/<[^>]*>/g, '')).replace(/\n+$/, ''),
    lang: lang === undefined ? null : unescape(lang),
  }));

const ASCII = /^[\x09\x0a\x0d\x20-\x7e]*$/;
// XML 1.0 holds none of these characters: Confluence writes each as U+FFFD.
const NOT_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const known = (map, lang) => (Object.hasOwn(map, lang.trim().toLowerCase()) ? map[lang.trim().toLowerCase()] : null);
const fenceLang = (c) => (c.kind === 'diff' ? 'diff' : c.lang.trim().split(/\s/)[0].replace(/[^\w+#.-]/g, ''));

/** Each form's code taken from the output, and the code and language a writer owes it, by what the writer writes. */
const FORMS = {
  markdown: { found: fences, owed: (c, writer) => ({ source: c.source, lang: writer !== 'editor export' ? fenceLang(c) : c.kind === 'diff' ? 'diff' : c.kind === 'code-tabs' ? c.lang.replace(/[\s`]/g, '') : /^[^\s`]+$/.test(c.lang) ? c.lang : '' }) },
  latex: {
    found: verbatims,
    // listings when it knows the language and can read the source; verbatim has no place for one.
    owed: (c) => ({ source: c.source, lang: c.kind !== 'diff' && known(LISTINGS, c.lang) && ASCII.test(c.source) && !c.source.includes('\\end{lstlisting}') ? known(LISTINGS, c.lang) : null }),
  },
  xml: { found: codeMacros, owed: (c) => ({ source: c.source.replace(NOT_XML, '\ufffd'), lang: known(LANGUAGES, c.kind === 'diff' ? 'diff' : c.lang) ?? 'none' }) },
  // A code block's pre has no place for its language; a code tab's panel does.
  html: { found: pres, owed: (c) => ({ source: c.source, lang: c.kind === 'code-tabs' ? c.lang : null }) },
};

/** Whether `writer`'s result keeps code `c`: from the blocks it reads back as, else from its output. */
function keeps(writer, { output, readBack }, c) {
  if (readBack) return codesOf(readBack).some((r) => r.kind === c.kind && r.source === c.source && r.lang === c.lang);
  // Plain text has no fence: the code stands as whole lines of it.
  if (writer.writes === 'text') return `\n${output}`.includes(`\n${c.source}\n`);
  const form = FORMS[writer.writes];
  const owed = form.owed(c, writer.name);
  return form.found(output).some((f) => f.source === owed.source && f.lang === owed.lang);
}

const block = (b) => [b];
// What every writer gets wrong when it can: tabs, trailing spaces, a last line of spaces, fence
// lines of both kinds, each format's own closing marks, a lone CR, a long line, text past ASCII.
const HARD = {
  tabs: block({ type: 'code', lang: 'js', value: '\tif (x) {\n\t\treturn 1;\t// tab\n\t}' }),
  'trailing spaces and a last line of spaces': block({ type: 'code', lang: 'python', value: 'line one   \nline two\t \n  ' }),
  'fence lines': block({ type: 'code', lang: 'markdown', value: '```\n~~~\n````js\nx\n```' }),
  'a roff line opening with a dot': block({ type: 'code', lang: 'roff', value: '.TH TEST 1\n.SH NAME\n\\fBbold\\fR' }),
  'an XML CDATA end': block({ type: 'code', lang: 'xml', value: '<a><![CDATA[x]]></a>\n]]>' }),
  'the end of each LaTeX verbatim form but one': block({ type: 'code', lang: 'tex', value: '\\begin{verbatim}\n\\end{verbatim}\n\\end{lstlisting}' }),
  'text past ASCII ending verbatim': block({ type: 'code', lang: 'python', value: 'print("Grüße")\n\\end{verbatim}' }),
  'a lone CR': block({ type: 'code', value: 'a\rb\r\nc' }),
  'a 10,000-character line': block({ type: 'code', lang: 'text', value: `${'x'.repeat(10_000)}\ny` }),
  'code tabs': block({ type: 'code-tabs', tabs: [{ label: 'Shell', language: 'sh', value: 'echo "a\tb"  \n```' }, { label: 'Go', language: 'go', value: '\tfmt.Println(1)\n' }] }),
  diff: block({ type: 'diff', file: 'a.txt', lang: 'text', diff: '--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-\told  \n+\tnew  ' }),
};

const GOLDENS = ['code', 'code-tabs', 'diff', 'terminal'].map((t) => [`goldens/blocks/${t}.golden.json`, [JSON.parse(fs.readFileSync(new URL(`../../goldens/blocks/${t}.golden.json`, import.meta.url), 'utf8')).input]]);

test('every writer keeps each code block of every shared case, golden and hard case byte for byte, with its language', async () => {
  const shared = (await fixtureCases()).map(({ name, blocks, input }) => [name, input ?? blocks]);
  const hard = Object.entries(HARD).map(([name, blocks]) => [`hard case: ${name}`, blocks]);
  const used = new Set();
  const drops = [];
  let sharedCodes = 0;
  for (const [name, blocks] of [...shared, ...GOLDENS, ...hard]) {
    const codes = codesOf(blocks);
    if (!codes.length) continue;
    if (!name.startsWith('hard case') && !name.startsWith('goldens/')) sharedCodes += codes.length;
    for (const writer of WRITERS) {
      // The synced editor is held by the shared cases alone; its fixes land in Barkpark.
      if (name.startsWith('hard case') && EDITOR.includes(writer.name)) continue;
      // Round-trip Markdown reads each block back, seconds on the few generated cases over KEEP_BYTES.
      if (writer.name === 'round-trip Markdown' && JSON.stringify(blocks).length > KEEP_BYTES) continue;
      const result = writer.write(blocks);
      for (const c of codes) {
        if ((result.lost ?? []).some((l) => c.path === l || c.path.startsWith(`${l}/`))) continue;
        if (keeps(writer, result, c)) continue;
        const row = EXCUSED.findIndex(([writers, when]) => writers.includes(writer.name) && when(c, name));
        if (row >= 0) used.add(row);
        else drops.push(`${writer.name} changes the ${c.kind} at ${c.path} of ${name}`);
      }
    }
  }
  assert.deepEqual(drops, []);
  assert.ok(sharedCodes >= 10, `${sharedCodes} codes of shared cases`);
  assert.deepEqual(EXCUSED.filter((_, i) => !used.has(i)).map(([, , why]) => why), [], 'excused rows no block needs: take them out');
});

test('each hard case holds what it is named for, and Markdown, LaTeX and Confluence write it in a form it cannot end', () => {
  const md = WRITERS.find((w) => w.name === 'readable Markdown').write(HARD['fence lines']).output;
  assert.ok(md.startsWith('`````markdown\n'), md);
  const tex = WRITERS.find((w) => w.name === 'LaTeX');
  assert.match(tex.write(HARD['the end of each LaTeX verbatim form but one']).output, /^\\begin\{Verbatim\}\n/);
  assert.match(tex.write(HARD['trailing spaces and a last line of spaces']).output, /^\\begin\{lstlisting\}\[language=Python\]\n/);
  const xml = WRITERS.find((w) => w.name === 'Confluence').write(HARD['an XML CDATA end']).output;
  assert.ok(xml.includes(']]]]><![CDATA[>'), xml);
  assert.ok(HARD.tabs[0].value.includes('\t') && HARD['a lone CR'][0].value.includes('\rb'));
});
