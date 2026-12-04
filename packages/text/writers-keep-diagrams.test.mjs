// Every writer keeps a diagram's Mermaid source byte for byte and its caption after it. Each diagram
// in the shared cases (fixtures/), the goldens and the cases below is written alone by every writer
// in the registry (scripts/lib/writers.mjs) and by toMarkdown's flavors; the source is read back out
// of the output as code is read (a fence's body, a <pre>'s text, a literal block, a CDATA section)
// and must equal the source, its line breaks kept, in the format's diagram form where it has one
// (```mermaid in Markdown, [mermaid] in AsciiDoc, <pre class="mermaid"> in HTML) or as code with the
// language mermaid where the format names a language. The word test passes a writer that joins a
// source's lines into one paragraph, so the diagram no longer parses as Mermaid; this one does not.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, chunkText } from '../../scripts/lib/writers.mjs';
import { MARKDOWN_FLAVORS, toMarkdown } from './index.js';
import { isMap, str } from './util.js';

// toMarkdown's flavors: GitHub, GitLab, Notion and the rest; no registry writer of their own.
const FLAVORS = MARKDOWN_FLAVORS.map((f) => ({ name: `${f.label} Markdown`, writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks, f.options) }) }));
const AS_TEXT = 'writes the source as a paragraph, its lines joined or broken by markup, so it no longer parses as Mermaid; the source belongs in its code block with the language mermaid';
// What a writer may lose of a diagram, each with why: [writer, 'source' | 'form' | 'caption', why].
// 'source': no code block holds the source byte for byte. 'form': it does, but not as the format's
// diagram form or with the language mermaid. Dropping a diagram's words is never excused. This
// list only shrinks: each row must excuse a case in this run.
const EXCUSED = [
  ...['LaTeX', 'Confluence', 'man page', 'wikitext', 'reStructuredText', 'Org', 'DocBook', 'Jira', 'Typst', 'DITA', 'Textile', 'BBCode', 'MJML', 'reveal.js', 'Slack messages', 'Discord messages'].map((w) => [w, 'source', `${w} ${AS_TEXT}`]),
];
// Writers this test does not read for code, each with why; every writer is still held to the words.
const UNREAD = {
  SSML: 'speech says the source as sentences; there is no code to read: packages/text/ssml.test.mjs pins it',
  OPML: "an outline is one line of words: a diagram is an outline of its source's and caption's plain text, joined",
};
// The formats with a place for a code block's language: a diagram there must name mermaid.
const NAMES_LANGUAGE = ['markdown', 'html', 'xml', 'docbook', 'dita', 'org', 'asciidoc', 'wikitext', 'textile', 'rst', 'typst', 'mjml', 'revealjs', 'gemtext', 'discord'];

const trimEnds = (s) => s.replace(/\n+$/, '');
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => s.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([\da-f]+));/gi, (_, e, d, x) => (e ? ENTITY[e] : String.fromCodePoint(d ? Number(d) : parseInt(x, 16))));
const words = (s) => str(s).match(/[\p{L}\p{N}]+/gu) ?? [];
/** Whether `want`'s words stand in `have`'s, in order, other words between them allowed. */
const within = (want, have) => {
  let at = 0;
  for (const w of have) if (w === want[at]) at++;
  return at === want.length;
};

/** Each code block a pattern finds, in order: { source, lang, after (the output after it) }. */
const pattern = (re, decode = (s) => s, lang = (g) => g.lang ?? null) => (output) =>
  [...output.matchAll(re)].map((m) => ({ source: decode(m.groups.body ?? m.groups.alt ?? '', m.groups.ind ?? ''), lang: lang(m.groups), after: output.slice(m.index + m[0].length) }));
