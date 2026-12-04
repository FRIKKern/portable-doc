// SPDX-License-Identifier: Apache-2.0
// Every notice every importer emits has a code from the one table (notice-codes.js), so a script
// can rely on a code: each importer reads its samples below, the shared docs its writer writes
// (fixtures and goldens, as importers-lint.test.mjs reads them) and the import fuzz's seeds, whole
// and on a small budget. The README's "Import notices" table is the one written from it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fuzzSeeds, randomHtml, randomMarkdown } from './import-fuzz.mjs';
import { goldenBlocks } from './golden-reads.mjs';
import { NOTICE_CODES, NOTICE_CODES_END, NOTICE_CODES_START, noticeCode, noticeCodesMarkdown } from './notice-codes.js';
import {
  IMPORT_WORK, fromAsciiDoc, fromBBCode, fromConfluence, fromDocBook, fromJira, fromLatex, fromOpml, fromOrg, fromOutliner, fromPlainText, fromQuarto, fromRst, fromRtf, fromWikitext, readHtml, readMarkdown, readMdx,
  toAsciiDoc, toBBCode, toConfluence, toDocBook, toEmailHtml, toJira, toLatex, toMarkdown, toOpml, toOrg, toRst, toWikitext,
} from './index.js';

const SMALL = { ...IMPORT_WORK, budget: 50, lineBytes: 40 };
const deep = (open, close, n, inner = 'x') => `${open.repeat(n)}${inner}${close.repeat(n)}`;
const md = (doc) => toMarkdown(doc);

