// Every writer keeps a code block's source byte for byte, and its language where the format has a
// place for one. The word test (writers-keep-words.test.mjs) reads words, so a writer that turns a
// tab into spaces, trims a trailing space or breaks a fence on a line of ``` passes it; this one
// reads the code back out of each output: a Markdown fence's body, an HTML <pre>'s text unescaped,
// a verbatim or lstlisting body as LaTeX ends it, a code macro's CDATA, a roff example's lines
// unescaped, or the blocks a writer's output reads back as. Each code, code tab, terminal and diff
// block in the shared cases (fixtures/) and the goldens is written alone, by each writer in the
// registry (scripts/lib/writers.mjs), as are the hard cases below. A code block's last newlines
// are its end, not its source: every writer ends it at its last line.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { codeSource } from './blocks-prose.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { asList, isMap, str } from './util.js';

const kept = (s) => s.replace(/\n+$/, '');
const ascii = (s) => /^[\x09\x0a\x0d\x20-\x7e]*$/.test(s);
const holds = (s, name) => s.includes(`\\end{${name}}`);

// A block's one source and its language, by type. A unit is one of these blocks holding one source.
const codeOf = (b) => ({ source: codeSource(b), lang: str(fieldOf(b, 'lang')) });
const SOURCES = {
  code: codeOf,
  'code-tabs': (b) => {
    const tab = asList(b.tabs).find(isMap);
    return { source: tab ? str(itemOf(tab, 'code-tabs.tabs[]', 'value')) : '', lang: str(tab?.language) };
  },
  diff: (b) => ({ source: str(b.diff), lang: 'diff' }),
  terminal: (b) => {
    const child = asList(fieldOf(b, 'children')).find((k) => isMap(k) && k.type === 'code');
    return child ? codeOf(child) : { source: '', lang: '' };
  },
};

/** The units a block gives: a code or diff block itself, each tab of code tabs, each code block of a terminal. */
function unitsOf(b) {
  if (b.type === 'code-tabs') return asList(b.tabs).filter(isMap).map((tab) => ({ ...b, tabs: [tab] }));
  if (b.type === 'terminal') {
    const rest = Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'children' && k !== 'blocks'));
    return asList(fieldOf(b, 'children')).filter((k) => isMap(k) && k.type === 'code').map((k) => ({ ...rest, children: [k] }));
  }
  return [b];
}

/** Every unit anywhere in `x`, as [where, block]. */
function collect(x, where, out) {
  if (Array.isArray(x)) for (const y of x) collect(y, where, out);
  else if (isMap(x)) {
    if (Object.hasOwn(SOURCES, x.type)) for (const u of unitsOf(x)) out.push([where, u]);
    for (const v of Object.values(x)) collect(v, where, out);
  }
  return out;
}

