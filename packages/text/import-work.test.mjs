import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsedWork, readPlan } from './from-markdown.js';
import { IMPORT_WORK, importLimits, normalize, planText, prefix, workMeter } from './import-work.js';
import { fromAsciiDoc, fromConfluence, fromLatex, fromOutliner, fromRst, fromWikitext, readHtml, readMarkdown, readMdx } from './index.js';
import { CASES, seeded } from './import-work-cases.mjs';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const X = (n, c = 'x') => c.repeat(n);
const NO_LIMIT = { budget: Infinity, lineBytes: null, notice: IMPORT_WORK.notice };
// A small line bound, so the cases stay readable; the pack sets the real one.
const LINE = { budget: IMPORT_WORK.budget, lineBytes: 40, notice: IMPORT_WORK.notice };
const lineNotice = (path, line, lines = 1) => ({ code: 'import_work_spent', rule: 'line', path, line, lines });

test('the work is counted from the text: each line (depth + 1) × (2 + its bytes), the depth from its markers and indentation, carried over lazy lines', () => {
  assert.deepEqual(prefix('> - 1. x'), { m: 3, w: 3, at: 7, containers: [{ quote: true }, { col: 4 }, { col: 7 }] });
  assert.deepEqual(prefix('\t-\tx'), { m: 1, w: 7, at: 3, containers: [{ col: 6 }] }, 'a tab runs to the next tab stop');
  assert.equal(prefix('-x').m, 0, 'a marker needs a space, a tab or the line end after it');
  assert.equal(prefix('1234567890. x').m, 0, 'at most 9 digits');
  const work = (md) => planText(md, NO_LIMIT).work;
  assert.equal(work('a'), 3);
  assert.equal(work('> a'), 2 * 5, 'one marker, one space: depth 1 + 0');
  assert.equal(work('> > a\nlazy'), 4 * 7 + 4 * 6, 'two markers, two spaces: depth 3; a lazy line keeps it');
  assert.equal(work('> > a\n\nb'), 4 * 7 + 4 * 2 + 1 * 3, 'a blank line keeps it; the line after a blank line starts again');
  assert.equal(work('- a\n\n    b'), 2 * 5 + 2 * 2 + 3 * 7, 'indentation counts a level per 2 columns');
  assert.equal(work('é'), 4, 'bytes, not characters');
  // Lines and bytes as markdown-it sees them: its core rule 'normalize' first.
  assert.equal(work('a\rb\r\nc\nd'), 4 * 3, '"\\n", "\\r\\n" and a lone "\\r" each end a line');
  assert.equal(work('\0'), 5, 'a NUL is read as U+FFFD, three bytes');
  assert.deepEqual(readMarkdown('a\r\rb\0', NO_LIMIT).blocks, [p('a'), p('b\uFFFD')]);
});

// Each sweep's size: IMPORT_WORK_SWEEP=20000 runs longer ones (several minutes) by hand.
const SWEEP = Number(process.env.IMPORT_WORK_SWEEP) || 300;
const netNotices = (r) => r.notices.filter((n) => n.rule === 'net');

test('the text\'s count is never below what markdown-it does, for each case and two seeded sweeps, whole and for every run of first lines; so the net never fires', (t) => {
  const below = [];
  const nets = [];
  const least = { cases: { ratio: Infinity }, sweeps: { ratio: Infinity } };
  const measure = (name, md) => {
    const work = planText(md, NO_LIMIT).work;
    const real = parsedWork(md);
    if (work < real) below.push(name);
    const kind = /^(random|fences) /.test(name) ? 'sweeps' : 'cases';
    if (real > 0 && work / real < least[kind].ratio) least[kind] = { ratio: work / real, name, md };
    return work;
  };
  const check = (name, md) => {
    const lines = normalize(md).split('\n');
    for (let n = 1; n <= lines.length; n += Math.max(1, Math.floor(lines.length / 6))) measure(`${name}, first ${n} lines`, lines.slice(0, n).join('\n'));
    const work = measure(name, md);
    // markdown-it's own count behind the text's, at budgets that cut the text and at the bound.
    for (const budget of [Math.floor(work / 3), Math.floor(work / 2), work]) {
      for (const lineBytes of [null, 40]) {
        const limits = { ...IMPORT_WORK, budget, lineBytes };
        const label = `${name}, budget ${budget}, lineBytes ${lineBytes}`;
        if (lineBytes !== null) {
          const plan = planText(md, limits);
          const real = plan.parts.reduce((sum, part) => sum + (part.read === undefined ? 0 : parsedWork(part.read)), 0);
          if (Math.min(plan.work, budget) < real) below.push(label);
        }
        if (netNotices(readMarkdown(md, limits)).length) nets.push(label);
      }
    }
  };
  for (const [name, md] of Object.entries(CASES)) check(name, md);
  const PIECES = ['> ', '>', '>', '- ', '* ', '+ ', '1. ', '2) ', '10. ', '  ', '  ', ' ', '    ', '\t', '-\t', '>\t'];
  const TAILS = ['text', '', '```', '~~~', '---', '===', '- x', '# h', '| a | b |', '| - | - |', '<div>', '</div>', '***', '> ', '1. y', '    code', '[x]: /u', '\\', '**b**'];
  const rnd = seeded(825);
  for (let d = 0; d < SWEEP; d++) {
    const deep = rnd(4) === 0 ? 150 : 25;
    const lines = Array.from({ length: 1 + rnd(30) }, () => {
      if (rnd(6) === 0) return '';
      if (rnd(4) === 0) return TAILS[rnd(TAILS.length)];
      let s = '';
      for (let i = rnd(deep); i > 0; i--) s += PIECES[rnd(PIECES.length)];
      return s + TAILS[rnd(TAILS.length)];
    });
    check(`random ${d}`, lines.join(rnd(8) === 0 ? ['\r\n', '\r'][rnd(2)] : '\n'));
  }
  // Weighted toward where a fence tracker may go wrong: fences in quotes and list items, fences
  // left open or ended by their container, fence-like lines in indented code, HTML and link
  // definitions, backticks against tildes, short closing fences, info strings with backticks,
  // tabs with markers, indentation before a marker; and deep lines to show any line wrongly
  // charged as code.
  const OPEN = ['', '', '> ', '> > ', '- ', '1. ', '* ', '  ', '   ', '    ', '     ', '\t', '>\t', '-\t', '\t- ', ' - ', '  - ', '-   ', '-     ', '> - ', '- > ', '>     '];
  const BODY = ['```', '```', '````', '~~~', '~~~~', '```js', '``` a`b', '~~~ a`b', '``', '```   ', '    ```', '\t```', 'code', 'text', '', '', '- x', '> q', '<div>', '<!--', '-->', '<script>', '</script>', '[x]:', '"t', '\t\tx', '\t- t', '  - i', '1. o', '2. o', '-'];
  const DEEP = ['> ', '- ', '>', '  ', '\t', '1. ', '  - '];
  for (let d = 0; d < SWEEP; d++) {
    const lines = [];
    for (let k = 1 + rnd(40); k > 0; k--) {
      const r = rnd(12);
      if (r === 0) lines.push(DEEP[rnd(DEEP.length)].repeat(10 + rnd(60)) + BODY[rnd(BODY.length)]);
      else if (r === 1) for (let i = 0, n = rnd(20); i < n; i++) lines.push(`${'  '.repeat(i)}- s${i}`);
      else {
        let s = '';
        for (let i = rnd(3); i > 0; i--) s += OPEN[rnd(OPEN.length)];
        lines.push(s + BODY[rnd(BODY.length)]);
      }
    }
    check(`fences ${d}`, lines.join('\n'));
  }
  for (const [kind, l] of Object.entries(least)) t.diagnostic(`least count / markdown-it in the ${kind}: ${l.ratio.toFixed(3)}, ${l.name}: ${JSON.stringify(l.md).slice(0, 400)}`);
  assert.deepEqual(below, []);
  assert.deepEqual(nets, []);
});