const dedent = (body, ind) => (ind ? body.split('\n').map((l) => (l.startsWith(ind) ? l.slice(ind.length) : l)).join('\n') : body);
const fence = pattern(/^(?<ind>[ \t]*)(?<f>`{3,}|~{3,})(?<lang>[^`\n]*)\n(?<body>[\s\S]*?)\n\k<ind>\k<f>[ \t]*$/gm, dedent, (g) => g.lang.trim().split(/\s/)[0]);
// A fence inside a longer one (MyST's ````{note} directive round its blocks) is read too.
const fences = (output) => fence(output).flatMap((g) => [g, ...fences(g.source)]);
// A Markdown callout's lines open with > : read its blocks as they stand inside it.
const markdown = (output) => fences(output.replace(/^(?:> ?)+/gm, ''));
const tagged = (re) => pattern(re, (s) => unescape(s.replace(/<[^>]*>/g, '')));
/** Plain text marks no code: the source stands as whole lines, at one indent. */
const plain = (output, want) => {
  const lines = output.split('\n');
  const w = trimEnds(want).split('\n');
  for (let j = 0; j < lines.length; j++) {
    const ind = lines[j].endsWith(w[0]) ? lines[j].slice(0, lines[j].length - w[0].length) : null;
    if (ind === null || ind.trim() !== '' || !w.every((l, k) => lines[j + k] === ind + l)) continue;
    return [{ source: trimEnds(want), lang: null, after: lines.slice(j + w.length).join('\n') }];
  }
  return [];
};

/** Gemtext: each preformatted block between ``` toggle lines, its alt text the language; a block holding ``` has each line led by a space, taken off. */
function gemtext(output) {
  const lines = output.split('\n');
  const out = [];
  let open = null;
  lines.forEach((line, i) => {
    if (!line.startsWith('```')) {
      if (open) open.lines.push(line);
    } else if (!open) open = { lang: line.slice(3).trim().split(/\s/)[0] || null, lines: [] };
    else {
      const held = open.lines.some((l) => l.includes('```'));
      out.push({ source: (held ? open.lines.map((l) => l.slice(1)) : open.lines).join('\n'), lang: open.lang, after: lines.slice(i + 1).join('\n') });
      open = null;
    }
  });
  return out;
}