// What a reader of each format cannot be trusted to keep: tabs, trailing spaces, a closing fence,
// a roff request, a CDATA end, a LaTeX environment's end, a lone CR, a long line.
const HARD = [
  ['tabs', { type: 'code', lang: 'go', value: 'func main() {\n\tif ok {\n\t\treturn\t// done\n\t}\n}' }],
  ['trailing spaces and a last line of spaces', { type: 'code', lang: 'python', value: 'x = 1   \ny = 2\t\n  ' }],
  ['blank first lines and indentation', { type: 'code', value: '\n\n    indented\n  less\n' }],
  ['a line of ``` and of ~~~', { type: 'code', lang: 'md', value: 'before\n```\n~~~\n````js\nafter ``` and `` and `' }],
  ['roff requests', { type: 'code', lang: 'sh', value: '.TH NOT A HEADER\n\'quoted request\n.fi\n\\fBbold\\fR --flag -x\n\\&.kept' }],
  ['a CDATA end', { type: 'code', lang: 'xml', value: '<![CDATA[x]]>\n]]>]]>\n<a href="?a=1&amp;b">&lt;</a>' }],
  ['\\end{verbatim}', { type: 'code', value: '\\begin{verbatim}\nx\n\\end{verbatim}\nafter' }],
  ['\\end{lstlisting} in a language listings knows', { type: 'code', lang: 'python', value: "s = r'\\end{lstlisting}'" }],
  ['both LaTeX ends', { type: 'code', value: '\\end{verbatim} and \\end{lstlisting}' }],
  ['a lone CR', { type: 'code', lang: 'text', value: 'a\rb\r\nc' }],
  ['a control character', { type: 'code', value: 'bell\x07 and form\x0cfeed' }],
  ['a 10,000-character line', { type: 'code', lang: 'js', value: `const s = '${'0123456789'.repeat(1000)}';` }],
  ['code tabs', { type: 'code-tabs', tabs: [{ label: 'Shell', language: 'bash', value: 'echo "```"\n\tindented  ' }, { label: 'Python', language: 'python', value: 'print(1)\t# tab  ' }] }],
  ['a diff', { type: 'diff', file: 'a.txt', lang: 'text', diff: 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old \n+\tnew  ' }],
  ['a terminal', { type: 'terminal', title: 'Run', children: [{ type: 'code', lang: 'sh', value: '$ ls -a\n.\t..  ' }] }],
];

/* ── the code in each output ── */

/** Each fenced block of Markdown, as CommonMark closes it: { source, lang }. */
function fences(md) {
  const lines = md.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (!open || (open[1][0] === '`' && open[2].includes('`'))) continue;
    const close = new RegExp(`^ {0,3}\\${open[1][0]}{${open[1].length},}[ \\t]*$`);
    let j = i + 1;
    while (j < lines.length && !close.test(lines[j])) j++;
    out.push({ source: j < lines.length ? lines.slice(i + 1, j).join('\n') : null, lang: open[2].trim().split(/\s+/)[0] });
    i = j;
  }
  return out;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** Each code <pre>'s text, its marks taken off and its entities read; a code tab's language. */
const pres = (html) =>
  [...html.matchAll(/(?:<div class="bp-code-tabs__panel" data-lang="([^"]*)">)?<pre class="bp-codeblock"[^>]*>([\s\S]*?)<\/pre>/g)].map((m) => ({
    source: m[2].replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]),
    lang: m[1],
  }));

/** Each verbatim or lstlisting body as TeX reads it: up to the first \end of its environment. */
function listings(tex) {
  const out = [];
  for (const m of tex.matchAll(/\\begin\{(verbatim|lstlisting)\}(\[[^\]\n]*\])?\n/g)) {
    const from = m.index + m[0].length;
    const end = tex.indexOf(`\\end{${m[1]}}`, from);
    const body = end === -1 ? '' : tex.slice(from, end);
    out.push({ source: body.endsWith('\n') ? body.slice(0, -1) : null, lang: /^\[language=([^\]]*)\]$/.exec(m[2] ?? '')?.[1] ?? '' });
  }
  return out;
}

/** Each code macro's CDATA, its sections joined, and its language. */
function macros(xml) {
  const out = [];
  for (const m of xml.matchAll(/<ac:structured-macro ac:name="code">(?:<ac:parameter ac:name="language">([^<]*)<\/ac:parameter>)?<ac:plain-text-body>/g)) {
    let at = m.index + m[0].length;
    let text = '';
    while (xml.startsWith('<![CDATA[', at)) {
      const end = xml.indexOf(']]>', at + 9);
      if (end === -1) break;
      text += xml.slice(at + 9, end);
      at = end + 3;
    }
    out.push({ source: xml.startsWith('</ac:plain-text-body>', at) ? text : null, lang: m[1] ?? '' });
  }
  return out;
}

