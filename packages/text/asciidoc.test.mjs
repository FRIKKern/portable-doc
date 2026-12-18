import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { goldenBlocks } from './golden-reads.mjs';
import { fromAsciiDoc, toAsciiDoc } from './index.js';
import { inlineText } from './inline.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const linkTo = (href) => [{ type: 'link', attrs: { href } }];
const CODE = 'print("a")\n----\nprint("b")';

const DOC = {
  title: 'Release guide',
  meta: { lang: 'en', author: 'Ada Lovelace', date: '2026-12-01' },
  blocks: [
    { type: 'heading', level: 1, id: 'install', content: [t('Install')] },
    p(t('Run it '), t('now', ['bold']), t(' or '), t('later', ['italic']), t(', see '), t('the site', linkTo('https://example.com/docs')), t(' and '), t('setup', linkTo('#setup')), t('.[1]')),
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    { type: 'list', items: [{ content: [t('Back up')], children: [{ type: 'list', ordered: true, items: [[t('Copy')], [t('Check')]] }] }, [t('Upgrade')]] },
    { type: 'list', task: true, items: [{ content: [t('Done')], checked: true }, { content: [t('Next')] }] },
    { type: 'code', lang: 'python', value: `${CODE}\n` },
    { type: 'table', head: [[t('Name')], { content: [t('Count')], align: 'right' }], rows: [[[t('a|b')], [t('7')]]] },
    { type: 'callout', tone: 'warning', title: 'Mind', content: [t('Back up '), t('first', ['bold']), t('.')] },
    { type: 'footnote', notes: [{ text: 'See the [notes].' }] },
  ],
};

const WANT = [
  '= Release guide\n:lang: en\n:author: Ada Lovelace\n:revdate: 2026-12-01',
  '[[install]]\n== Install',
  'Run it *now* or _later_, see link:https://example.com/docs[the site] and <<setup,setup>>.footnote:fn-1[See the [notes\\].]',
  '[[setup]]\n=== Setup',
  '* Back up\n.. Copy\n.. Check\n* Upgrade',
  '//-',
  '* [x] Done\n* [ ] Next',
  `[source,python]\n-----\n${CODE}\n-----`,
  '[cols="1,>1",options="header"]\n|===\n|Name |Count\n|a\\|b |7\n|===',
  '.Mind\n[WARNING]\n====\nBack up *first*.\n====',
].join('\n\n');

test('a doc with a title, two heading levels with ids, a nested list, a python code block holding ----, a table with a head row, a warning callout with a title and a footnote writes AsciiDoc', () => {
  assert.equal(toAsciiDoc(DOC), `${WANT}\n`);
});

test('the AsciiDoc reads back as the same title, language and block types, the code as written', () => {
  const { doc } = fromAsciiDoc(toAsciiDoc(DOC));
  assert.deepEqual([doc.title, doc.meta.lang], ['Release guide', 'en']);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'list', 'list', 'code', 'table', 'callout']);
  assert.deepEqual([doc.blocks[0].id, doc.blocks[2].id], ['install', 'setup']);
  assert.equal(doc.blocks[3].items[0].children[0].ordered, true);
  assert.deepEqual([doc.blocks[5].value, doc.blocks[5].lang], [CODE, 'python']);
  assert.deepEqual([doc.blocks[7].tone, doc.blocks[7].title], ['warning', 'Mind']);
});

test('text AsciiDoc would read as markup keeps its words: a backslash where a mark, macro or reference could open, {empty} at a line start', () => {
  assert.equal(toAsciiDoc([p(t('*not bold* and snake_case, a {name} and https://x.org[y]'))]), '\\*not bold* and snake_case, a \\{name} and \\https://x.org[y]\n');
  assert.equal(toAsciiDoc([p(t('* not a list\n. not a list\nNOTE: not a callout'))]), '{empty}* not a list +\n{empty}. not a list +\n{empty}NOTE: not a callout\n');
  const words = '*a* _b_ `c` {x} <<y>> [[z]] a:: b';
  assert.equal(inlineText(fromAsciiDoc(toAsciiDoc([p(t(words))])).doc.blocks[0].content), words);
});

