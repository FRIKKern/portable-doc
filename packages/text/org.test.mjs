import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { goldenBlocks } from './golden-reads.mjs';
import { fromOrg, toOrg } from './index.js';

const Z = '\u200b';
const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const linkTo = (href) => [{ type: 'link', attrs: { href } }];
const CODE = '* not a heading\n#+TITLE: kept\nplain';

const DOC = {
  title: 'Release guide',
  meta: { lang: 'en', author: 'Ada Lovelace', date: '2026-12-01' },
  blocks: [
    { type: 'heading', level: 1, id: 'install', content: [t('Install')] },
    p(t('Run it '), t('now', ['bold']), t(' or '), t('later', ['italic']), t(', see '), t('the site', linkTo('https://example.com/docs')), t(' and '), t('setup', linkTo('#setup')), t('.[1]')),
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    { type: 'list', task: true, items: [{ content: [t('Back up')], checked: true }, { content: [t('Upgrade')] }] },
    { type: 'list', ordered: true, items: [{ content: [t('One')], children: [{ type: 'list', items: [[t('Sub')]] }] }, [t('Two')]] },
    { type: 'code', lang: 'org', value: `${CODE}\n` },
    { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('a|b')], [t('7')]]] },
    { type: 'callout', tone: 'warning', title: 'Mind', content: [t('Back up first.')] },
    { type: 'figure', caption: 'The board', child: { type: 'image', src: 'board.png', alt: 'A board', width: 300 } },
    { type: 'equation', tex: 'E = mc^2', display: true },
    p(t('* not a heading and *not bold* [[no link]]')),
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'First note.' }] },
  ],
};

const WANT = [
  '#+TITLE: Release guide\n#+LANGUAGE: en\n#+AUTHOR: Ada Lovelace\n#+DATE: 2026-12-01\n#+OPTIONS: ^:{}',
  '* Install\n:PROPERTIES:\n:CUSTOM_ID: install\n:END:',
  'Run it *now* or /later/, see [[https://example.com/docs][the site]] and [[#setup][setup]].[fn:1]',
  '** Setup\n:PROPERTIES:\n:CUSTOM_ID: setup\n:END:',
  '- [X] Back up\n- [ ] Upgrade',
  '1. One\n   - Sub\n2. Two',
  '#+BEGIN_SRC org\n,* not a heading\n,#+TITLE: kept\nplain\n#+END_SRC',
  '| Name | Count |\n|---+---|\n| a\\vert{}b | 7 |',
  '#+CAPTION: Mind\n#+BEGIN_WARNING\nBack up first.\n#+END_WARNING',
  '#+CAPTION: The board\n#+ATTR_HTML: :alt A board :width 300\n[[file:board.png]]',
  '\\[E = mc^2\\]',
  `${Z}* not a heading and ${Z}*not bold* [${Z}[no link]${Z}]`,
  '-----',
  '[fn:1] First note.',
].join('\n\n');

test('a doc with a title, headings with ids, a checklist, a code block, a table, a warning, a captioned image, an equation and a footnote writes Org, text Org would read as markup broken by a zero-width space', () => {
  assert.equal(toOrg(DOC), `${WANT}\n`);
});

test('the Org reads back as the same title, meta and block types, the code byte for byte', () => {
  const { doc } = fromOrg(toOrg(DOC));
  assert.deepEqual([doc.title, doc.meta], ['Release guide', { lang: 'en', author: 'Ada Lovelace', date: '2026-12-01' }]);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'list', 'list', 'code', 'table', 'callout', 'paragraph', 'paragraph', 'paragraph', 'divider', 'footnote']);
  assert.deepEqual([doc.blocks[5].value, doc.blocks[5].lang], [CODE, 'org']);
  assert.deepEqual(doc.blocks[3].items.map((it) => it.checked), [true, false]);
});

test('code with no language, inline code holding ~, a TODO heading, a list from 3, line starts, entities and math in text', () => {
  assert.equal(toOrg([{ type: 'code', value: 'a' }]), '#+BEGIN_EXAMPLE\na\n#+END_EXAMPLE\n');
  assert.equal(toOrg([p(t('a~b', ['code']), t(' and '), t('c', ['code']))]), '=a~b= and ~c~\n');
  assert.equal(toOrg([{ type: 'heading', level: 3, content: [t('TODO later :x:')] }]), `*** ${Z}TODO later :x:${Z}\n`);
  assert.equal(toOrg([{ type: 'list', ordered: true, start: 3, items: [[t('c')], [t('d')]] }]), '3. [@3] c\n4. d\n');
  assert.equal(toOrg([p(t('# not a comment\n| not a table'))]), `${Z}# not a comment \\\\\n${Z}| not a table\n`);
  assert.equal(toOrg([p(t('$x$ and \\alpha'))]), `$${Z}x$${Z} and \\${Z}alpha\n`);
});

// The block types Org carries, and the type each reads back as.
const READS_AS = { heading: 'heading', paragraph: 'paragraph', ingress: 'paragraph', eyebrow: 'paragraph', list: 'list', code: 'code', table: 'table', blockquote: 'blockquote', pullquote: 'blockquote', callout: 'callout', divider: 'divider', footnote: 'footnote' };

test('every golden of a block type Org carries, written as Org, reads back with fromOrg as that block type', () => {
  const found = goldenBlocks(new Set(Object.keys(READS_AS)));
  // No skip-pass (Z8): a golden of each type.
  assert.deepEqual(Object.keys(READS_AS).filter((type) => !found.some(({ block }) => block.type === type)), [], 'a type with no golden');
  const wrong = found.filter(({ block }) => JSON.stringify(fromOrg(toOrg([block])).doc.blocks.map((b) => b.type)) !== JSON.stringify([READS_AS[block.type]]));
  assert.deepEqual(wrong.map(({ file }) => file), []);
});