test('the net: where the text\'s count was wrong and markdown-it\'s own count passes the budget, the rest of the deep text is plain text, every word, with one notice', () => {
  // A plan made with no budget, read with a small one: the text's count planted short.
  const md = `${X(150, '> ')}w0 w1\n${X(150, '> ')}w2\n\n${X(100, '- ')}w3 **w4**\n\n- w5\n  > w6\n\nw7 end`;
  const words = (blocks) => JSON.stringify(blocks).match(/\bw\d\b/g);
  const limits = { ...IMPORT_WORK, budget: 20_000 };
  assert.ok(parsedWork(md) > limits.budget);
  const read = readPlan(planText(md, NO_LIMIT), limits);
  assert.deepEqual(read.notices, [{ code: 'import_work_spent', rule: 'net', path: '/blocks/0', line: 1, lines: 5 }]);
  // The same shape after a top-level paragraph: the path and line move with it.
  assert.deepEqual(netNotices(readPlan(planText(`top\n\n${md}`, NO_LIMIT), limits)), [{ code: 'import_work_spent', rule: 'net', path: '/blocks/1', line: 3, lines: 5 }]);
  assert.deepEqual(words(read.blocks), ['w0', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7']);
  assert.deepEqual(read.blocks.at(-1), p('w7 end'), 'the top level is still read');
  // With the text's own count the plan cuts first, and the net stays quiet.
  assert.deepEqual(netNotices(readMarkdown(md, limits)), []);
});

test('the net fires at the top level too: a count planted short of a flat text\'s own work keeps every word, as plain text', () => {
  const md = Array.from({ length: 40 }, (_, i) => `w${i} **x${i}** [y${i}](https://example.com/${i})`).join('\n\n');
  const plan = planText(md, NO_LIMIT);
  // Flat text: markdown-it's work is all at the top level, with no container below it to skip.
  const read = readPlan({ ...plan, work: 1 }, { ...IMPORT_WORK, budget: parsedWork(md) - 1 });
  assert.deepEqual(read.notices, [{ code: 'import_work_spent', rule: 'net', path: '/blocks/0', line: 1, lines: 79 }]);
  assert.deepEqual(read.blocks, [p(md.replace(/\s+/g, ' '))]);
  // A list's own top level passes the budget, not its items: it is cut before any item is read.
  const list = Array.from({ length: 40 }, (_, i) => `- a${i}\n  - b${i}`).join('\n');
  const listRead = readPlan(planText(list, NO_LIMIT), { ...IMPORT_WORK, budget: 100 });
  assert.deepEqual(listRead.notices, [{ code: 'import_work_spent', rule: 'net', path: '/blocks/0', line: 1, lines: 80 }]);
  assert.deepEqual(listRead.blocks, [p(list.replace(/\s+/g, ' '))]);
});

test('a line past the line bound is one plain top-level paragraph, as typed, between the text before it and the text after it, each read as a document', () => {
  const read = (md) => readMarkdown(md, LINE);
  assert.deepEqual(read(X(40)), { blocks: [p(X(40))], notices: [], work: 42 }, 'at the bound, an ordinary line');
  assert.deepEqual(read(X(41)).notices, [lineNotice('/blocks/0', 1)]);
  assert.equal(read(X(41)).work, 41, 'a long line is charged its bytes once');
  // A quote and a list item close before it; the text after it opens new ones.
  const quote = { type: 'blockquote' };
  assert.deepEqual(read(`> a\n> ${X(41)}\n> b`).blocks, [{ ...quote, content: [t('a')] }, p(`> ${X(41)}`), { ...quote, content: [t('b')] }]);
  const list = (...items) => ({ type: 'list', ordered: false, items });
  assert.deepEqual(read(`- a\n  ${X(41)}\n- b`).blocks, [list([t('a')]), p(`  ${X(41)}`), list([t('b')])]);
  // A table ends before it, and the rows after it are read afresh, their words kept.
  const table = read(`| a | b |\n| - | - |\n| 1 | 2 |\n| ${X(41)} |\n| 3 | 4 |`).blocks;
  assert.deepEqual(table.slice(1), [p(`| ${X(41)} |`), p('| 3 | 4 |')]);
  assert.equal(table[0].rows.length, 1);
  // A setext underline makes no heading; a link reference definition defines nothing.
  assert.deepEqual(read(`Title\n${X(41, '=')}`).blocks, [p('Title'), p(X(41, '='))]);
  assert.deepEqual(read(`[ref]: https://example.com/${X(30)}\n\nsee [ref]`).blocks, [p(`[ref]: https://example.com/${X(30)}`), p('see [ref]')]);
  // One notice per run of cut lines: its first line, and how many (line-notice-runs.test.mjs).
  assert.deepEqual(read(`${X(41)}\n${X(41, 'y')}\nok\n${X(41, 'z')}`).notices, [lineNotice('/blocks/0', 1, 2), lineNotice('/blocks/3', 4)]);
});

test('a long line inside an open code fence ends the code before it, and the code after it stays code; a long fence marker opens nothing', () => {
  const read = (md) => readMarkdown(md, LINE).blocks;
  const code = (value) => ({ type: 'code', value, lang: 'js' });
  assert.deepEqual(read(`\`\`\`js\nconst a = 1;\n${X(41, 'y')}\nconst b = 2;\n\`\`\`\nafter`), [code('const a = 1;'), p(X(41, 'y')), code('const b = 2;'), p('after')]);
  assert.deepEqual(read(`\`\`\`${X(41)}\n**a**\nafter`), [p(`\`\`\`${X(41)}`), { type: 'paragraph', content: [{ type: 'strong', children: [t('a')] }, t(' after')] }]);
  // In a quote: the fence goes on while its lines carry the quote, and opens again with `> ```js`.
  const quote = (value) => ({ type: 'blockquote', content: [t(value)] });
  assert.deepEqual(read(`> \`\`\`js\n> one\n> ${X(41)}\n> two\n> \`\`\`\nafter`), [quote('one'), p(`> ${X(41)}`), quote('two'), p('after')]);
  // In a list item: it opens again as `- ```js`, so the rest of the code is in a new item.
  const list = (...items) => ({ type: 'list', ordered: false, items });
  assert.deepEqual(read(`- \`\`\`js\n  one\n  ${X(41)}\n  two\n  \`\`\`\n- b`), [list([{ type: 'code', value: 'one' }]), p(`  ${X(41)}`), list([{ type: 'code', value: 'two' }], [t('b')])]);
  // A line that leaves the quote ends the fence with it, so a long line after that opens nothing.
  assert.deepEqual(read(`> \`\`\`\n> code\nplain\n${X(41)}\nmore`), [quote('code'), p('plain'), p(X(41)), p('more')]);
});

test('a cut closing fence ends the code, and a fence with no code after a cut is not reopened', () => {
  const long = X(41);
  const code = { type: 'code', value: 'first', lang: 'js' };
  for (const closing of [X(41, '`'), '```' + X(39, ' ')]) {
    assert.deepEqual(readMarkdown(['```js', 'first', closing, 'after'].join('\n'), LINE).blocks, [code, p(closing), p('after')]);
  }
  const closing = X(41, '`');
  assert.deepEqual(readMarkdown(['```js', 'first', closing, '~~~sh', 'second', long, 'last', '~~~'].join('\n'), LINE).blocks, [
    code, p(closing), { type: 'code', value: 'second', lang: 'sh' }, p(long), { type: 'code', value: 'last', lang: 'sh' },
  ]);
  for (const tail of ['', '\n', '\n```\nafter', '\n\n```\nafter']) {
    const blocks = readMarkdown(`\`\`\`js\nfirst\n${long}${tail}`, LINE).blocks;
    assert.deepEqual(blocks, tail.endsWith('after') ? [code, p(long), p('after')] : [code, p(long)]);
  }
  assert.deepEqual(readMarkdown(['```js', 'first', long, '', 'last', '```'].join('\n'), LINE).blocks, [
    code, p(long), { type: 'code', value: '\nlast', lang: 'js' },
  ]);
});

test('a fence is reopened only for a continuation in its container, with its original info string', () => {
  const long = X(41);
  assert.deepEqual(
    readMarkdown(`> \`\`\`js\n> first\n> ${long}\nafter`, LINE).blocks,
    [{ type: 'blockquote', content: [t('first')] }, p(`> ${long}`), p('after')],
  );
  assert.deepEqual(
    readMarkdown(['~~~js title="a`b.js"', 'first', long, '~~~ has info', 'last'].join('\n'), LINE).blocks,
    [
      { type: 'code', value: 'first', lang: 'js', filename: 'a`b.js' },
      p(long),
      { type: 'code', value: '~~~ has info\nlast', lang: 'js', filename: 'a`b.js' },
    ],
  );
});

test('a marker indented four columns inside a top-level fence stays in the code', () => {
  const long = X(41);
  for (const indented of ['    ```', '\t```']) {
    assert.deepEqual(readMarkdown(['```js', 'first', indented, long, 'last', '```', 'after'].join('\n'), LINE).blocks, [
      { type: 'code', value: `first\n${indented}`, lang: 'js' },
      p(long),
      { type: 'code', value: 'last', lang: 'js' },
      p('after'),
    ]);
  }
});

test('a four-column marker after a cut stays inside a fence opened with two spaces', () => {
  const long = X(41);
  for (const marker of ['    ```', '\t```']) {
    const markdown = ['  ```js', '  first', long, marker, '  last', '   ```', 'after'].join('\n');
    assert.deepEqual(readMarkdown(markdown, LINE).blocks, [
      { type: 'code', value: 'first', lang: 'js' },
      p(long),
      { type: 'code', value: '  ```\nlast', lang: 'js' },
      p('after'),
    ]);
  }
});

test('a four-column marker after a cut stays inside a list item fence', () => {
  const listCode = (value) => ({ type: 'list', ordered: false, items: [[{ type: 'code', value }]] });
  for (const [padding, indent] of [[1, '    '], [1, '\t  '], [3, '    ']]) {
    const content = X(padding + 1, ' ');
    const long = content + X(41);
    const start = ['-' + X(padding, ' ') + '```js', `${content}first`, long];
    const marker = indent + '```';
    const closer = content + '   ```';
    assert.deepEqual(readMarkdown([...start, content + marker, `${content}last`, closer, 'after'].join('\n'), LINE).blocks, [
      listCode('first'), p(long), listCode(`${marker}\nlast`), p('after'),
    ]);
    assert.deepEqual(readMarkdown([...start, closer, 'after'].join('\n'), LINE).blocks, [listCode('first'), p(long), p('after')]);
  }
});

test('a four-column marker after a cut stays inside a blockquote fence', () => {
  const long = `> ${X(41)}`;
  const quote = (value) => ({ type: 'blockquote', content: [t(value)] });
  const start = ['> ```js', '> first', long];
  const closer = '>    ```';
  for (const marker of ['>     ```', '> \t  ```', '>\t  ```']) {
    const markdown = [...start, marker, '> last', closer, 'after'].join('\n');
    assert.deepEqual(readMarkdown(markdown, LINE).blocks, [quote('first'), p(long), quote('```\nlast'), p('after')]);
  }
  assert.deepEqual(readMarkdown([...start, closer, 'after'].join('\n'), LINE).blocks, [quote('first'), p(long), p('after')]);
});

test('a marker at the start of indented code does not reopen after a cut', () => {
  const long = X(41);
  assert.deepEqual(readMarkdown(['', '    ```js', long, 'after'].join('\n'), LINE).blocks, [
    { type: 'code', value: '```js' }, p(long), p('after'),
  ]);
});

test('an indented code marker after a paragraph and a blank line is kept once', () => {
  const long = X(41);
  for (const code of [['    ```js'], ['    first', '    ```js']]) {
    const markdown = ['before', '', ...code, long, 'after'].join('\n');
    assert.deepEqual(readMarkdown(markdown, LINE).blocks, [
      p('before'), { type: 'code', value: code.map((line) => line.slice(4)).join('\n') }, p(long), p('after'),
    ]);
  }
});

test('indented code in quotes and list continuations keeps its literal fence marker once across a cut', () => {
  const limits = { ...NO_LIMIT, lineBytes: 24 };
  for (const [head, indent] of [
    [[], '>     '], [[], '>\t  '],
    [['- item', ''], '      '], [['- item', ''], '\t  '],
    [['> - item', '>'], '>       '], [['> - item', '>'], '> \t    '],
    [['> 1.   item', '>'], '>          '],
    [['-', ''], '    '], [['- - -'], '    '], [['text', '2. item', ''], '    '],
  ]) {
    const before = [...head, indent + '~~~'].join('\n');
    const long = indent + X(25);
    const tail = indent + 'tail';
    const md = [before, long, tail].join('\n');
    const read = readMarkdown(md, limits);
    const headBlocks = readMarkdown(before).blocks;
    assert.deepEqual(read.blocks, [...headBlocks, p(long), ...readMarkdown(tail).blocks], JSON.stringify(md));
    assert.deepEqual(read.notices, [lineNotice(`/blocks/${headBlocks.length}`, head.length + 2)]);
  }
});

test('a closer three columns inside a continued list item ends its fence across a cut', () => {
  const limits = { ...NO_LIMIT, lineBytes: 24 };
  const em = { type: 'em', children: [t('outside')] };
  const quote = (...content) => ({ type: 'blockquote', content });
  const long = '>   ' + X(25);
  const start = ['> - item', '>   ~~~', long];
  const end = ['>      ~~~', '>   *outside*'];
  assert.deepEqual(readMarkdown([...start, ...end].join('\n'), limits).blocks, [quote(t('item')), p(long), quote(em)]);
  assert.deepEqual(readMarkdown([...start, '>   inside', ...end].join('\n'), limits).blocks, [
    quote(t('item')), p(long), quote(t('inside\noutside')),
  ]);

  // Tabs and list-marker padding determine the content column. The opener's own indent
  // is two more columns, so reopening must preserve both when reading the code.
  const listLong = '\t ' + X(25);
  const md = ['10.\t item', '\t   ~~~js', listLong, '\t    inside', '\t    ~~~', '\t *outside* [0]'].join('\n');
  const { blocks, notices } = readMarkdown(md, limits);
  assert.deepEqual(blocks.slice(1), [
    p(listLong), { type: 'list', ordered: true, start: 10, items: [[{ type: 'code', value: ' inside' }, t(' '), em, t(' [0]')]] },
  ]);
  assert.deepEqual(notices, [lineNotice('/blocks/1', 3)]);
});

test('an ordered list after a reference definition reopens its fence across a cut', () => {
  const long = '   ' + X(25);
  const lines = ['[r]: /a', '2. ~~~', long, '   tail', '   ~~~', '*after*'];
  const { blocks, notices } = readMarkdown(lines.join('\n'), { lineBytes: 24 });
  assert.deepEqual(blocks, [
    p(long),
    { type: 'list', ordered: true, start: 2, items: [[{ type: 'code', value: 'tail' }]] },
    { type: 'paragraph', content: [{ type: 'em', children: [t('after')] }] },
  ]);
  assert.deepEqual(notices, [lineNotice('/blocks/0', 3)]);

  for (const head of [['intro', lines[0]], ['[r]: /a invalid title']]) {
    const markdown = [...head, ...lines.slice(1, 4)].join('\n');
    assert.deepEqual(readMarkdown(markdown, { lineBytes: 24 }).blocks, [
      p([...head, '2. ~~~'].join(' ')), p(long), p('tail'),
    ]);
  }
});

const smallLineLimit = { lineBytes: 24 };
const emphasized = (value) => ({ type: 'paragraph', content: [{ type: 'em', children: [t(value)] }] });
const cutListFence = (head, marker) => {
  const indent = X(marker.length + 1, ' ');
  const long = indent + X(25);
  return { markdown: [...head, `${marker} ~~~`, long, indent + '*tail*', indent + '~~~', '*after*'].join('\n'), long };
};
const orderedFence = { type: 'list', ordered: true, start: 2, items: [[{ type: 'code', value: '*tail*' }]] };
const emojiLine = '   ' + X(6, '😀');
const cutOrderedFence = (prefix) => `${prefix}\n2. ~~~\n${emojiLine}\n   *tail*\n   ~~~\n*after*`;

test('a lazy list paragraph can resume at its item indent before a new list fence', () => {
  const { blocks, notices } = readMarkdown(cutOrderedFence('- a\nb\n    c'), smallLineLimit);
  assert.deepEqual(blocks, [
    { type: 'list', ordered: false, items: [[t('a b c')]] }, p(emojiLine), orderedFence, emphasized('after'),
  ]);
  assert.deepEqual(notices, [lineNotice('/blocks/1', 5)]);
});

test('a table ends before indented code and interrupts multiline reference lookahead', () => {
  const quoted = readMarkdown(cutOrderedFence('> |a|\n> |-|\n>     b\nc'), smallLineLimit);
  assert.deepEqual(quoted.blocks, [
    { type: 'blockquote', content: [t('a b')] }, p('c 2. ~~~'), p(emojiLine), emphasized('tail'),
    { type: 'code', value: '*after*' },
  ]);
  assert.deepEqual(quoted.notices, [lineNotice('/blocks/2', 6)]);

  const reference = readMarkdown(cutOrderedFence('[a\n| b |\n| - |\nwords]: /a\nc'), smallLineLimit);
  assert.deepEqual(reference.blocks, [
    p('[a'), { type: 'table', head: [[t('b')]], rows: [[[t('words]: /a')]], [[t('c')]]] },
    p(emojiLine), orderedFence, emphasized('after'),
  ]);
  assert.deepEqual(reference.notices, [lineNotice('/blocks/2', 7)]);
});

test('inline HTML keeps a quote paragraph open for a lazy line before a list fence', () => {
  const { blocks, notices } = readMarkdown(cutOrderedFence('> a\n> <b>\nc'), smallLineLimit);
  assert.deepEqual(blocks, [
    { type: 'blockquote', content: [t('a  c')] }, p(emojiLine), orderedFence, emphasized('after'),
  ]);
  assert.deepEqual(notices, [lineNotice('/blocks/1', 5)]);

  // Types 1–6 can interrupt an existing paragraph. Type 7 can only start a block.
  const openers = ['<pre>', '<!-- hi -->', '<?hi?>', '<!DOCTYPE html>', '<![CDATA[hi]]>', '<div>'];
  for (const prefix of [
    ...openers.map((html) => `> a\n> ${html}\nc`), '> <b>\nc', '> a\n> <div>\n> b\nc', '<b>\n- a\nb',
  ]) {
    const { blocks } = readMarkdown(cutOrderedFence(prefix), smallLineLimit);
    assert.deepEqual(blocks.slice(-3, -1), [p(emojiLine), emphasized('tail')], prefix);
  }
});

test('standalone equals and double dashes keep a fence after inline HTML across a cut', () => {
  const long = X(25);
  for (const head of [
    [], ['text', ''], ['# heading'], ['heading', '='], ['heading', '-'],
    ['<!-- closed -->'], ['<div>', ''], ['***'], ['___'], ['---'], ['```', '```'],
    ['[r]: /a'], ['    code'],
  ]) {
    for (const marker of ['=', '== \t', '--', ' -- \t']) {
      const markdown = [...head, marker, '<b>', '~~~', long, '*t*'].join('\n');
      const { blocks, notices } = readMarkdown(markdown, smallLineLimit);
      assert.deepEqual(blocks.slice(-2), [p(long), { type: 'code', value: '*t*' }], markdown);
      assert.deepEqual(notices, [lineNotice(`/blocks/${blocks.length - 2}`, head.length + 4)], markdown);
    }
  }
});

test('standalone HTML consumes fence markers after Setext headings, empty items and thematic breaks', () => {
  const long = X(25);
  for (const head of [
    ['title', '='], ['title', '-'], ['title', '--'], ['title', '---'],
    ['-'], ['---'], ['___'], ['# heading', '-'], ['text', '', '-'],
  ]) {
    const markdown = [...head, '<b>', '~~~', long, '*t*'].join('\n');
    const { blocks } = readMarkdown(markdown, smallLineLimit);
    assert.deepEqual(blocks.slice(-2), [p(long), emphasized('t')], markdown);
  }
});

test('a reference definition can put its destination and title on later lines before a list fence', () => {
  for (const head of [
    ['[r]:', '/a'],
    ['[r]: /a', '"title"'],
    ['[r]:', '/a', '"title"'],
    ['[r]: /a', '"title', 'continues"'],
  ]) {
    const { markdown, long } = cutListFence(head, '2.');
    const { blocks, notices } = readMarkdown(markdown, smallLineLimit);
    assert.deepEqual(blocks, [p(long), orderedFence, emphasized('after')], markdown);
    assert.deepEqual(notices, [lineNotice('/blocks/0', head.length + 2)], markdown);
  }

  for (const [head, paragraph] of [
    [['[r]:', '[not a destination]'], '[r]: [not a destination]'],
    [['[r]: /a', '"unclosed title'], '"unclosed title'],
    [['intro', '[r]:', '/a'], 'intro [r]: /a'],
  ]) {
    const { markdown, long } = cutListFence(head, '2.');
    const { blocks, notices } = readMarkdown(markdown, smallLineLimit);
    assert.deepEqual(blocks.slice(0, 3), [p(`${paragraph} 2. ~~~`), p(long), emphasized('tail')], markdown);
    assert.deepEqual(notices, [lineNotice('/blocks/1', head.length + 2)], markdown);
  }
});

test('multiline reference labels before an ordered list fence keep the code after a cut', () => {
  for (const head of [
    ['[two', 'words]: /a'],
    ['[two', 'words]:', '/a'],
    ['[two', 'words]: /a "title', 'continues"'],
    ['[two', 'words]:', '/a', '"title', 'continues"'],
    ['[two\\[', 'words\\]]: /a'],
    ['[two\\', 'words]: /a'],
    ['> [two', 'words]: /a'],
    ['> [two', '>     words]: /a'],
    ['>> [two', '>> words]:', '>> /a', '>> "title', '>> continues"'],
    ['- [two', 'words]: /a'],
    ['> - [two', '>   words]:', '>   /a', '>   "title', '>   continues"'],
  ]) {
    const { markdown, long } = cutListFence(head, '2.');
    const { blocks, notices } = readMarkdown(markdown, smallLineLimit);
    assert.deepEqual(blocks, [p(long), orderedFence, emphasized('after')], markdown);
    assert.deepEqual(notices, [lineNotice('/blocks/0', head.length + 2)], markdown);
  }
});

test('multiline reference labels leave room for a fence in the same quote or list item', () => {
  const quote = { type: 'blockquote', content: [t('*tail*')] };
  const list = { type: 'list', ordered: false, items: [{ content: [], children: [orderedFence] }] };
  for (const [marker, prefix, block] of [['> ', '> ', quote], ['- ', '  ', list]]) {
    const head = [marker + '[two', ...['words]:', '/a', '"title', 'continues"'].map((line) => prefix + line)];
    const long = prefix + '   ' + X(25);
    const markdown = [...head, prefix + '2. ~~~', long, prefix + '   *tail*', prefix + '   ~~~', '*after*'].join('\n');
    const { blocks, notices } = readMarkdown(markdown, smallLineLimit);
    assert.deepEqual(blocks, [p(long), block, emphasized('after')], markdown);
    assert.deepEqual(notices, [lineNotice('/blocks/0', head.length + 2)], markdown);
  }
});

test('multiline reference labels reject blank lines, unescaped inner brackets, and labels past 999 characters', () => {
  // Each emoji is one label character and four bytes. The newline also counts.
  const headAtLimit = ['[' + X(499, '😀'), X(499, '😀') + ']: /a'];
  const limits = { lineBytes: 2004 };
  const long = '   ' + X(2005);
  const fence = ['2. ~~~', long, '   *tail*', '   ~~~', '*after*'];
  const atLimit = readMarkdown([...headAtLimit, ...fence].join('\n'), limits);
  assert.deepEqual(atLimit.blocks, [p(long), orderedFence, emphasized('after')]);
  for (const head of [
    ['[two', '', 'words]: /a'],
    ['[two', '   ', 'words]: /a'],
    ['[two', 'words[inside]]: /a'],
    ['[two', 'words\\]: /a'],
    ['[', ' ]: /a'],
    [headAtLimit[0] + 'a', headAtLimit[1]],
  ]) {
    const { blocks } = readMarkdown([...head, ...fence].join('\n'), limits);
    assert.deepEqual(blocks.slice(-3, -1), [p(long), emphasized('tail')], head.join('\n'));
  }
});

test('lazy blockquote lines before ordered and unordered list fences stay in their quote', () => {
  const unorderedFence = { type: 'list', ordered: false, items: orderedFence.items };
  for (const head of [['> a', 'b'], ['> > a', '> b', 'c']]) {
    const quote = { type: 'blockquote', content: [t(head.length === 2 ? 'a b' : 'a b c')] };
    for (const [marker, list] of [['2.', orderedFence], ['-', unorderedFence]]) {
      const { markdown, long } = cutListFence(head, marker);
      const { blocks, notices } = readMarkdown(markdown, smallLineLimit);
      assert.deepEqual(blocks, [quote, p(long), list, emphasized('after')], markdown);
      assert.deepEqual(notices, [lineNotice('/blocks/1', head.length + 2)], markdown);
    }
  }
});

test('an indented quote paragraph continuation can be followed by a lazy line before a list fence', () => {
  const quote = (value) => ({ type: 'blockquote', content: [t(value)] });
  for (const [head, block] of [
    [['> a', '>     b', 'c'], quote('a b c')],
    [['>> a', '>>     b', 'c'], quote('a b c')],
    [['> > a', '> >     b', '> c', 'd'], quote('a b c d')],
    [['> a', '>\t   b', 'c'], quote('a b c')],
    [['> - a', '>       b', 'c'], quote('a b c')],
    [['- > a', '  >     b', 'c'], { type: 'list', ordered: false, items: [[t('a b c')]] }],
    [['> a', '>     # b', 'c'], quote('a # b c')],
  ]) {
    const { markdown, long } = cutListFence(head, '2.');
    const { blocks, notices } = readMarkdown(markdown, smallLineLimit);
    assert.deepEqual(blocks, [block, p(long), orderedFence, emphasized('after')], markdown);
    assert.deepEqual(notices, [lineNotice('/blocks/1', head.length + 2)], markdown);
  }
  for (const head of [['>>     b', 'c'], ['> a', '>', '>     b', 'c']]) {
    const { markdown, long } = cutListFence(head, '2.');
    const { blocks } = readMarkdown(markdown, smallLineLimit);
    assert.deepEqual(blocks.slice(1, 4), [p('c 2. ~~~'), p(long), emphasized('tail')], markdown);
  }
});

test('reference, table and lazy paragraph fence replays scale with the number of cases', (context) => {
  const sample = [
    cutListFence(['[two', 'words]: /a'], '2.').markdown,
    cutListFence(['> - [two', '>   words]:', '>   /a', '>   "title', '>   continues"'], '2.').markdown,
    cutListFence(['> a', '>     b', 'c'], '2.').markdown,
    cutListFence(['>> a', '>>     b', 'c'], '2.').markdown,
    cutOrderedFence('- a\nb\n    c'),
    // The false replay leaves the standalone ~~~ after *tail* as an opener.
    `${cutOrderedFence('> |a|\n> |-|\n>     b\nc')}\n~~~`,
    cutOrderedFence('[a\n| b |\n| - |\nwords]: /a\nc'),
    cutOrderedFence('> a\n> <b>\nc'),
  ].join('\n\n') + '\n\n';
  const limits = { ...IMPORT_WORK, ...smallLineLimit };
  const firstWork = planText(sample, limits).work;
  const workPerSample = planText(sample.repeat(2), limits).work - firstWork;
  for (const count of [1000, 2000, 4000, 8000]) {
    const samples = count / 8;
    const markdown = sample.repeat(samples);
    const { work, blocks, notices } = readMarkdown(markdown, limits);
    assert.equal(work, firstWork + workPerSample * (samples - 1));
    assert.equal(blocks.filter((block) => block.type === 'list' && block.items[0][0]?.value === '*tail*').length, samples * 7);
    assert.deepEqual(notices.filter((notice) => notice.rule !== 'line'), []);
    context.diagnostic(`${count} cases (${Buffer.byteLength(markdown)} bytes): ${work} work`);
  }
});

test('reopening an indented quote fence keeps its list content column', () => {
  const long = '  > ' + X(25);
  const lines = ['- item', '   > ~~~', long, '  > tail', '  > ~~~', '  > *after*'];
  const { blocks, notices } = readMarkdown(lines.join('\n'), { lineBytes: 24 });
  assert.deepEqual(blocks, [
    { type: 'list', ordered: false, items: [[t('item ')]] },
    p(long),
    { type: 'list', ordered: false, items: [[t('tail\nafter')]] },
  ]);
  assert.deepEqual(notices, [lineNotice('/blocks/1', 3)]);
});

test('fence replays fit the planned work on a fresh or shared meter', () => {
  const limits = { ...NO_LIMIT, lineBytes: 15 };
  const quote = (value) => ({ type: 'blockquote', content: [t(value)] });
  const long = '> ' + X(14);
  const md = ['> ~~~jjjjjjjjjj', '>     ~~~', long, '> a', long, '> a', '> ~~~'].join('\n');
  const plan = planText(md, limits);
  const parsed = readPlan(plan, limits);
  assert.equal(parsed.parsed, 146);
  assert.ok(plan.work >= parsed.parsed);
  assert.deepEqual(parsed.blocks, [quote('~~~'), p(long), quote('a'), p(long), quote('a')]);

  for (const prior of [0, 11]) {
    for (const budget of [144, plan.work - 1, plan.work]) {
      const meter = workMeter({ ...limits, budget: budget + prior });
      meter.spend(prior);
      const cutPlan = planText(md, { ...limits, budget });
      const expected = readPlan(cutPlan, limits);
      const read = readMarkdown(md, meter);
      assert.ok(expected.parsed <= Math.min(budget, cutPlan.work));
      assert.deepEqual(netNotices(read), []);
      assert.deepEqual(read.blocks, expected.blocks);
      assert.deepEqual(read.notices, expected.notices);
      assert.equal(read.work, prior + cutPlan.work);
      assert.equal(meter.spent, read.work);
      assert.equal(meter.over, budget < plan.work);
    }
  }
});

test('past the budget, open containers close at the cut line, and the rest of the text is one plain top-level paragraph with one budget notice', () => {
  // A list too deep to read is cut at its own line: the whole text is one paragraph.
  const huge = `${X(100_000, '- ')}a0\n\nb0\n\n${X(300, '> ')}c0`;
  const { blocks, notices } = readMarkdown(huge);
  assert.deepEqual(notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/0', line: 1, lines: 5 }]);
  assert.deepEqual(blocks, [p(`${X(100_000, '- ')}a0 b0 ${X(300, '> ')}c0`.replace(/\s+/g, ' ').trim())]);
  // Cut inside a list: the lines read before the cut are a list; b0 and the quote are in the plain rest.
  const deepItems = Array.from({ length: 120 }, (_, i) => `${X(300, '- ')}a${i}`).join('\n');
  const mid = readMarkdown(`${deepItems}\n\nb0\n\n${X(300, '> ')}c0`);
  assert.deepEqual(mid.blocks.map((b) => b.type), ['list', 'paragraph']);
  // Each of the 58 items read is 300 lists deep: the list 99 deep under it keeps the rest as text, and says so.
  const kept = Array.from({ length: 58 }, (_, i) => ({ code: 'nesting_kept_as_text', path: `/blocks/0/items/${i}/children/0${'/items/0/children/0'.repeat(98)}`, line: i + 1, lines: 1 }));
  assert.deepEqual(mid.notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/1', line: 59, lines: 66 }, ...kept]);
  assert.match(mid.blocks[1].content[0].value, /^- - .* a58 .* a119 b0 > > .* c0$/);
});

test('limits left out come from IMPORT_WORK: a budget alone still names its notice, and a line bound alone keeps the budget', () => {
  const { notices } = readMarkdown('aaaa\nbbbb\ncccc\ndddd', { budget: 10 });
  assert.ok(notices.length > 0);
  for (const n of notices) assert.equal(n.code, 'import_work_spent');
  assert.ok(notices.some((n) => n.rule === 'budget'));
  // The text past 16,000,000 work from the budget test, with only lineBytes given (its lines are shorter).
  const huge = `${X(100_000, '- ')}a0\n\nb0\n\n${X(300, '> ')}c0`;
  assert.deepEqual(readMarkdown(huge, { lineBytes: 1_000_000 }).notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/0', line: 1, lines: 5 }]);
  // A budget given as undefined (an options object built from an unset variable) is left out too.
  assert.deepEqual(readMarkdown(huge, { budget: undefined, lineBytes: 1_000_000 }).notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/0', line: 1, lines: 5 }]);
  // So is a budget that is NaN (Number() of an unset variable) or not a number: it cuts where IMPORT_WORK's budget does.
  for (const budget of [NaN, '10', null]) {
    assert.deepEqual(readMarkdown(huge, { budget, lineBytes: 1_000_000 }).notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/0', line: 1, lines: 5 }], String(budget));
  }
  assert.deepEqual(readMarkdown('a\nb', { budget: NaN }), readMarkdown('a\nb'));
});

test('the budget notice ends at the text\'s last line: a final newline adds no line to it', () => {
  for (const md of ['a\nb\n', 'a\nb']) {
    const budget = readMarkdown(md, { budget: 1 }).notices.filter((n) => n.rule === 'budget');
    assert.equal(budget.length, 1, JSON.stringify(md));
    assert.equal(budget[0].line + budget[0].lines - 1, 2, JSON.stringify(md));
  }
});

test('the fall-back notice counts lines as markdown-it does: CRLF and a lone CR end a line', () => {
  // A budget whose read throws throws inside the read: the read falls back.
  const planted = { get budget() { throw new Error('a planted throw'); } };
  for (const md of ['a\rb\rc', 'a\r\nb\r\nc\r\n', 'a\rb\nc\r']) {
    assert.deepEqual(readMarkdown(md, planted).notices, [{ code: 'import_fell_back', path: '/blocks/0', line: 1, lines: 3 }], JSON.stringify(md));
  }
});

test('one meter per import: the limits merged as readMarkdown merges them, spend says whether the work is within the budget', () => {
  assert.deepEqual(importLimits({ budget: NaN, lineBytes: undefined }), { ...IMPORT_WORK });
  assert.deepEqual(importLimits({ budget: 10 }), { ...IMPORT_WORK, budget: 10 });
  const meter = workMeter({ budget: 10 });
  assert.equal(workMeter(meter), meter, 'a meter handed on is the same meter');
  assert.deepEqual([meter.spend(4), meter.spend(6), meter.over, meter.spend(1), meter.over], [true, true, false, false, true]);
  assert.equal(meter.stop, Infinity);
});

test('one meter per import: the Liquid, Pandoc and MDX passes are charged what they write, and one that runs out stops with the budget notice', () => {
  const words = (blocks) => JSON.stringify(blocks).match(/"value":"[^"]*"/g).join(' ');
  // A Pandoc simple table: read as one, within the budget; with a budget the rewrite passes, the parse has none left.
  const pandoc = 'intro\n\n  a   b\n  --- ---\n  1   2\n\nafter words\n\nlast';
  assert.deepEqual(readMarkdown(pandoc).blocks.map((b) => b.type), ['paragraph', 'table', 'paragraph', 'paragraph']);
  assert.ok(readMarkdown(pandoc).work > planText(pandoc).work, 'the rewritten lines are counted');
  const cut = readMarkdown(pandoc, { budget: 30 });
  assert.deepEqual(cut.notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/0', line: 1, lines: 9 }]);
  for (const w of ['intro', 'a', 'b', '1', '2', 'after words', 'last']) assert.match(words(cut.blocks), new RegExp(`\\b${w}\\b`));
  // A Liquid hint's body: the pass stops where the budget runs out, and the parse keeps the rest as plain text from there.
  const liquid = '{% hint style="info" %}\none\ntwo\n{% endhint %}\n\nmore';
  assert.deepEqual(readMarkdown(liquid, { budget: 60 }), {
    blocks: [{ type: 'callout', tone: 'info', content: [t('one')] }, p('two more')],
    notices: [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/1', line: 3, lines: 4 }],
    work: 90,
  });
  // An MDX tab: the notice names the MDX's own lines.
  const mdx = readMdx('<Tabs>\n<TabItem label="a">\n\nx\n\ny\n\n</TabItem>\n</Tabs>\n\nend', { budget: 10 });
  assert.deepEqual(mdx.notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/0', line: 2, lines: 10 }]);
  assert.deepEqual(mdx.blocks, [p('=== "a" x y end')]);
});

test('one meter per import: every text importer takes the same limits and keeps the rest as plain text with the budget notice from the block that passed it, never throwing', () => {
  const notice = (path, line, lines) => [{ code: 'import_work_spent', rule: 'budget', path, line, lines }];
  const adoc = fromAsciiDoc('= T\n\npara one\n\n== Sec\n\npara *two*\n\nthree', { budget: 20 });
  assert.deepEqual(adoc.doc.blocks.at(-1), p('para *two* three'));
  assert.deepEqual(adoc.notices, notice('/blocks/1', 5, 5), 'from the block that passed the budget');
  const rst = fromRst('Title\n=====\n\npara one\n\npara *two*\n\nthree', { budget: 20 });
  assert.deepEqual(rst.doc.blocks.at(-1), p('para *two* three'));
  assert.deepEqual(rst.notices, notice('/blocks/0', 4, 5));
  const tex = fromLatex('\\section{A}\npara one\n\npara two\n\nthree', { budget: 60 });
  assert.deepEqual(tex.doc.blocks.at(-1), p('para two three'));
  assert.deepEqual(tex.notices, notice('/blocks/1', 2, 5));
  const wiki = fromWikitext('== A ==\npara one\n\npara two\n\nthree', { budget: 20 });
  assert.deepEqual(wiki.doc.blocks.at(-1), p('para two three'));
  assert.deepEqual(wiki.notices, notice('/blocks/1', 2, 5));
  const page = '<h2>A</h2>\n<p>one</p>\n<p>two</p>';
  assert.deepEqual(readHtml(page, { limits: { budget: 20 } }), { blocks: [p('A one two')], notices: notice('/blocks/0', 1, 3) });
  const html = readHtml(page, { limits: { budget: 34 } });
  assert.deepEqual(html, { blocks: [{ type: 'heading', level: 2, content: [t('A')] }, p('one two')], notices: notice('/blocks/1', 2, 2) });
  const outline = fromOutliner('- a\n- b\n  - c', { budget: 5 });
  assert.deepEqual(outline.notices, notice('/blocks/1', 2, 3));
  // Within the budget nothing is cut; limits that throw when read count as left out.
  const planted = { get budget() { throw new Error('a planted throw'); } };
  for (const [read, text] of [[fromAsciiDoc, 'a *b*'], [fromRst, 'a *b*'], [fromLatex, 'a \\emph{b}'], [fromWikitext, "a ''b''"], [fromConfluence, '<p>a <em>b</em></p>']]) {
    assert.deepEqual(read(text, planted), read(text));
    assert.deepEqual(read(text, { budget: 1000 }), read(text));
  }
  assert.deepEqual(readHtml('<p>a</p>', { limits: planted }), readHtml('<p>a</p>'));
});

test('readHtml reads its options where it catches: a getter that throws counts as left out', () => {
  const throwing = { get limits() { throw new Error('a planted throw'); }, get wholePage() { throw new Error('a planted throw'); } };
  assert.deepEqual(readHtml('<p>a</p>', throwing), readHtml('<p>a</p>'));
});