test('a mark inside a word is doubled, inline code is literal, an equation is stem, and a cell ending like a cell spec is kept', () => {
  assert.equal(toAsciiDoc([p(t('un'), t('real', ['bold']), t('ly'))]), 'un**real**ly\n');
  assert.equal(toAsciiDoc([p(t('a+b', ['code']), t(' and '), t('c', ['code']))]), '`pass:c[a+b]` and `++c++`\n');
  assert.equal(toAsciiDoc([{ type: 'equation', tex: 'E = mc^2', display: true }, { type: 'equation', tex: 'x_{[i]}' }]), ':stem: latexmath\n\n[stem]\n++++\nE = mc^2\n++++\n\nstem:[x_{[i\\]}]\n');
  assert.equal(toAsciiDoc([{ type: 'table', rows: [[[t('Plan a')], [t('x')]]] }]), '[cols="1,1"]\n|===\n|Plan a{empty} |x\n|===\n');
});

// The block types AsciiDoc carries, and the type each reads back as.
const READS_AS = { heading: 'heading', paragraph: 'paragraph', ingress: 'paragraph', eyebrow: 'paragraph', list: 'list', code: 'code', table: 'table', callout: 'callout', divider: 'divider', image: 'image', blockquote: 'blockquote', pullquote: 'blockquote', equation: 'paragraph' };

test('every golden of a block type AsciiDoc carries, written as AsciiDoc, reads back with fromAsciiDoc as that block type', () => {
  const found = goldenBlocks(new Set(Object.keys(READS_AS)));
  // No skip-pass (Z8): a golden of each type.
  assert.deepEqual(Object.keys(READS_AS).filter((type) => !found.some(({ block }) => block.type === type)), [], 'a type with no golden');
  const wrong = found.filter(({ block }) => JSON.stringify(fromAsciiDoc(toAsciiDoc([block])).doc.blocks.map((b) => b.type)) !== JSON.stringify([READS_AS[block.type]]));
  assert.deepEqual(wrong.map(({ file }) => file), []);
});

test('render --format asciidoc prints the doc as AsciiDoc', () => {
  const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-asciidoc-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify({ title: 'Guide', blocks: [{ type: 'heading', level: 1, content: [t('Guide')] }, p(t('Use *this*'))] }));
  const r = spawnSync(process.execPath, [bin, 'render', file, '--format', 'asciidoc'], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '= Guide\n\n== Guide\n\nUse \\*this*\n');
});

test('a code block or an equation holding include::, ifdef::, ifndef::, ifeval:: or endif:: lines writes no live preprocessor line, each kept with the backslash Asciidoctor drops', () => {
  const LINES = ['include::/etc/passwd[]', 'ifdef::env-github[]', 'ifndef::x[]', 'ifeval::[{a} == 1]', 'endif::[]', 'include::/etc/passwd[lines=1..2]  ', 'include::a b.txt[]\r', 'endif::x[]\t'];
  const src = LINES.join('\n');
  const doc = [
    { type: 'code', lang: 'sh', value: src },
    { type: 'code', value: `x\n${src}\n` },
    { type: 'equation', tex: src, display: true },
    { type: 'equation', tex: src, display: false },
    { type: 'code-tabs', tabs: [{ label: 'a', value: src }] },
    { type: 'diff', diff: src },
    { type: 'mystery', text: src },
    p(t(src)),
    p(t('include::a b.txt[]')),
    { type: 'heading', level: 2, content: [t('x')] },
  ];
  const out = toAsciiDoc({ title: 'include::t[]', blocks: doc });
  // A line Asciidoctor reads as a directive: one ending in ] once its end space is cut.
  const live = out.split('\n').filter((l) => /^(include|ifdef|ifndef|ifeval|endif)::.*\]$/.test(l.replace(/\s+$/, '')));
  assert.deepEqual(live, []);
  // Asciidoctor drops the backslash before a directive it escapes, so the shown text is the doc's.
  assert.equal(out.split('\n').filter((l) => l.startsWith('\\include::/etc/passwd[]')).length, 5);
  assert.equal(out.split('\n').filter((l) => l === '\\include::a b.txt[]').length, 1);
  // Lines Asciidoctor would not read as a directive are left as they are.
  const plain = toAsciiDoc([{ type: 'code', value: ' include::x[]\ninclude::x\ninclude::[]\nincludes::x[]' }]);
  assert.match(plain, /^ include::x\[\]\ninclude::x\ninclude::\[\]\nincludes::x\[\]$/m);
});