// Each importer: how it reads a text (with limits or none), its writer, and samples that draw its notices.
const IMPORTERS = {
  markdown: {
    read: (s, l) => readMarkdown(s, l),
    write: md,
    samples: [
      ['# T', '', '```portabledoc', 'not json', '```', '', '<!-- note -->', '', '{{< youtube x >}}', '', '<iframe src="https://example.com/v"></iframe>', '', 'See [@knuth].', '', 'Text {#a}', '', 'More {#a}', ''].join('\n'),
      ['{% raw %}x{% endraw %}', '', '::: {.odd}', 'inside', ':::', '', '```{include} other.md', '```', '', '```{toctree}', 'a', '```', '', '```{foo}', 'x', '```', ''].join('\n'),
      '<table><tr><td colspan="2">a</td></tr><tr><td>b</td><td>c</td></tr></table>\n\n<table><tr><td><table><tr><td>x</td></tr></table></td></tr></table>\n',
      `${deep('> ', '', 40, 'deep')}\n\n${'a '.repeat(80)}\n`,
    ],
  },
  mdx: { read: (s, l) => readMdx(s, l), write: md, samples: ['import X from "x"\nexport const y = 1\n\n<Widget a={1}>hi</Widget>\n\nTwo is {1 + 1}.\n'] },
  quarto: { read: (s, l) => fromQuarto(s, l), write: md, samples: ['---\ntitle: T\nformat: html\n---\n\n```{python}\n#| echo: false\nprint(1)\n```\n'] },
  html: {
    read: (s, l) => readHtml(s, l ? { limits: l } : undefined),
    write: (doc) => toEmailHtml(doc),
    samples: [
      '<html><body><nav>menu</nav><article><h4>A</h4><p></p><p>&nbsp;</p><h4>A</h4><p>one</p><table><tr><td rowspan="2">x</td></tr></table></article><footer>f</footer></body></html>',
      '<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta name="Generator" content="Microsoft Word 15"></head><body><p class="MsoNormal">x</p></body></html>',
      deep('<div>', '</div>', 80),
    ],
  },
  org: { read: (s, l) => fromOrg(s, l), write: (doc) => toOrg(doc), samples: ['#+TITLE: T\n#+INCLUDE: "x.org"\n#+STARTUP: show\n* H\n:PROPERTIES:\n:ID: 1\n:END:\n#+BEGIN_FOO\nx\n#+END_FOO\n- [-] half\n'] },
  latex: { read: (s, l) => fromLatex(s, l), write: (doc) => toLatex(doc), samples: [`Before \\cite{k}.\n\\input{ch}\n\n\\begin{foo}x\\end{foo}\n\n${deep('\\begin{quote}', '\\end{quote}', 40)}\n`] },
  confluence: {
    read: (s, l) => fromConfluence(s, l),
    write: (doc) => toConfluence(doc),
    samples: [`<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">X-1</ac:parameter></ac:structured-macro>\n<ac:image><ri:attachment ri:filename="a.png"/></ac:image>\n${deep('<div>', '</div>', 80)}`],
  },
  asciidoc: { read: (s, l) => fromAsciiDoc(s, l), write: (doc) => toAsciiDoc(doc), samples: ['= T\n\nifdef::x[]\nhi\nendif::[]\n\ninclude::x.adoc[]\n\n[foo]\n--\nx\n--\n'] },
  rst: { read: (s, l) => fromRst(s, l), write: (doc) => toRst(doc), samples: ['T\n=\n\n.. foo:: bar\n\n   body\n\n.. include:: x.rst\n\n:role:`x`\n'] },
  wikitext: { read: (s, l) => fromWikitext(s, l), write: (doc) => toWikitext(doc), samples: ['== T ==\n\nHi {{Infobox|a|b=c}} there.\n'] },
  outliner: { read: (s, l) => fromOutliner(s, l), write: md, samples: ['- a\n  id:: 64a0e1b2-0000-4000-8000-000000000001\n  foo:: bar\n- see ((64a0e1b2-0000-4000-8000-000000000009))\n'] },
  opml: {
    read: (s, l) => fromOpml(s, l),
    write: (doc) => toOpml(doc),
    samples: [`<opml version="2.0"><head><title>T</title></head><body>${deep('<outline text="x">', '</outline>', 30, '<outline text="leaf"/>')}</body></opml>`],
  },
  docbook: {
    read: (s, l) => fromDocBook(s, l),
    write: (doc) => toDocBook(doc),
    samples: [
      `<!DOCTYPE article><article xmlns="http://docbook.org/ns/docbook"><para>&foo; <gadget>w</gadget></para><mediaobject><imageobject><imagedata fileref="/etc/x.png"/></imageobject></mediaobject>${deep('<section><title>s</title>', '</section>', 40, '<para>x</para>')}</article>`,
    ],
  },
  text: { read: (s, l) => fromPlainText(s, l), write: md, samples: ['Title\n\n- one\n- two\n\nSome words here.\n'] },
  rtf: { read: (s, l) => fromRtf(s, l), write: md, samples: ['{\\rtf1 {\\pict\\pngblip 00}{\\object 00}Some {\\b words}.\\par}'] },
  bbcode: { read: (s, l) => fromBBCode(s, l), write: (doc) => toBBCode(doc), samples: ['[b]T[/b]\n\nSome [color=red]red[/color] and [font=x]other[/font] words.\n'] },
  jira: { read: (s, l) => fromJira(s, l), write: (doc) => toJira(doc), samples: ['h1. T\n\nSee {toc} and {jira:X-1}.\n'] },
};

// Random texts each importer that says it never throws takes (import-fuzz.mjs), from a small run of the fuzz's seeds.
const SEEDS = fuzzSeeds({ FUZZ_COUNT: '60' });
const FUZZ = { markdown: randomMarkdown, mdx: randomMarkdown, quarto: randomMarkdown, outliner: randomMarkdown, text: randomMarkdown, latex: randomMarkdown, html: randomHtml, confluence: randomHtml, opml: randomHtml, docbook: randomHtml };

// The shared docs: the writers' pinned outputs and the goldens of the block types every writer here writes.
const FIXTURES = ['writers', 'headings'].flatMap((dir) => {
  const at = new URL(`../../fixtures/${dir}/`, import.meta.url);
  return fs.readdirSync(at).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(new URL(f, at), 'utf8')));
});
const TYPES = new Set(['heading', 'paragraph', 'list', 'table', 'code', 'blockquote', 'callout', 'divider', 'image']);
const DOCS = [...FIXTURES.map((f) => ({ blocks: f.blocks })), { blocks: goldenBlocks(TYPES).map((g) => g.block) }];

