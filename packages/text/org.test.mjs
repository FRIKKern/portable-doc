import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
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

test('an equation over several lines is written on one line, so no line of it can end the paragraph and leave the rest live (the review cases, checked with Emacs 29.4 / Org 9.6.15)', () => {
  const body = (doc) => toOrg(doc).replace(/^#\+OPTIONS: \^:\{\}\n\n/, '');
  const eq = (tex, display = true) => body([{ type: 'equation', display, tex }]);
  // A %%( diary sexp, a CLOCK: line and table.el rules each ended the paragraph, and the src_ after them ran.
  // (The diary line holds a %, so that TeX is LaTeX code.)
  assert.equal(eq('a\n%%(diary-date 1 1 2024)\nsrc_sh{echo PWNED-DIARY} x'), '#+BEGIN_SRC latex\na\n%%(diary-date 1 1 2024)\nsrc_sh{echo PWNED-DIARY} x\n#+END_SRC\n');
  assert.equal(eq('a\nCLOCK: [2024-01-01 Mon 10:00]\nsrc_sh{echo PWNED-CLOCK} x', false), '\\(a CLOCK: [2024-01-01 Mon 10:00] src_sh{echo PWNED-CLOCK} x\\)\n');
  assert.equal(eq('a\n+--+\n+--+\nsrc_sh{echo PWNED-TABLEEL} x'), '\\[a +--+ +--+ src_sh{echo PWNED-TABLEEL} x\\]\n');
  // A blank line, #+INCLUDE: and #+MACRO lines join the same way, a \r too.
  const tex = 'a\n\nsrc_sh{id}\r\n\n#+INCLUDE: "/etc/passwd"\n#+MACRO: x (eval (shell-command-to-string "id"))\n{{{x}}}';
  for (const display of [true, false]) {
    const [open, close] = display ? ['\\[', '\\]'] : ['\\(', '\\)'];
    assert.equal(eq(tex, display), `${open}a src_sh{id} #+INCLUDE: "/etc/passwd" #+MACRO: x (eval (shell-command-to-string "id")) {{{x}}}${close}\n`);
  }
  // TeX over lines with a % (a comment the join would stretch over the rest) is LaTeX code, its #+ lines comma-escaped.
  assert.equal(eq('a % note\n#+INCLUDE: "/etc/passwd"\nb'), '#+BEGIN_SRC latex\na % note\n,#+INCLUDE: "/etc/passwd"\nb\n#+END_SRC\n');
  // One line stays as it is.
  assert.equal(eq('\\begin{pmatrix} a \\end{pmatrix}'), '\\[\\begin{pmatrix} a \\end{pmatrix}\\]\n');
  assert.equal(eq('a &= b \\\\\nc &= d'), '\\[a &= b \\\\ c &= d\\]\n');
});

test('a marker inside a marked run that Org would read as its closer, before a space or punctuation, gets a zero-width space after it that fromOrg reads away, so the mark reads back whole and exact', () => {
  // On main, *Fields marked required*.* read back as bold "Fields marked required" and the text ".*".
  const back = (...content) => fromOrg(toOrg([p(...content)])).doc.blocks;
  const strong = (...children) => ({ type: 'strong', children });
  const em = (...children) => ({ type: 'em', children });
  const code = (value) => ({ type: 'code', value });
  const href = 'https://example.com/a';
  const cases = [
    [[t('Fields marked required*.', ['bold'])], [strong(t('Fields marked required*.'))]],
    [[t('either/ or', ['italic'])], [em(t('either/ or'))]],
    [[t('snake_ case', ['underline'])], [{ type: 'underline', children: [t('snake_ case')] }]],
    [[t('was+, is', ['strike'])], [{ type: 'strikethrough', children: [t('was+, is')] }]],
    // Two marks on one run, and nested nodes: each mark breaks its own marker.
    [[t('a/ b*, c', ['bold', 'italic'])], [strong(em(t('a/ b*, c')))]],
    [[t('* b', ['bold', 'italic'])], [strong(em(t('* b')))]],
    [[strong(t('5* rating '), em(t('and/ more')), t(' end'))], [strong(t('5* rating '), em(t('and/ more')), t(' end'))]],
    // A link's words inside a mark; its address, holding the marker, as written.
    [[strong(t('see '), { type: 'link', href, children: [t('it* now')] })], [strong(t('see '), { type: 'link', href, children: [t('it* now')] })]],
    [[strong(t('go '), { type: 'link', href: 'https://example.com/a*b', children: [t('here')] })], [strong(t('go '), { type: 'link', href: 'https://example.com/a*b', children: [t('here')] })]],
    // Inline code in a mark holding the mark's marker before a space: the code byte for byte, the mark whole.
    [[t('a* b', ['bold', 'code'])], [strong(code('a* b'))]],
    [[t('a/ b', ['italic', 'code'])], [em(code('a/ b'))]],
    [[t('a_ b', ['underline', 'code'])], [{ type: 'underline', children: [code('a_ b')] }]],
    [[t('a+ b', ['strike', 'code'])], [{ type: 'strikethrough', children: [code('a+ b')] }]],
    [[strong(code('a= b'))], [strong(code('a= b'))]],
    [[strong(code('a~ b'))], [strong(code('a~ b'))]],
    [[strong(t('run '), code('x* y'), t(' then* .'))], [strong(t('run '), code('x* y'), t(' then* .'))]],
    // A zero-width space the words hold where a break goes reads back too, and one at the end is kept.
    [[t(`a*${Z} b and c*${Z}`, ['bold'])], [strong(t(`a*${Z} b and c*${Z}`))]],
    [[t('a *, b', ['bold'])], [strong(t(`a ${Z}*, b`))]],
    // A marker of its own kind opening the words, or after a ( or -, and closing them: no nested mark, no zero-width space left.
    [[t('* b and d*', ['bold'])], [strong(t('* b and d*'))]],
    [[t('/ b and d/', ['italic'])], [em(t('/ b and d/'))]],
    [[t('_ b and d_', ['underline'])], [{ type: 'underline', children: [t('_ b and d_')] }]],
    [[t('+ b and d+', ['strike'])], [{ type: 'strikethrough', children: [t('+ b and d+')] }]],
    [[t('* b and d*', ['bold', 'italic'])], [strong(em(t('* b and d*')))]],
    [[strong(em(t('* b and d*')))], [strong(em(t('* b and d*')))]],
    [[t('(* b and d*', ['bold'])], [strong(t('(* b and d*'))]],
    [[t('a-* b and d*', ['bold'])], [strong(t('a-* b and d*'))]],
    [[strong(t('(* b '), em(t('it')), t(' and d*'))], [strong(t('(* b '), em(t('it')), t(' and d*'))]],
    [[t('x '), t('(* b', ['bold']), t(' then '), t('bold', ['bold'])], [t('x '), strong(t('(* b')), t(' then '), strong(t('bold'))]],
  ];
  assert.ok(cases.length > 0);
  for (const [content, want] of cases) assert.deepEqual(back(...content), [p(...want)], JSON.stringify(content));
  // The code is written as it is, with no zero-width space in it.
  assert.equal(toOrg([p(strong(code('a* b')), t(' and '), em(code('c/ d')))]), '*~a* b~* and /~c/ d~/\n');
  // A break only where a closer would be: none at the run's end, before a letter, after a space, or in a link's address.
  assert.equal(toOrg([p(t('a*b and a * b, a*', ['bold']))]), '*a*b and a * b, a**\n');
  assert.equal(toOrg([p(strong(t('go '), { type: 'link', href: 'https://example.com/a*,b', children: [t('here')] }))]), '*go [[https://example.com/a*,b][here]]*\n');
  // Plain prose and addresses outside a mark gain nothing, and read back as written.
  const plain = 'see https://example.com/a_b/c and 2*3, 4/ 5';
  assert.equal(toOrg([p(t(plain))]), `#+OPTIONS: ^:{}\n\n${plain}\n`);
  assert.deepEqual(fromOrg(toOrg([p(t(plain))])).doc.blocks, [p(t(plain))]);
});

test('a ~ or = after a * / _ or + that opens no mark (i+=1, 2*~3) is no inline code, so a bold after it in the run reads back (the review cases)', () => {
  const strong = (...children) => ({ type: 'strong', children });
  const cases = [
    [[t('i+=1 and '), t('bold', ['bold']), t(' then a="b"')], 'i+=1 and *bold* then a="b"\n'],
    [[t('2*~3 and '), t('bold', ['bold']), t(' then 4~ ok')], '2*~3 and *bold* then 4~ ok\n'],
    [[t('x_=y and '), t('it', ['italic']), t(' and z=, w')], '#+OPTIONS: ^:{}\n\nx_=y and /it/ and z=, w\n'],
  ];
  assert.ok(cases.length > 0);
  for (const [content, org] of cases) {
    assert.equal(toOrg([p(...content)]), org);
    assert.deepEqual(fromOrg(org).doc.blocks, [p(...content.map((n) => (n.marks ? (n.marks[0] === 'bold' ? strong(t(n.value)) : { type: 'em', children: [t(n.value)] }) : n)))]);
  }
  // Inline code that does open after a mark's markers still holds its marker whole.
  assert.deepEqual(fromOrg('x */~a* b~/* and *bold*').doc.blocks, [p(t('x '), strong({ type: 'em', children: [{ type: 'code', value: 'a* b' }] }), t(' and '), strong(t('bold')))]);
});

test('a marked run of 200 kB of markers that would close, or of [[ that never closes, is written and read in linear time, and past the import budget the notice stays', () => {
  const spent = (notices) => notices.filter((n) => n.code === 'import_work_spent').map((n) => n.rule);
  for (const [mark, unit] of [['bold', 'a* '], ['italic', 'a/, '], ['underline', 'a_. '], ['bold', '[['], ['italic', '[[a '], ['bold', '~a* '], ['bold', 'i+=1 '], ['italic', '2*~3 '], ['bold', '*~'], ['bold', '~*']]) {
    const value = unit.repeat(Math.ceil(200_000 / unit.length));
    const org = underBudget(1000, () => toOrg([p(t(value, [mark]))]));
    const { doc, notices } = underBudget(1000, () => fromOrg(org));
    assert.deepEqual([doc.blocks.at(-1).content.length, spent(notices)], [1, []], unit);
    // Past the budget: the notice, and the rest as its text, no mark half-read.
    const cut = fromOrg(`para\n\n${org}`, { budget: 20 });
    assert.deepEqual(spent(cut.notices), ['budget'], unit);
    assert.deepEqual(cut.doc.blocks.at(-1).content.map((n) => n.type), ['text'], unit);
  }
  // Runs of markers before and after a ~ or =, each walked once.
  for (const org of [`${'*'.repeat(200_000)}~a~`, `~a~${'*'.repeat(200_000)}`, `x ${'*+'.repeat(100_000)}=a= *b*`, '~a~*'.repeat(50_000)]) underBudget(1000, () => fromOrg(org));
  // Inline code holding [[ with no ] in a mark, and a mark round 20 000 links.
  const strong = (...children) => ({ type: 'strong', children });
  const links = Array.from({ length: 20_000 }, (_, i) => ({ type: 'link', href: `https://example.com/${i}*`, children: [t('w* ')] }));
  for (const content of [[t('[['.repeat(100_000), ['bold', 'code'])], [strong(...links)]]) {
    const org = underBudget(1000, () => toOrg([p(...content)]));
    assert.equal(underBudget(1000, () => fromOrg(org)).doc.blocks.at(-1).content.length, 1);
  }
});