test('a directive line holding \\r, U+2028, U+2029, U+0085, U+00A0 or U+3000 is escaped too, as Asciidoctor\'s Ruby patterns read it (the review\'s cases, checked with Asciidoctor 2.0.26)', () => {
  const S = 'include::/tmp/rv1179/secret.txt';
  const lines = [`${S}[\r]`, `${S}[\u2028]`, `${S}[\u2029]`, `${S}[\u0085]`, 'ifndef::a\u00a0b[]', 'ifdef::x\u3000y[]', `${S}\u00a0[]`];
  for (const line of lines) {
    for (const block of [{ type: 'code', lang: 'sh', value: `cr\n${line}` }, { type: 'equation', display: true, tex: `cr\n${line}` }]) {
      const out = toAsciiDoc({ title: 'T', blocks: [block] });
      assert.ok(out.split('\n').includes(`\\${line}`), JSON.stringify(out));
    }
  }
  // Ruby's \s is ASCII only and its rstrip cuts no U+00A0: these are no directives, so they keep no backslash.
  for (const line of ['include:: x[]', `${S}[] y`, `${S}[]\u00a0`, 'include::\u00a0[]x', 'ifdef::a b[]']) {
    assert.ok(toAsciiDoc([{ type: 'code', value: `x\n${line}` }]).split('\n').includes(line), JSON.stringify(line));
  }
});

test('long runs of newlines, spaces, macro names, << [[ (( and [ are written in linear time, each kept', () => {
  // Each was a regex that tried every place in a run as a start and read on to the run's end: /\n+$/,
  // /[ \t\r\v\f\0]+$/, a lookahead from each macro name to its [, from each << [[ (( to the line's
  // closing pair, and ifdef::[^\s]*\[ from each [. Together they took over ten seconds of CPU.
  const N = 50_000;
  const para = (value) => ({ type: 'paragraph', content: [t(value)] });
  const doc = [
    { type: 'code', lang: 'text', value: `first${'\n'.repeat(N)}last\n\n` },
    { type: 'code', value: `ifdef::${'['.repeat(N)}x\nend${' '.repeat(N)}.` },
    { type: 'diagram', source: `graph${'\n'.repeat(N)}end\n\n` },
    para(`${'link:'.repeat(N / 2)}[x]`),
    para(`${'<'.repeat(N)}>>`),
    para('['.repeat(N)),
    para(`${'('.repeat(N)}))`),
  ];
  const out = underBudget(250, () => toAsciiDoc(doc));
  assert.equal(
    out,
    [
      `[source,text]\n----\nfirst${'\n'.repeat(N)}last\n----`,
      `----\nifdef::${'['.repeat(N)}x\nend${' '.repeat(N)}.\n----`,
      `[mermaid]\n....\ngraph${'\n'.repeat(N)}end\n....`,
      `${'\\link:'.repeat(N / 2)}[x]`,
      `${'\\<<'.repeat(N / 2)}>>`,
      '['.repeat(N),
      `${'\\(('.repeat(N / 2)}))`,
    ].join('\n\n') + '\n',
  );
});

