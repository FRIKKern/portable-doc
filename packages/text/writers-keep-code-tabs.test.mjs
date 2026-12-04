// Every writer keeps a code-tabs block's tabs: each tab's label, then its code byte for byte, then
// the next tab, in order, and the tab's language where the format has a place for one. Each
// code-tabs block in the shared cases (fixtures/), the goldens and the cases below is written by
// every writer in the registry (scripts/lib/writers.mjs) and by toMarkdown's Docusaurus (MDX) and
// MkDocs flavors; each tab's code is read back out of the output as the code test
// (writers-keep-code.test.mjs) reads code, and the text between it and the tab before must show
// the tab's label. Formats with tabs of their own (HTML, MDX, MkDocs) must write tabs. The word
// test passes a writer that drops the labels, so near-identical code blocks follow each other with
// nothing saying which is which; the code test passes one that merges two tabs; this one does not.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, chunkText } from '../../scripts/lib/writers.mjs';
import { toMarkdown } from './index.js';
import { itemOf } from './read-aliases.js';
import { asList, isMap, str } from './util.js';

// The Markdown flavors that write tabs as tabs; no registry writer of their own.
const FLAVORS = [
  { name: 'Docusaurus Markdown (MDX)', writes: 'mdx', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'docusaurus' }) }) },
  { name: 'MkDocs Markdown', writes: 'mkdocs', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'mkdocs' }) }) },
];
// What a writer may lose of a code-tabs block, each with why: [writer, 'label' | 'code' |
// 'language' | 'apart' | 'tabs', why]. 'apart': the tabs read back are not one code each, in
// order (two merged, or one dropped). 'tabs': a format with tabs writes none. This list only
// shrinks: each row must excuse a case in this run.
const EXCUSED = [
  ['Confluence', 'tabs', 'Confluence has no tabs macro of its own (tabs come from marketplace apps): each tab is its label in bold over a code macro'],
  ['AsciiDoc', 'tabs', "Asciidoctor's [tabs] comes from the asciidoctor-tabs extension, which a reader may not have: each tab is its label in bold over a [source] block"],
  ['editor source', 'apart', "the synced editor's source mode writes a list item's text only, not the blocks under it (packages/editor, decision 0012): Barkpark writes it, so it is fixed there first"],
];
// Writers this test does not read, each with why.
const UNREAD = {
  SSML: 'speech says each label, then the code as its language and size, not its source: packages/text/ssml.test.mjs pins it',
  OPML: "an outline is one line of words: a code-tabs block is an outline of its labels' and code's plain text, joined; the word test holds its words",
  'Slack messages': "no chat reader here: Slack's mrkdwn turns a ``` in code into ʼʼʼ; packages/text/chat.test.mjs pins its code",
  'Discord messages': 'no chat reader here: packages/text/chat.test.mjs pins its code (a fence, closed and reopened between messages, never cut)',
};
// The formats that write a tab's language as written (in lower case at most).
const NAMES_LANGUAGE = ['markdown', 'mdx', 'mkdocs', 'typst', 'html', 'docbook', 'dita', 'org', 'asciidoc', 'wikitext', 'textile', 'rst'];
// The formats whose tabs are their own: a writer of one writes them, not labelled code.
const HAS_TABS = { html: /role="tablist"/, mdx: /<Tabs>[\s\S]*<TabItem\b/, mkdocs: /^[ \t]*=== "/m, xml: /ac:name="(?:ui-)?tabs?"/, asciidoc: /^\[tabs\]$/m };
const MARKUP = ['xml', 'docbook', 'dita', 'mjml', 'revealjs'];

const trimEnds = (s) => s.replace(/\n+$/, '');
const words = (s) => (str(s).match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
const fenceLang = (lang) => str(lang).trim().split(/\s/)[0].replace(/[^\w+#.-]/g, '').toLowerCase();
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#13': '\r' };
const unescape = (s) => s.replace(/&(amp|lt|gt|quot|apos|#39|#13);/g, (_, e) => ENTITY[e]);
const dedent = (body, ind) => (ind ? body.split('\n').map((l) => (l.startsWith(ind) ? l.slice(ind.length) : l)).join('\n') : body);

/** Each code a pattern finds, in order: { before (the output since the code before), source, lang }. */
const pattern = (re, decode = (s) => s) => (output) => {
  const out = [];
  let from = 0;
  for (const m of output.matchAll(re)) {
    const g = m.groups;
    out.push({ before: output.slice(from, m.index), source: decode(dedent(g.body ?? g.alt ?? '', g.ind ?? '')), lang: g.lang ?? null });
    from = m.index + m[0].length;
  }
  return out;
};
const fences = pattern(/^(?<ind>[ \t]*)(?<f>`{3,}|~{3,})(?<lang>[^`\n]*)\n(?<body>[\s\S]*?)\n\k<ind>\k<f>[ \t]*$/gm);
const tagged = (tag, attr) => pattern(new RegExp(`<${tag}(?: ${attr}="(?<lang>[^"]*)")?>(?<body>[\\s\\S]*?)</${tag}>`, 'g'), unescape);
const roffText = (body) => body.split('\n').map((l) => l.replace(/^\\&/, '').replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\'))).join('\n');

/** Plain text marks no code: each source stands as whole lines, at one indent, after the one before. */
function plain(output, tabs) {
  const lines = output.split('\n');
  const out = [];
  let at = 0;
  for (const t of tabs) {
    const want = trimEnds(t.value).split('\n');
    for (let j = at; j < lines.length; j++) {
      const ind = lines[j].endsWith(want[0]) ? lines[j].slice(0, lines[j].length - want[0].length) : null;
      if (ind === null || ind.trim() !== '' || !want.every((w, k) => lines[j + k] === ind + w || (w === '' && lines[j + k]?.trim() === ''))) continue;
      out.push({ before: lines.slice(at, j).join('\n'), source: trimEnds(t.value), lang: null });
      at = j + want.length;
      break;
    }
  }
  return out;
}

/** Gemtext: each preformatted block between ``` toggle lines, the lines since the block before as what precedes it; a block holding ``` has each line led by a space, taken off. */
function gemtextBlocks(output) {
  const out = [];
  let before = [];
  let open = null;
  for (const line of output.split('\n')) {
    if (!line.startsWith('```')) (open ? open.lines : before).push(line);
    else if (!open) open = { lang: line.slice(3).trim().split(/\s/)[0] || null, lines: [] };
    else {
      const held = open.lines.some((l) => l.includes('```'));
      out.push({ before: before.join('\n'), source: (held ? open.lines.map((l) => l.slice(1)) : open.lines).join('\n'), lang: open.lang });
      before = [];
      open = null;
    }
  }
  return out;
}

/** HTML's tabs: each tab button's label and its panel's code and data-lang, in order. */
function htmlTabs(output) {
  const labels = [...output.matchAll(/<button\b[^>]*role="tab"[^>]*>([\s\S]*?)<\/button>/g)].map((m) => unescape(m[1].replace(/<[^>]*>/g, '')));
  const panels = [...output.matchAll(/<div class="bp-code-tabs__panel"(?: data-lang="([^"]*)")?><pre\b[^>]*>([\s\S]*?)<\/pre>/g)];
  return panels.map((m, i) => ({ before: labels.length === panels.length ? labels[i] : '', source: unescape(m[2].replace(/<[^>]*>/g, '')), lang: m[1] === undefined ? null : unescape(m[1]) }));
}

const READERS = {
  markdown: fences,
  mdx: fences,
  mkdocs: fences,
  typst: fences,
  text: plain,
  jsonl: (output, tabs) => plain(chunkText(output), tabs),
  html: htmlTabs,
  latex: pattern(/\\begin\{(verbatim|lstlisting)\}(?:\[[^\]\n]*\])?\n(?<body>[\s\S]*?)\n\\end\{\1\}/g),
  xml: pattern(/<ac:plain-text-body>(?<body>[\s\S]*?)<\/ac:plain-text-body>/g, (s) => [...s.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)].map((m) => m[1]).join('')),
  roff: pattern(/^\.nf\n(?<body>[\s\S]*?)\n\.fi$/gm, roffText),
  docbook: tagged('programlisting', 'language'),
  dita: pattern(/<codeblock(?: outputclass="language-(?<lang>[^"]*)")?>(?<body>[\s\S]*?)<\/codeblock>/g, unescape),
  mjml: pattern(/<pre\b[^>]*>(?<body>[\s\S]*?)<\/pre>/g, (s) => unescape(s.replace(/<[^>]*>/g, ''))),
  revealjs: pattern(/<pre\b[^>]*>(?<body>[\s\S]*?)<\/pre>/g, (s) => unescape(s.replace(/<[^>]*>/g, ''))),
  org: pattern(/^(?<ind>[ \t]*)#\+BEGIN_(?:SRC (?<lang>\S+)|EXAMPLE)\n(?<body>[\s\S]*?)\n\k<ind>#\+END_(?:SRC|EXAMPLE)$/gm, (s) => s.replace(/^([ \t]*),(,*(?:\*|#\+))/gm, '$1$2')),
  asciidoc: pattern(/^(?:\[source,(?<lang>[^\]\n]*)\]\n)?(?<d>-{4,})\n(?<body>[\s\S]*?)\n\k<d>$/gm),
  wikitext: pattern(/<syntaxhighlight(?: lang="(?<lang>[^"]*)")?>\n(?<body>[\s\S]*?)\n<\/syntaxhighlight>/g),
  jira: pattern(/\{(?:code(?::[\w+#-]+)?|noformat)\}\n(?<body>[\s\S]*?)\n\{(?:code|noformat)\}/g),
  textile: pattern(/<pre><code class="(?<lang>[^"]*)">(?<body>[\s\S]*?)<\/code><\/pre>|^bc\. (?<alt>.*)$/gm),
  bbcode: pattern(/\[code\](?<body>[\s\S]*?)\[\/code\]/g, (s) => s.replace(/\[\u200b(?=\/code)/gi, '[')),
  gemtext: gemtextBlocks,
  rst: pattern(/^(?<ind>[ \t]*)\.\. code-block:: (?<lang>\S+)\n\n(?<body>(?:\k<ind> {3}.*(?:\n|$)|\n(?=\k<ind> {3}))*)/gm, (s) => trimEnds(s.replace(/^ {3}/gm, ''))),
};

/** Each code-tabs block's tabs, as a code-tabs block read back holds them. */
const tabsOf = (b) => asList(b.tabs).filter(isMap).map((t) => ({ label: str(t.label), language: str(t.language), value: str(itemOf(t, 'code-tabs.tabs[]', 'value')) }));
function codeTabsIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => codeTabsIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (x.type === 'code-tabs') out.push([path, x]);
    else for (const [key, value] of Object.entries(x)) codeTabsIn(value, `${path}/${key}`, out);
  }
  return out;
}

/** What a writer loses of a case's tabs: a Set of what the EXCUSED rows name. */
function losses(writer, { block, tabs }) {
  const { output, readBack } = writer.write([block]);
  const lost = new Set();
  if (HAS_TABS[writer.writes] && !HAS_TABS[writer.writes].test(output)) lost.add('tabs');
  const back = readBack ? codeTabsIn(readBack) : [];
  const got = back.length
    ? back.flatMap(([, b]) => tabsOf(b)).map((t) => ({ before: t.label, source: t.value, lang: t.language }))
    : READERS[writer.writes](output, tabs).map((g) => (MARKUP.includes(writer.writes) ? { ...g, before: unescape(g.before.replace(/<[^>]*>/g, ' ')) } : g));
  if (got.length !== tabs.length) return lost.add('apart');
  tabs.forEach((t, i) => {
    if (words(t.label) && !` ${words(got[i].before)} `.includes(` ${words(t.label)} `)) lost.add('label');
    if (trimEnds(got[i].source) !== trimEnds(t.value)) lost.add('code');
    else if (fenceLang(t.language) && (back.length || NAMES_LANGUAGE.includes(writer.writes)) && fenceLang(got[i].lang) !== fenceLang(t.language)) lost.add('language');
  });
  return lost;
}

const tab = (label, language, value) => ({ label, language, value });
const codeTabs = (...tabs) => ({ type: 'code-tabs', tabs });
const HAND = {
  'three tabs with the same language': codeTabs(tab('npm', 'sh', 'npm install portable-doc'), tab('pnpm', 'sh', 'pnpm add portable-doc'), tab('yarn', 'sh', 'yarn add portable-doc')),
  'a tab with no label': codeTabs(tab('', 'js', 'one()'), tab('Second', 'js', 'two()')),
  // First, so a ``` that ended its fence would swallow the next tab's label.
  'a tab whose code holds ``` and tabs': codeTabs(tab('Shell', 'sh', 'echo "```"\n```\n\tindented\t'), tab('Go', 'go', 'func main() {\n\tfmt.Println("hi")\n}')),
  'code tabs inside a list item': {
    type: 'list',
    ordered: false,
    items: [{ content: [{ type: 'text', value: 'Install it' }], children: [codeTabs(tab('macOS', 'sh', 'brew install pd'), tab('Linux', 'sh', 'apt install pd'))] }],
  },
};

/** Every code-tabs case: the shared cases' and goldens' blocks alone, then this test's, each once. */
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
    for (const [path, b] of codeTabsIn(blocks)) {
      const tabs = tabsOf(b).filter((t) => t.value.trim() !== '');
      const block = codeTabs(...tabs);
      const key = JSON.stringify(block);
      if (!tabs.length || seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${path} of ${doc}`, block, tabs });
    }
  }
  for (const [name, block] of Object.entries(HAND)) out.push({ where: `this test: ${name}`, block, tabs: codeTabsIn(block).flatMap(([, b]) => tabsOf(b)) });
  return out;
}

test("every writer shows each code tab's label before its code, in order, keeps the code byte for byte and its language where its format has one, or a listed row excuses it", async () => {
  const all = await cases();
  assert.ok(all.length > Object.keys(HAND).length, `${all.length} code-tabs cases: the shared cases hold none`);
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  for (const row of EXCUSED) assert.ok(row.length === 3 && str(row[2]).trim().length > 20, `EXCUSED ${row[0]} ${row[1]} needs a reason`);
  const used = new Set();
  const wrong = [];
  for (const writer of [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...FLAVORS]) {
    assert.ok(writer.write([]).readBack || READERS[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    for (const c of all) {
      for (const what of losses(writer, c)) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses the ${what} of the code tabs at ${c.where}`);
      }
    }
  }
  assert.deepEqual(wrong, [], `${wrong.length} code tabs lost`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no case needs: take them out');
});

test('a ``` line inside a tab does not end its Markdown fence, and MDX writes each tab as a <TabItem> with its label', () => {
  const ticks = HAND['a tab whose code holds ``` and tabs'];
  const md = WRITERS.find((w) => w.name === 'readable Markdown').write([ticks]).output;
  assert.match(md, /^````sh\necho "```"\n```\n\tindented\t\n````$/m);
  assert.deepEqual(fences(md).map((g) => g.source), ticks.tabs.map((t) => t.value));
  const mdx = FLAVORS[0].write([HAND['three tabs with the same language']]).output;
  assert.deepEqual([...mdx.matchAll(/<TabItem\b[^>]*\blabel="([^"]*)"/g)].map((m) => m[1]), ['npm', 'pnpm', 'yarn']);
});