/** One line per notice whose code is not in the table, naming the importer, the code and the input. */
function strays(importer, notices, input = '') {
  return notices.filter((n) => !noticeCode(n.code)).map((n) => `${importer} emits ${JSON.stringify(n.code)}, not in notice-codes.js${input ? ` (${input})` : ''}`);
}

test('the table has one row per code, each with a meaning and the importers that may emit it', () => {
  const codes = NOTICE_CODES.map((r) => r.code);
  assert.equal(new Set(codes).size, codes.length, 'a code is listed twice');
  for (const r of NOTICE_CODES) {
    assert.match(r.code, /^[a-z]+(_[a-z]+)+$/, r.code);
    assert.ok(r.meaning.length > 10, r.code);
    assert.ok(r.importers.length > 0, r.code);
    for (const name of r.importers) assert.ok(Object.hasOwn(IMPORTERS, name), `${r.code} names ${name}, which is not an importer`);
  }
});

test('every notice every importer emits on its samples, its writer\'s docs and the fuzz seeds has a code in the table', () => {
  const failures = [];
  for (const [name, imp] of Object.entries(IMPORTERS)) {
    const inputs = [...imp.samples.map((s, i) => [`sample ${i}`, s]), ...DOCS.map((doc, i) => [`shared doc ${i}`, imp.write(doc)])];
    if (FUZZ[name]) for (const seed of SEEDS) inputs.push([`seed ${seed}`, FUZZ[name](seed)]);
    let seen = 0;
    for (const [label, text] of inputs) {
      for (const limits of [undefined, SMALL]) {
        const { notices } = imp.read(text, limits);
        seen += notices.length;
        for (const line of strays(name, notices, `${label}${limits ? ', small budget' : ''}`)) failures.push(line);
      }
    }
    // No skip-pass: an importer that gave no notice at all checked nothing.
    assert.ok(seen > 0, `${name} emitted no notice on ${inputs.length} inputs`);
  }
  assert.deepEqual(failures, []);
});

test('an importer emitting a code not in the table fails, naming the importer and the code', () => {
  assert.deepEqual(strays('latex', [{ code: 'import_work_spent' }, { code: 'latex_made_up' }], 'sample 0'), ['latex emits "latex_made_up", not in notice-codes.js (sample 0)']);
  assert.deepEqual(strays('org', [{ code: 'include_not_followed', importer: 'org' }]), []);
});

test('the merged codes name their importer', () => {
  const codes = (notices) => notices.filter((n) => n.importer).map((n) => [n.code, n.importer]);
  assert.deepEqual(codes(fromLatex('\\input{ch}\n').notices), [['include_not_followed', 'latex']]);
  assert.deepEqual(codes(fromOrg('#+INCLUDE: "x.org"\n').notices), [['include_not_followed', 'org']]);
  assert.deepEqual(codes(readMarkdown('```{include} x.md\n```\n').notices), [['include_not_followed', 'myst']]);
  assert.deepEqual(codes(fromConfluence('<ac:structured-macro ac:name="jira"></ac:structured-macro>').notices), [['markup_kept_as_text', 'confluence']]);
});

test('the README\'s import notices table is the one written from notice-codes.js', () => {
  const readme = fs.readFileSync(new URL('README.md', import.meta.url), 'utf8');
  const from = readme.indexOf(NOTICE_CODES_START);
  const to = readme.indexOf(NOTICE_CODES_END);
  assert.ok(from >= 0 && to > from, 'README.md has no notice-codes markers, start first');
  assert.equal(readme.slice(from, to + NOTICE_CODES_END.length), noticeCodesMarkdown(), 'README.md\'s import notices table is stale: write noticeCodesMarkdown() between its markers');
});