test('render --format org prints the doc as Org', () => {
  const bin = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-org-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify({ title: 'Guide', blocks: [{ type: 'heading', level: 1, content: [t('Guide')] }, p(t('Use *this*'))] }));
  const r = spawnSync(process.execPath, [bin, 'render', file, '--format', 'org'], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `#+TITLE: Guide\n\n* Guide\n\nUse ${Z}*this*\n`);
});

test('text holding an inline source block or call, src_LANG{…} or call_NAME(…), anywhere in the doc writes neither as live Org syntax', () => {
  const RUN = 'See src_emacs-lisp{(shell-command-to-string "id")} and call_f() here';
  const MORE = ['src_sh[:results output]{id}', 'call_g[:results raw](x=1)', 'SRC_emacs-lisp{(x)}', 'Call_F()', '(src_python{1})', 'x.call_h(2)'];
  const all = [RUN, ...MORE].join(' ');
  const doc = {
    title: all,
    meta: { author: RUN, date: RUN },
    blocks: [
      { type: 'heading', level: 1, content: [t(all)] },
      p(t(all), t('words', linkTo('https://example.com'))),
      p(t(RUN, linkTo('https://example.com'))),
      // Split over text runs, so no one run holds the whole syntax.
      p(t('sr'), t('c_emacs-lisp{(x)} ca'), t('ll_f() {{'), t('{m}}} @'), t('@html:<b>@@ ['), t('[x]]')),
      { type: 'table', head: [[t(RUN)]], rows: [[[t(RUN)]]] },
      { type: 'list', items: [[t(RUN)], [t('ca'), t('ll_f()')]] },
      { type: 'quote', content: [t(RUN)], cite: RUN },
      { type: 'callout', title: RUN, content: [t(RUN)] },
      { type: 'figure', caption: RUN, child: { type: 'image', src: 'a.png', alt: RUN } },
      { type: 'image', src: 'javascript:x', alt: RUN },
      p(t('note[1]')),
      { type: 'footnote', notes: [{ text: RUN }] },
    ],
  };
  const out = toOrg(doc);
  const live = out.split('\n').filter((l) => /(?<![\p{L}\p{N}])(?:src|call)_/iu.test(l) || /\{\{\{|@@html|\[\[x/.test(l));
  assert.deepEqual(live, []);
  assert.doesNotMatch(out, /(^|[^​])src_\w/);
  assert.doesNotMatch(out, /(^|[^​])call_\w+\(/);
  // The words stay: only zero-width spaces were added.
  assert.ok(out.replaceAll(Z, '').includes(RUN));
  assert.ok(out.replaceAll(Z, '').includes('src_emacs-lisp{(x)} call_f() {{{m}}} @@html:<b>@@ [[x]]'));
});

test('inline code beside a letter, which Org reads as text and not verbatim, holds no live src_, call_, {{{ or @@ either (the review\'s cases)', () => {
  const cases = [
    [p(t('x'), t('src_sh{id}', ['code']))],
    [p(t('src_sh{id}', ['code']), t('y'))],
    [p(t('a'), { type: 'code', value: 'call_f()' }, t('b'))],
    [p(t('x'), t('{{{m}}}', ['code']))],
    [p(t('x'), t('@@html:<b>@@', ['code']))],
    [p(t('x'), t('\\input{/etc/passwd}', ['code']))],
  ];
  const body = (doc) => toOrg(doc).replace(/^#\+OPTIONS: \^:\{\}\n\n/, '');
  const out = cases.map((doc) => body(doc).trim());
  assert.deepEqual(out, [`x~s${Z}rc_sh{id}~`, `~s${Z}rc_sh{id}~y`, `a~c${Z}all_f()~b`, `x~{${Z}{{m}}}~`, `x~@${Z}@html:<b>@${Z}@~`, `x~\\${Z}input{/etc/passwd}~`]);
  // Code that Org does read as verbatim shows the same words, the breaks being zero-width.
  assert.equal(body([p(t('run '), t('src_sh{id}', ['code']))]).replaceAll(Z, ''), 'run ~src_sh{id}~\n');
});

test('an equation with a blank line or a line Org reads as its own element is LaTeX code, so nothing in it leaves the fragment (the review\'s case)', () => {
  const tex = 'a\n\nsrc_sh{id}\n\n#+INCLUDE: "/etc/passwd"\n#+MACRO: x (eval (shell-command-to-string "id"))\n{{{x}}}';
  for (const display of [true, false]) {
    const out = toOrg([{ type: 'equation', display, tex }]).replace(/^#\+OPTIONS: \^:\{\}\n\n/, '');
    assert.equal(out, `#+BEGIN_SRC latex\na\n\nsrc_sh{id}\n\n,#+INCLUDE: "/etc/passwd"\n,#+MACRO: x (eval (shell-command-to-string "id"))\n{{{x}}}\n#+END_SRC\n`);
  }
  assert.equal(toOrg([{ type: 'equation', display: true, tex: '\\begin{pmatrix} a \\end{pmatrix}' }]), '\\[\\begin{pmatrix} a \\end{pmatrix}\\]\n');
  for (const line of ['* h', '| a |', '- b', '1. c', ': d', '# e', '-----', '[fn:1] f', '\\begin{x}']) {
    assert.match(toOrg([{ type: 'equation', display: true, tex: `a\n${line}` }]), /^#\+BEGIN_SRC latex\n/, line);
  }
  // One that holds none stays \[…\], over lines too.
  assert.equal(toOrg([{ type: 'equation', display: true, tex: 'a &= b \\\\\nc &= d' }]), '\\[a &= b \\\\\nc &= d\\]\n');
});