test('a doubled mark character of the doc\'s own, ** __ `` ##, that a mark could close after reads back as its words, unmarked', () => {
  // A pair was written as is, or \** when another pair followed: a **b c* d read back as bold "*b c",
  // and x **b** y as *, bold b, *. The pair is now two character references, which no mark reads.
  assert.equal(toAsciiDoc([p(t('a **b c* d'))]), 'a &#42;&#42;b c* d\n');
  assert.equal(toAsciiDoc([p(t('x **b** y'))]), 'x &#42;&#42;b** y\n');
  // A pair no mark could close after is written as it stands.
  assert.equal(toAsciiDoc([p(t('x **b y'))]), 'x **b y\n');
  assert.equal(toAsciiDoc([p(t('a**b*c'))]), 'a**b*c\n');
  const words = [];
  for (const c of '*_`#') words.push(`a ${c}${c}b c${c} d`, `x ${c}${c}b${c}${c} y`, `${c}${c}a${c}${c} ${c}${c}b${c}${c}`, `a ${c}${c}${c}b${c} c`);
  for (const w of words) {
    const back = fromAsciiDoc(toAsciiDoc([p(t(w))])).doc.blocks[0].content;
    assert.equal(inlineText(back), w, w);
    assert.deepEqual(back.map((n) => [n.type, n.marks ?? []]), [['text', []]], w);
  }
});

test('a long run of doubled mark characters is written in linear time, each kept', () => {
  const N = 50_000;
  const words = `${'**b '.repeat(N)}c*`;
  const out = underBudget(250, () => toAsciiDoc([p(t(words))]));
  assert.equal(out, `${'&#42;&#42;b '.repeat(N)}c*\n`);
  assert.equal(inlineText(fromAsciiDoc(out).doc.blocks[0].content), words);
});

test('a mark\'s words ending in its own * _ or # end in character references, so *, a*, ** and _ read back marked and whole', () => {
  assert.equal(toAsciiDoc([p(t('*', ['bold']))]), '*&#42;*\n');
  assert.equal(toAsciiDoc([p(t('a*', ['bold']))]), '*a&#42;*\n');
  assert.equal(toAsciiDoc([p(t('x'), t('_', ['italic']), t('y'))]), 'x__&#95;__y\n');
  // One that is not last stays as it was written.
  assert.equal(toAsciiDoc([p(t('*a', ['bold']))]), '*\\*a*\n');
  const cases = [];
  for (const [c, mark] of [['*', 'bold'], ['_', 'italic'], ['#', 'strike'], ['#', 'underline']]) {
    for (const v of [c, `a${c}`, `a${c}b${c}`, `${c}${c}`]) {
      cases.push([t(v, [mark])], [t('x '), t(v, [mark]), t(' y')], [t('x'), t(v, [mark]), t('y')]);
    }
  }
  cases.push([t('_', ['bold', 'italic'])]);
  // The doc's own backslashes before that reference are references too: \&#42; would read as &#42;.
  assert.equal(toAsciiDoc([p(t('a\\*', ['bold']))]), '*a&#92;&#42;*\n');
  for (const [v, mark] of [['a\\*', 'bold'], ['a\\\\*', 'bold'], ['a\\\\\\*', 'bold'], ['a\\_', 'italic'], ['a\\#', 'strike'], ['a\\#', 'underline'], ['a\\**', 'bold'], ['\\*', 'bold']]) {
    cases.push([t(v, [mark])], [t('x'), t(v, [mark]), t('y')]);
  }
  // So are the ones before a pair of the doc's own written as references.
  for (const w of ['x \\**b** y', 'x \\\\__b__ y']) assert.equal(inlineText(fromAsciiDoc(toAsciiDoc([p(t(w))])).doc.blocks[0].content), w, w);
  const AS = { bold: 'strong', italic: 'em', strike: 'strikethrough', underline: 'underline' };
  for (const content of cases) {
    const want = content.map((n) => [n.value, n.marks ?? []]);
    const back = fromAsciiDoc(toAsciiDoc([p(...content)])).doc.blocks[0].content;
    assert.equal(inlineText(back), inlineText(content), JSON.stringify(want));
    const runs = [];
    const walk = (nodes, on) => nodes.forEach((n) => (n.type === 'text' ? runs.push([n.value, on]) : walk(n.children ?? [], [...on, n.type])));
    walk(back, []);
    assert.deepEqual(runs, want.map(([v, m]) => [v, m.map((k) => AS[k])]), JSON.stringify(want));
  }
});