/** Each .EX/.nf example's lines, unescaped, up to the first request line, which must be .fi. */
function examples(roff) {
  const lines = roff.split('\n');
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] !== '.nf' || lines[i - 1] !== '.EX') continue;
    let j = i + 1;
    while (j < lines.length && !/^[.']/.test(lines[j])) j++;
    const body = lines.slice(i + 1, j).map((l) => l.replace(/^\\&/, '').replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\')));
    out.push({ source: lines[j] === '.fi' ? body.join('\n') : null, lang: null });
    i = j;
  }
  return out;
}

/** Plain text has no markup: the source's lines stand whole in it. */
const textLines = (text, want) => (`\n${text}`.includes(`\n${kept(want.source)}\n`) ? [{ source: want.source, lang: null }] : []);

const PIECES = { markdown: fences, html: pres, latex: listings, xml: macros, roff: examples, text: textLines };

// The language each format has a place for, or null. LaTeX: lstlisting's, for a language listings
// knows and a source it can hold; Confluence: the code macro's, as it names the language. Only the
// names this test spells out are checked.
const LISTINGS = { python: 'Python', py: 'Python', bash: 'bash', sh: 'sh', shell: 'bash', xml: 'XML', sql: 'SQL', java: 'Java', go: 'Go', c: 'C', ruby: 'Ruby', rb: 'Ruby', tex: 'TeX', latex: 'TeX' };
const CONFLUENCE = { python: 'python', py: 'python', bash: 'bash', sh: 'bash', shell: 'bash', zsh: 'bash', xml: 'xml', html: 'xml', js: 'javascript', javascript: 'javascript', diff: 'diff', sql: 'sql', yaml: 'yaml', yml: 'yaml', java: 'java', ruby: 'ruby', rb: 'ruby', css: 'css' };
const word = (lang) => (/^[\w+#.-]+$/.test(lang.trim()) ? lang.trim() : null);
const PLACE = {
  markdown: (want) => word(want.lang),
  // A code tab's data-lang, its language as written.
  html: (want, block) => (block.type !== 'diff' && /^[\w+#.-]+$/.test(want.lang) ? want.lang : null),
  latex: (want) => {
    const body = kept(want.source);
    return (ascii(body) && !holds(body, 'lstlisting') && LISTINGS[want.lang.trim().toLowerCase()]) || null;
  },
  xml: (want) => CONFLUENCE[want.lang.trim().toLowerCase()] ?? null,
  roff: () => null,
  text: () => null,
};

/** The first node of `type` in `x`, depth first. */
function nodeOf(x, type) {
  if (Array.isArray(x)) {
    for (const y of x) {
      const found = nodeOf(y, type);
      if (found) return found;
    }
  } else if (isMap(x)) {
    if (x.type === type) return x;
    for (const v of Object.values(x)) {
      const found = nodeOf(v, type);
      if (found) return found;
    }
  }
  return null;
}

/* ── what is excused ── */

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
// XML 1.0's characters (confluence.js NOT_XML): a control character, U+FFFE, U+FFFF or a lone surrogate is none.
const NOT_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
// Each row: the writers, what they miss (the source or the language), of which units, and why.
// This list only shrinks: each row must excuse a miss in this run, so a fixed one turns the test red.
const EXCUSED = [
  [HTML, 'source', (block) => block.type === 'diff', "draws a diff as rows: + and - become colour, a +++ line the file's name, ---, diff --git and index lines nothing. Barkpark's renderer is the source (Z9)"],
  [HTML, 'language', (block) => block.type === 'code' || block.type === 'terminal', "writes no language on a code block's <pre>. Barkpark's renderer is the source (Z9)"],
  [['LaTeX'], 'source', (_, want) => holds(want.source, 'verbatim') && (holds(want.source, 'lstlisting') || !ascii(want.source)), 'no environment the preamble loads can hold it: a space keeps each \\end {verbatim} from ending verbatim early'],
  [['Confluence'], 'source', (_, want) => NOT_XML.test(want.source), 'XML 1.0 cannot hold the character: it is written as U+FFFD'],
];
// The editor's writers are Barkpark's, synced here (decision 0012): what they miss is reported
// below the test, and fixed there.
const SYNCED = ['editor export', 'editor source'];
// Round-trip Markdown reads each unit back, which takes seconds over KEEP_BYTES.
const SLOW = ['round-trip Markdown'];

/** Where `writer` writes `block`'s source and language: [] when it keeps both, null when it lists the block as lost, else what it missed. */
function misses(writer, block, want) {
  let written;
  try {
    written = writer.write([block]);
  } catch (e) {
    return [['source', `throws ${e.message}`]];
  }
  const { output, lost = [], readBack } = written;
  // The writer says it did not write it.
  if (lost.length) return null;
  if (readBack) {
    const node = nodeOf(readBack, block.type);
    const back = node && SOURCES[block.type](node);
    if (!back || kept(back.source) !== kept(want.source)) return [['source', `reads back as ${JSON.stringify(back?.source)?.slice(0, 80)}`]];
    return back.lang === want.lang ? [] : [['language', `reads back as ${JSON.stringify(back.lang)}`]];
  }
  const pieces = PIECES[writer.writes](output, want);
  const piece = pieces.find((p) => p.source !== null && kept(p.source) === kept(want.source));
  if (!piece) return [['source', `writes ${JSON.stringify(pieces.map((p) => p.source?.slice(0, 80) ?? 'a block that ends early'))}`]];
  const place = PLACE[writer.writes](want, block);
  return place === null || piece.lang === place ? [] : [['language', `writes ${JSON.stringify(piece.lang)} for ${place}`]];
}

async function units() {
  const shared = (await fixtureCases()).flatMap(({ name, blocks, input }) => collect(input ?? blocks, name, []));
  const dir = new URL('../../goldens/blocks/', import.meta.url);
  const goldens = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.golden.json'))
    .sort()
    .flatMap((f) => collect(JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')).input, `goldens/blocks/${f}`, []));
  const hard = HARD.flatMap(([name, block]) => collect(block, `hard case: ${name}`, []));
  const seen = new Set();
  const all = [...hard, ...shared, ...goldens].filter(([, block]) => {
    const key = JSON.stringify(block);
    if (seen.has(key) || SOURCES[block.type](block).source.trim() === '') return false;
    return seen.add(key);
  });
  return { all, shared: shared.length, goldens: goldens.length };
}

test("every writer keeps each code block's source byte for byte, and its language where its format has a place for it", async (t) => {
  const { all, shared, goldens } = await units();
  assert.ok(shared >= 3, `${shared} code blocks in the shared cases`);
  assert.ok(goldens >= 4, `${goldens} code blocks in the goldens`);
  const failed = [];
  const synced = [];
  const used = new Set();
  let checked = 0;
  for (const [where, block] of all) {
    const want = SOURCES[block.type](block);
    for (const writer of WRITERS) {
      if (SLOW.includes(writer.name) && JSON.stringify(block).length > KEEP_BYTES) continue;
      checked++;
      const missed = misses(writer, block, want);
      if (missed === null) {
        t.diagnostic(`${writer.name} lists ${block.type} in ${where} as lost`);
        continue;
      }
      for (const [what, how] of missed) {
        const line = `${writer.name}: the ${what} of ${block.type} in ${where}: ${how}`;
        if (SYNCED.includes(writer.name)) {
          synced.push(line);
          continue;
        }
        const row = EXCUSED.find(([writers, miss, when]) => writers.includes(writer.name) && miss === what && when(block, want));
        if (row) used.add(row);
        else failed.push(line);
      }
    }
  }
  for (const line of synced) t.diagnostic(line);
  assert.deepEqual(failed, []);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([writers, what, , why]) => `${writers.join(', ')} ${what}: ${why}`), [], 'excused rows no unit needs: take them out');
  assert.ok(checked >= HARD.length * WRITERS.length, `${checked} writes`);
});

test('the hard cases are code blocks each writer writes', () => {
  for (const [name, block] of HARD) assert.ok(SOURCES[block.type](block).source.trim() !== '', name);
  assert.deepEqual(new Set(HARD.map(([, b]) => b.type)), new Set(Object.keys(SOURCES)));
});