const READERS = {
  gemtext,
  markdown,
  typst: fences,
  discord: fences,
  slack: (output) => fences(output).map((g) => ({ ...g, source: unescape(g.source) })),
  text: plain,
  jsonl: (output, want) => plain(chunkText(output), want),
  html: tagged(/<pre\b(?:[^>]*\bclass="(?<lang>mermaid)")?[^>]*>(?<body>[\s\S]*?)<\/pre>/g),
  mjml: tagged(/<pre\b[^>]*>(?:<code class="language-(?<lang>[^"]*)"[^>]*>)?(?<body>[\s\S]*?)<\/pre>/g),
  revealjs: tagged(/<pre\b[^>]*>(?:<code class="language-(?<lang>[^"]*)"[^>]*>)?(?<body>[\s\S]*?)<\/pre>/g),
  latex: pattern(/\\begin\{(verbatim|lstlisting)\}(?:\[[^\]\n]*\])?\n(?<body>[\s\S]*?)\n\\end\{\1\}/g),
  // A code macro's CDATA, its language parameter; a macro named for Mermaid is the diagram form.
  xml: pattern(
    /<ac:structured-macro ac:name="(?<name>[^"]*)"[^>]*>(?<inner>(?:(?!<ac:structured-macro\b)[\s\S])*?)<ac:plain-text-body>(?<body>[\s\S]*?)<\/ac:plain-text-body>/g,
    (s) => [...s.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)].map((m) => m[1]).join(''),
    (g) => (/mermaid/i.test(g.name) ? 'mermaid' : (/<ac:parameter ac:name="language">([^<]*)</.exec(g.inner)?.[1] ?? null)),
  ),
  roff: pattern(/^\.nf\n(?<body>[\s\S]*?)\n\.fi$/gm, (s) => s.split('\n').map((l) => l.replace(/^\\&/, '').replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\'))).join('\n')),
  docbook: tagged(/<programlisting(?: language="(?<lang>[^"]*)")?>(?<body>[\s\S]*?)<\/programlisting>/g),
  dita: tagged(/<codeblock(?: outputclass="language-(?<lang>[^"]*)")?>(?<body>[\s\S]*?)<\/codeblock>/g),
  org: pattern(/^(?<ind>[ \t]*)#\+BEGIN_(?:SRC (?<lang>\S+)|EXAMPLE)\n(?<body>[\s\S]*?)\n\k<ind>#\+END_(?:SRC|EXAMPLE)$/gm, (s, ind) => dedent(s, ind).replace(/^([ \t]*),(,*(?:\*|#\+))/gm, '$1$2')),
  // [mermaid] over .... is Asciidoctor Diagram's form; [source,lang] over ---- is code.
  asciidoc: pattern(/^(?:\[(?:source,(?<lang>[^\]\n]*)|(?<style>mermaid))\]\n)?(?<d>-{4,}|\.{4,})\n(?<body>[\s\S]*?)\n\k<d>$/gm, undefined, (g) => g.style ?? g.lang ?? null),
  wikitext: pattern(/<syntaxhighlight(?: lang="(?<lang>[^"]*)")?>\n(?<body>[\s\S]*?)\n<\/syntaxhighlight>/g),
  jira: pattern(/\{(?:code(?::(?<lang>[\w+#-]+))?|noformat)\}\n(?<body>[\s\S]*?)\n\{(?:code|noformat)\}/g),
  textile: pattern(/<pre><code class="(?<lang>[^"]*)">(?<body>[\s\S]*?)<\/code><\/pre>|^bc\. (?<alt>.*)$/gm, unescape),
  bbcode: pattern(/\[code\](?<body>[\s\S]*?)\[\/code\]/g, (s) => s.replace(/\[\u200b(?=\/code)/gi, '[')),
  // .. code-block:: mermaid, or sphinxcontrib-mermaid's .. mermaid:: directive.
  rst: pattern(/^(?<ind>[ \t]*)\.\. (?:code-block:: (?<lang>\S+)|(?<style>mermaid)::)\n\n(?<body>(?:\k<ind> {3}.*(?:\n|$)|\n(?=\k<ind> {3}))*)/gm, (s, ind) => trimEnds(dedent(s, ind).replace(/^ {3}/gm, '')), (g) => g.style ?? g.lang ?? null),
};

/** Every diagram block in `x`, at any depth, as [path, block]. */
function diagramsIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => diagramsIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (x.type === 'diagram') out.push([path, x]);
    else for (const [key, value] of Object.entries(x)) diagramsIn(value, `${path}/${key}`, out);
  }
  return out;
}

/** What a writer loses of a case's diagram: a Set of 'dropped', 'source', 'form' and 'caption'. */
function losses(writer, { blocks, source, caption }) {
  const { output, readBack } = writer.write(blocks);
  const lost = new Set();
  if (!within(words(source), words(unescape(writer.writes === 'jsonl' ? chunkText(output) : output)))) lost.add('dropped');
  if (readBack) {
    const back = diagramsIn(readBack).map(([, b]) => b);
    if (!back.some((b) => str(b.source) === source)) lost.add('source');
    if (caption.trim() && !back.some((b) => str(b.caption) === caption)) lost.add('caption');
    return lost;
  }
  if (Object.hasOwn(UNREAD, writer.name)) return lost;
  const kept = READERS[writer.writes](output, source).find((g) => trimEnds(g.source) === trimEnds(source));
  if (!kept) lost.add('source');
  else if (NAMES_LANGUAGE.includes(writer.writes) && str(kept.lang).toLowerCase() !== 'mermaid') lost.add('form');
  if (!within(words(caption), words(unescape(kept ? kept.after : output)))) lost.add('caption');
  return lost;
}

const diagram = (source, caption) => ({ type: 'diagram', source, ...(caption === undefined ? {} : { caption }) });
const HAND = {
  // First, so a ``` that ended the fence early would leave the rest of the source outside it.
  'a source holding ``` and <script>': diagram('graph LR\n  A["```"] --> B["</script><script>alert(1)</script>"]\n```\n  B --> C', 'Fences & </pre> tags'),
  'a multi-line flowchart': diagram('flowchart TD\n    Start([Start]) --> Check{Ready?}\n    Check -- yes --> Ship[Ship it]\n    Check -- no --> Fix[Fix it]\n    Fix --> Check', 'The release loop'),
  'a sequence diagram with --> and quotes': diagram("sequenceDiagram\n    participant A as \"Alice's app\"\n    A->>B: \"hello\" & 'hi'\n    B-->>A: ok --> done", 'Who says what'),
  'a diagram with no caption': diagram('pie title Pets\n    "Dogs" : 386\n    "Cats" : 85'),
  'a diagram inside a callout': { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'How it flows' }], slots: { body: [diagram('graph TD\n  A --> B\n  B --> C', 'Inside the note')] } },
};

/** Every diagram case: the shared cases' and goldens' diagrams alone, then this test's, each once. */
async function cases() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  const seen = new Set();
  const out = [];
  for (const [doc, blocks] of docs) {
    for (const [path, b] of diagramsIn(blocks)) {
      const block = diagram(str(b.source), str(b.caption));
      const key = JSON.stringify(block);
      if (block.source.trim() === '' || seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${path} of ${doc}`, blocks: [block], source: block.source, caption: block.caption });
    }
  }
  for (const [name, block] of Object.entries(HAND)) {
    const [[, d]] = diagramsIn(block);
    out.push({ where: `this test: ${name}`, blocks: [block], source: d.source, caption: str(d.caption) });
  }
  return out;
}

test("every writer keeps each diagram's Mermaid source byte for byte in its diagram form or a mermaid code block, and its caption after it, or a listed row excuses it", async () => {
  const all = await cases();
  assert.ok(all.length > Object.keys(HAND).length, `${all.length} diagram cases: the shared cases hold none`);
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  for (const row of EXCUSED) assert.ok(row.length === 3 && ['source', 'form', 'caption'].includes(row[1]) && str(row[2]).trim().length > 20, `EXCUSED ${row[0]} ${row[1]} needs a reason`);
  const used = new Set();
  const wrong = [];
  // No writer draws a diagram by running Mermaid or fetching a renderer: a fetch fails the run.
  const fetched = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url) => {
    fetched.push(String(url));
    return Promise.reject(new Error('no fetch'));
  };
  try {
    for (const writer of [...WRITERS, ...FLAVORS]) {
      assert.ok(writer.write([]).readBack || Object.hasOwn(UNREAD, writer.name) || READERS[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
      for (const c of all) {
        for (const what of losses(writer, c)) {
          const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
          if (row) used.add(row);
          else wrong.push(`${writer.name} loses the ${what} of the diagram at ${c.where}`);
        }
      }
    }
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(fetched, [], 'a writer fetched while writing a diagram');
  assert.deepEqual(wrong, [], `${wrong.length} diagrams lost`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no case needs: take them out');
});

test('a ``` or </script> in a diagram stays inside its block: Markdown fences it longer, HTML escapes it, AsciiDoc writes [mermaid]', () => {
  const ticks = HAND['a source holding ``` and <script>'];
  const md = toMarkdown([ticks]);
  assert.deepEqual(markdown(md).map((g) => [g.source, g.lang]), [[ticks.source, 'mermaid']]);
  assert.match(md, /^`{4,}mermaid$/m);
  for (const writer of WRITERS.filter((w) => w.writes === 'html')) {
    const { output } = writer.write([ticks]);
    assert.doesNotMatch(output, /<script|<\/script/i, `${writer.name} writes a raw script tag`);
    assert.deepEqual(READERS.html(output).map((g) => [g.source, g.lang]), [[ticks.source, 'mermaid']], writer.name);
  }
  const adoc = WRITERS.find((w) => w.name === 'AsciiDoc').write([HAND['a multi-line flowchart']]).output;
  assert.match(adoc, /^\[mermaid\]\n\.{4}\nflowchart TD\n {4}Start/m);
  assert.match(adoc, /^\.{4}\n\nThe release loop$/m);
});
