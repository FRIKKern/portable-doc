// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DEPTH } from '@portable-doc/validate';
import { analyzeTuiSurface } from '@portable-doc/cli/tui-surface';

const text = (value) => ({ type: 'text', value });
const heading = (level, title) => ({ type: 'heading', level, content: [text(title)] });
const paragraph = (id, words = id) => ({ type: 'paragraph', id, text: words });
const find = (viewport, path) => viewport.checks.find((check) => check.path === path);

test('audits the three standard widths with one authored reading order and no edits', () => {
  const blocks = [heading(1, 'Dispatch'), {
    type: 'section', layout: { mode: 'grid' }, blocks: [
      { ...heading('2', 'Preparation'), order: 2 },
      { type: 'columns', columns: [[paragraph('left')], [paragraph('right')]] },
      {
        type: 'card', id: 'bound-card', slots: {
          action: [paragraph('link')], body: [heading(3, 'Checklist')], title: [paragraph('title')],
          media: [{ id: 'diagram-image', alt: 'Routing diagram', src: 'routing.png' }],
        },
      },
      { type: 'callout', id: 'notice', collapsed: true, content: [text('Read this first')], slots: { body: [paragraph('more')] } },
    ],
  }];
  const original = structuredClone(blocks);
  const result = analyzeTuiSurface({ format: 'portableDoc', blocks });
  assert.equal(result.stage1.ok, true);
  assert.deepEqual(result, analyzeTuiSurface(blocks));
  const slots = blocks[1].blocks[2].slots;
  const reordered = structuredClone(blocks);
  reordered[1].blocks[2].slots = { media: slots.media, title: slots.title, body: slots.body, action: slots.action };
  assert.deepEqual(analyzeTuiSurface(reordered), result);
  assert.deepEqual(blocks, original);
  assert.deepEqual(result.stage1.viewports.map(({ columns, rows, kin }) => [columns, rows, kin]), [
    [80, 24, 'compact'], [100, 32, 'wide'], [160, 48, 'wide'],
  ]);
  assert.deepEqual(result.stage1.readingOrder.map(({ path, type, id }) => [path, type, id]), [
    ['/blocks/0', 'heading', undefined],
    ['/blocks/1', 'section', undefined],
    ['/blocks/1/blocks/0', 'heading', undefined],
    ['/blocks/1/blocks/1', 'columns', undefined],
    ['/blocks/1/blocks/1/columns/0/0', 'paragraph', 'left'],
    ['/blocks/1/blocks/1/columns/1/0', 'paragraph', 'right'],
    ['/blocks/1/blocks/2', 'card', 'bound-card'],
    ['/blocks/1/blocks/2/slots/media/0', 'image', 'diagram-image'],
    ['/blocks/1/blocks/2/slots/title/0', 'paragraph', 'title'],
    ['/blocks/1/blocks/2/slots/body/0', 'heading', undefined],
    ['/blocks/1/blocks/2/slots/action/0', 'paragraph', 'link'],
    ['/blocks/1/blocks/3', 'callout', 'notice'],
    ['/blocks/1/blocks/3/slots/body/0', 'paragraph', 'more'],
  ]);
});

test('walks figure, list, tabs, steps and legacy children without visiting inline nodes or alias copies', () => {
  const { stage1 } = analyzeTuiSurface([
    { type: 'figure', child: { type: 'image', alt: 'Badge' } },
    { type: 'ordered-list', items: [{ content: [text('One')], children: [paragraph('nested')] }] },
    { type: 'tabs', tabs: [{ blocks: [paragraph('first')] }, { blocks: [paragraph('second')] }] },
    { type: 'steps', steps: [{ blocks: [], children: [paragraph('legacy')] }] },
    { type: 'expandable', children: [paragraph('inside')] },
    { type: 'terminal', children: [paragraph('current')], blocks: [paragraph('alias')] },
  ]);
  assert.deepEqual(stage1.readingOrder.map(({ path }) => path), [
    '/blocks/0', '/blocks/0/child', '/blocks/1', '/blocks/1/items/0/children/0',
    '/blocks/2', '/blocks/2/tabs/0/blocks/0', '/blocks/2/tabs/1/blocks/0',
    '/blocks/3', '/blocks/3/steps/0/children/0', '/blocks/4', '/blocks/4/children/0',
    '/blocks/5', '/blocks/5/children/0',
  ]);
  assert.deepEqual(stage1.images, [{ path: '/blocks/0/child', kind: 'alt', text: '[Image] Badge' }]);
});

test('checks heading levels across containers and allows a fragment to start below level one', () => {
  const { stage1 } = analyzeTuiSurface([
    { type: 'h2', level: 6, text: 'Fragment' },
    { type: 'callout', slots: { body: [heading(4, 'Skipped')] } },
    heading(2, 'Reset'),
    heading(3, ' '),
    heading('5', 'Still skipped'),
    heading('0x2', 'Invalid level'),
    { type: 'heading', content: [{ type: 'link', href: '#heading', children: [text('Default level')] }] },
    { type: 'h3', text: 'Next level' },
  ]);
  assert.equal(stage1.ok, false);
  assert.deepEqual(stage1.headings.map(({ level, text: title }) => [level, title]), [
    [2, 'Fragment'], [4, 'Skipped'], [2, 'Reset'], [3, ''], [5, 'Still skipped'],
    [2, 'Invalid level'], [2, 'Default level'], [3, 'Next level'],
  ]);
  assert.deepEqual(stage1.issues, [
    { rule: 'heading-jump', path: '/blocks/1/slots/body/0', from: 2, to: 4 },
    { rule: 'heading-empty', path: '/blocks/3' },
    { rule: 'heading-jump', path: '/blocks/4', from: 2, to: 5 },
    { rule: 'heading-level', path: '/blocks/5' },
  ]);
});

test('reads leaf substitutions in mark order and honors authored line breaks', () => {
  const tagged = { type: 'text', text: 'original', marks: ['strong', { type: 'tag', attrs: { name: 'tides' } }] };
  const aliased = { type: 'text', value: 'original', marks: [{ type: 'wikilink', alias: 'Weather' }, { type: 'tag', name: 'ignored' }] };
  const unaliased = { type: 'text', value: 'Map', marks: [{ type: 'wikilink' }, { type: 'tag', name: 'ignored' }] };
  const { stage1 } = analyzeTuiSurface([
    { type: 'heading', content: [tagged, { type: 'break' }, aliased, ' ', unaliased] },
    { type: 'callout', content: [text('x'.repeat(70)), { type: 'break' }, text('y'.repeat(70))] },
  ]);
  assert.equal(stage1.headings[0].text, '#tides Weather Map');
  assert.equal(find(stage1.viewports[0], '/blocks/0').naturalCells, 11);
  assert.equal(find(stage1.viewports[0], '/blocks/1').naturalCells, 70);
  assert.equal(stage1.ok, true);
});

test('reports unbreakable heading and paragraph text, including resolved bindings at nested paths', () => {
  const token = 'x'.repeat(79);
  const blocks = [
    heading(1, token),
    { type: 'h2', text: token },
    { type: 'callout', slots: { body: [{
      ...paragraph('bound', 'Legacy text'),
      content: [{ ...text('Fallback'), marks: [{ type: 'valueref', attrs: { resolved: token, fallback: 'Fallback' } }] }],
    }] } },
  ];
  const original = structuredClone(blocks);
  const { stage1 } = analyzeTuiSurface({ blocks });
  assert.equal(stage1.ok, false);
  assert.deepEqual(stage1.issues, []);
  const [compact, medium, wide] = stage1.viewports;
  const bodyPath = '/blocks/2/slots/body/0';
  assert.deepEqual(compact.issues, [
    { rule: 'heading-overflow', path: '/blocks/0', availableCells: 78, minimumCells: 79 },
    { rule: 'heading-overflow', path: '/blocks/1', availableCells: 78, minimumCells: 79 },
    { rule: 'paragraph-overflow', path: bodyPath, availableCells: 76, minimumCells: 79 },
  ]);
  assert.deepEqual(find(compact, bodyPath), {
    path: bodyPath, type: 'paragraph', availableCells: 76, naturalCells: 79, minimumCells: 79, status: 'overflows',
  });
  assert.deepEqual([medium, wide].map(({ ok, issues }) => [ok, issues]), [[true, []], [true, []]]);
  assert.equal(stage1.readingOrder[1].type, 'h2');
  assert.deepEqual(stage1.readingOrder.at(-1), { path: bodyPath, type: 'paragraph', id: 'bound' });
  assert.deepEqual(blocks, original);
});

test('ordinary wrapping passes for paragraphs and all recognized heading spellings', () => {
  const words = 'harbour '.repeat(11).trimEnd();
  const aliases = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
  const { stage1 } = analyzeTuiSurface([
    heading(1, words), ...aliases.map((type) => ({ type, text: words })), paragraph('notes', words),
  ]);
  assert.equal(stage1.ok, true);
  assert.deepEqual(stage1.viewports[0].checks.map(({ type, naturalCells, minimumCells, status }) => [type, naturalCells, minimumCells, status]), [
    ...['heading', ...aliases].map(() => ['heading', 87, 7, 'wraps']),
    ['paragraph', 87, 7, 'wraps'],
  ]);
  assert.deepEqual(stage1.viewports[0].issues, []);
});

test('checks quote text at the compact column boundary including the two-cell rail', () => {
  const { stage1 } = analyzeTuiSurface([
    { type: 'quote', text: 'x'.repeat(90) },
    { type: 'quote', content: [text('x'.repeat(76))] },
    { type: 'blockquote', text: 'x'.repeat(77) },
  ]);
  const [compact, medium, wide] = stage1.viewports;
  assert.equal(stage1.ok, false);
  assert.deepEqual(compact.checks.map(({ type, availableCells, minimumCells, status }) => [type, availableCells, minimumCells, status]), [
    ['quote', 76, 90, 'overflows'], ['quote', 76, 76, 'fits'], ['blockquote', 76, 77, 'overflows'],
  ]);
  assert.deepEqual(compact.issues, [
    { rule: 'quote-overflow', path: '/blocks/0', availableCells: 76, minimumCells: 90 },
    { rule: 'blockquote-overflow', path: '/blocks/2', availableCells: 76, minimumCells: 77 },
  ]);
  assert.equal(medium.ok, true);
  assert.equal(wide.ok, true);
});

test('checks list item text at its marker inset and before its child blocks', () => {
  const { stage1 } = analyzeTuiSurface([{
    type: 'list', items: [
      { text: 'x'.repeat(90), children: [{ type: 'quote', text: 'x'.repeat(75) }] },
      { text: 'x'.repeat(76) },
      { text: 'x'.repeat(77) },
    ],
  }]);
  const [compact, medium, wide] = stage1.viewports;
  assert.equal(stage1.ok, false);
  assert.deepEqual(compact.checks.map(({ path, availableCells, minimumCells, status }) => [path, availableCells, minimumCells, status]), [
    ['/blocks/0/items/0', 76, 90, 'overflows'],
    ['/blocks/0/items/0/children/0', 74, 75, 'overflows'],
    ['/blocks/0/items/1', 76, 76, 'fits'],
    ['/blocks/0/items/2', 76, 77, 'overflows'],
  ]);
  assert.deepEqual(compact.issues, [
    { rule: 'list-item-overflow', path: '/blocks/0/items/0', availableCells: 76, minimumCells: 90 },
    { rule: 'quote-overflow', path: '/blocks/0/items/0/children/0', availableCells: 74, minimumCells: 75 },
    { rule: 'list-item-overflow', path: '/blocks/0/items/2', availableCells: 76, minimumCells: 77 },
  ]);
  assert.equal(medium.ok, true);
  assert.equal(wide.ok, true);
});

test('ordinary wrapping passes for quote and list item prose', () => {
  const words = 'Follow the path along the harbour until you reach the old lighthouse near the end of the pier.';
  const { stage1 } = analyzeTuiSurface([
    { type: 'quote', text: words },
    { type: 'bulletList', items: [words, [text(words)], { content: [text(words)] }] },
  ]);
  const [compact] = stage1.viewports;
  assert.equal(stage1.ok, true);
  assert.deepEqual(compact.issues, []);
  assert.deepEqual(compact.checks.map(({ type, naturalCells, minimumCells, status }) => [type, naturalCells, minimumCells, status]), [
    ['quote', words.length, 10, 'wraps'],
    ...Array.from({ length: 3 }, () => ['list-item', words.length, 10, 'wraps']),
  ]);
});

test('applies Unicode breaks to quotes and list items within their insets', () => {
  const { stage1 } = analyzeTuiSurface([
    { type: 'quote', text: `${'x'.repeat(40)}\u00ad${'y'.repeat(40)}` },
    { type: 'list', items: [{ text: `${'x'.repeat(49)}\u00a0${'y'.repeat(49)}` }] },
  ]);
  const [compact] = stage1.viewports;
  assert.deepEqual(compact.checks, [
    { path: '/blocks/0', type: 'quote', availableCells: 76, naturalCells: 80, minimumCells: 41, status: 'wraps' },
    { path: '/blocks/1/items/0', type: 'list-item', availableCells: 76, naturalCells: 99, minimumCells: 99, status: 'overflows' },
  ]);
});

for (const emoji of ['🌊', '🏔️', '👨‍👩‍👧‍👦', '🇳🇴', '1️⃣']) {
  test(`wraps between ${emoji} graphemes`, () => {
    const { stage1 } = analyzeTuiSurface([paragraph('emoji', emoji.repeat(40))]);
    const [{ checks, issues }] = stage1.viewports;
    assert.deepEqual(checks[0], {
      path: '/blocks/0', type: 'paragraph', availableCells: 78, naturalCells: 80, minimumCells: 2, status: 'wraps',
    });
    assert.deepEqual(issues, []);
  });
}

test('wraps at a zero-width space without adding a cell', () => {
  const { stage1 } = analyzeTuiSurface([heading(1, `${'x'.repeat(40)}\u200b${'y'.repeat(40)}`)]);
  assert.deepEqual(stage1.viewports[0].checks[0], {
    path: '/blocks/0', type: 'heading', availableCells: 78, naturalCells: 80, minimumCells: 40, status: 'wraps',
  });
});

test('counts the soft hyphen cell only when wrapping at it', () => {
  const word = 'x'.repeat(40);
  const longWord = 'x'.repeat(78);
  const { stage1 } = analyzeTuiSurface([
    paragraph('soft-hyphen', `${word}\u00ad${'y'.repeat(40)}`),
    paragraph('hyphenated-overflow', `${longWord}\u00ady`),
    paragraph('unused-hyphen', `${longWord}\u00ad`),
  ]);
  assert.deepEqual(stage1.viewports[0].checks.map(({ naturalCells, minimumCells, status }) => [naturalCells, minimumCells, status]), [
    [80, 41, 'wraps'], [79, 79, 'overflows'], [78, 78, 'fits'],
  ]);
});

for (const [name, space] of [['no-break space', '\u00a0'], ['narrow no-break space', '\u202f']]) {
  test(`keeps text glued across a ${name}`, () => {
    const { stage1 } = analyzeTuiSurface([
      paragraph('joined-words', `${'x'.repeat(49)}${space}${'y'.repeat(49)}`),
      paragraph('joined-graphemes', `漢${space}🌊`),
    ]);
    const [compact, medium, wide] = stage1.viewports;
    assert.deepEqual([compact, medium].map(({ issues }) => issues), [
      [{ rule: 'paragraph-overflow', path: '/blocks/0', availableCells: 78, minimumCells: 99 }],
      [{ rule: 'paragraph-overflow', path: '/blocks/0', availableCells: 98, minimumCells: 99 }],
    ]);
    assert.deepEqual(wide.checks.map(({ naturalCells, minimumCells }) => [naturalCells, minimumCells]), [[99, 99], [5, 5]]);
    assert.deepEqual(wide.issues, []);
  });
}

test('preserves figure space and the legacy zero-width no-break space', () => {
  const { stage1 } = analyzeTuiSurface([
    paragraph('figure-space', `${'9\u2007'.repeat(39)}9`),
    paragraph('legacy-joiner', `${'9\ufeff'.repeat(78)}9`),
    paragraph('legacy-joiner-cjk', '漢\ufeff🌊'),
  ]);
  const [compact] = stage1.viewports;
  assert.deepEqual(compact.checks.map(({ naturalCells, minimumCells, status }) => [naturalCells, minimumCells, status]), [
    [79, 79, 'overflows'], [79, 79, 'overflows'], [4, 4, 'fits'],
  ]);
});

test('keeps word joiners zero-width and suppresses breaks beside them', () => {
  const { stage1 } = analyzeTuiSurface([
    heading(1, '🌊\u2060🌊\u2060🌊'),
    paragraph('joined-cjk', '漢\u2060字\u2060仮'),
    paragraph('joined-space', '漢 \u2060🌊'),
    paragraph('joined-soft-hyphen', '漢\u00ad\u2060🌊'),
    paragraph('zero-width-break', '漢\u200b\u2060🌊'),
  ]);
  const [compact] = stage1.viewports;
  assert.deepEqual(compact.checks.map(({ naturalCells, minimumCells }) => [naturalCells, minimumCells]), [
    [6, 6], [6, 6], [5, 5], [4, 4], [4, 2],
  ]);
});

test('checks joined emoji in quotes against the rail inset', () => {
  const { stage1 } = analyzeTuiSurface([{ type: 'quote', text: `${'🌊\u2060'.repeat(38)}🌊` }]);
  const [compact] = stage1.viewports;
  assert.deepEqual(compact.checks, [
    { path: '/blocks/0', type: 'quote', availableCells: 76, naturalCells: 78, minimumCells: 78, status: 'overflows' },
  ]);
});

test('keeps opening and closing brackets attached to emoji', () => {
  const { stage1 } = analyzeTuiSurface([
    paragraph('bracketed-emoji', `(${'🌊'.repeat(40)})`),
    paragraph('opening-bracket', '(🌊'),
    paragraph('closing-bracket', '🌊)'),
    paragraph('single-bracketed-emoji', '(🌊)'),
    paragraph('wide-brackets', '〔🌊〕'),
  ]);
  const [compact] = stage1.viewports;
  assert.deepEqual(compact.checks.map(({ naturalCells, minimumCells }) => [naturalCells, minimumCells]), [
    [82, 3], [3, 3], [3, 3], [4, 4], [6, 6],
  ]);
});

test('wraps between adjacent bracketed groups unless joined', () => {
  const { stage1 } = analyzeTuiSurface([
    paragraph('adjacent-groups', '(🌊)(🔥)'.repeat(15)),
    paragraph('joined-groups', '(🌊)\u2060(🔥)'),
  ]);
  assert.deepEqual(stage1.viewports.map(({ checks }) => checks.map(({ naturalCells, minimumCells, status }) => (
    [naturalCells, minimumCells, status]
  ))), [
    [[120, 4, 'wraps'], [8, 8, 'fits']],
    [[120, 4, 'wraps'], [8, 8, 'fits']],
    [[120, 4, 'fits'], [8, 8, 'fits']],
  ]);
});

test('keeps punctuation with adjacent emoji and CJK graphemes', () => {
  const { stage1 } = analyzeTuiSurface([
    paragraph('trailing-punctuation', '🌊!'),
    paragraph('curly-quotes', '“🌊”'),
    paragraph('cjk-brackets', '「漢字」'),
    paragraph('cjk-sentence-boundary', '「漢字」を読む。「漢字」'),
  ]);
  const [compact] = stage1.viewports;
  assert.deepEqual(compact.checks.map(({ naturalCells, minimumCells }) => [naturalCells, minimumCells]), [
    [3, 3], [4, 4], [8, 4], [24, 4],
  ]);
});

test('keeps curly and straight quotes attached across grapheme boundaries', () => {
  const { stage1 } = analyzeTuiSurface([
    paragraph('quote-before-bracket', 'say ”(x)'),
    paragraph('bracket-before-quote', ')“x'),
    paragraph('adjacent-quotes', '“🌊”“🔥”'),
    paragraph('double-quotes', '"🌊"'),
    paragraph('single-quotes', "'🌊'"),
    paragraph('quotes-next-to-cjk', '漢“字”漢'),
  ]);
  const [compact] = stage1.viewports;
  assert.deepEqual(compact.checks.map(({ naturalCells, minimumCells }) => [naturalCells, minimumCells]), [
    [8, 4], [3, 3], [8, 8], [4, 4], [4, 4], [8, 8],
  ]);
});

test('preserves ordinary breaks in English around apostrophes and quoted words', () => {
  const { stage1 } = analyzeTuiSurface([
    paragraph('contraction', "don't go"),
    paragraph('contraction-with-quotes', `it's "fine"`),
    paragraph('single-quoted-word', "say 'hello'"),
    { type: 'paragraph', content: [{ ...text('config.get("theme")'), marks: [{ type: 'code' }] }] },
    paragraph('sentence-before-bracket', 'word.(x)'),
  ]);
  const [compact] = stage1.viewports;
  assert.deepEqual(compact.checks.map(({ naturalCells, minimumCells }) => [naturalCells, minimumCells]), [
    [8, 5], [11, 6], [11, 7], [19, 19], [8, 8],
  ]);
});

test('keeps strict Japanese nonstarters with the preceding grapheme', () => {
  const { stage1 } = analyzeTuiSurface([
    paragraph('small-hiragana', 'ちょっと'),
    paragraph('bracketed-small-hiragana', '…（かっこ）…'),
    paragraph('small-katakana', 'キャット'),
    paragraph('halfwidth-small-katakana', 'ｶｯｺ'),
    paragraph('prolonged-sound-mark', 'コー'),
  ]);
  const [compact] = stage1.viewports;
  assert.deepEqual(compact.checks.map(({ naturalCells, minimumCells }) => [naturalCells, minimumCells]), [
    [8, 6], [12, 6], [8, 6], [3, 2], [4, 4],
  ]);
});

test('trims leading prose space after a BOM', () => {
  const { stage1 } = analyzeTuiSurface([paragraph('bom', '\ufeff hello')]);
  const [compact] = stage1.viewports;
  assert.deepEqual(compact.checks.map(({ naturalCells, minimumCells }) => [naturalCells, minimumCells]), [[5, 5]]);
});

test('CPU cost grows below a quadratic budget for adjacent bracketed groups', (t) => {
  const small = [paragraph('small', '(🌊)(🔥)'.repeat(512))];
  const large = [paragraph('large', '(🌊)(🔥)'.repeat(4096))];
  analyzeTuiSurface(small);
  analyzeTuiSurface(large);
  const cpuMicros = (blocks) => {
    const started = process.cpuUsage();
    analyzeTuiSurface(blocks);
    analyzeTuiSurface(blocks);
    const { user, system } = process.cpuUsage(started);
    return user + system;
  };
  const smallTimes = [];
  const largeTimes = [];
  for (let run = 0; run < 3; run += 1) {
    smallTimes.push(cpuMicros(small));
    largeTimes.push(cpuMicros(large));
  }
  const [smallCpu, largeCpu] = [smallTimes, largeTimes].map((times) => times.sort((a, b) => a - b)[1]);
  t.diagnostic(`Median CPU for two audits: ${smallCpu} µs at 1,024 groups and ${largeCpu} µs at 8,192 groups`);
  // Eight times the input gives 64 times the work on a quadratic path.
  assert.ok(largeCpu <= 24 * smallCpu, `8x input used ${(largeCpu / smallCpu).toFixed(1)}x CPU`);
});

test('retains wrapping for ordinary prose and CJK and keeps URLs and literal code intact', () => {
  const { stage1 } = analyzeTuiSurface([
    paragraph('prose', `${'x'.repeat(40)} \t ${'y'.repeat(40)}`),
    paragraph('cjk', '漢'.repeat(40)),
    paragraph('url', `https://example.test/${'a1/'.repeat(20)}path`),
    { type: 'code', value: 'x\u200by\u00adz\u00a0w\u202fv' },
  ]);
  assert.deepEqual(stage1.viewports[0].checks.map(({ naturalCells, minimumCells, status }) => [naturalCells, minimumCells, status]), [
    [81, 40, 'wraps'], [80, 2, 'wraps'], [85, 85, 'overflows'], [19, 19, 'fits'],
  ]);
});

test('budgets tables, literal code, callout prose and nested callout insets at each width', () => {
  const { stage1 } = analyzeTuiSurface([
    { type: 'table', head: ['Name', 'Details'], rows: [['Item', 'word '.repeat(20)]] },
    { type: 'table', head: ['A', 'B'], rows: [{ cells: [{ text: 'x'.repeat(50) }, [text('y'.repeat(47))]] }] },
    { type: 'callout', title: 'Budget', content: [text('words '.repeat(20))], slots: { body: [
      { type: 'code', value: `\t${'x'.repeat(67)}\r\nshort` },
      { type: 'callout', text: 'z'.repeat(75) },
    ] } },
  ]);
  const { viewports } = stage1;
  assert.equal(stage1.ok, false);
  assert.deepEqual(viewports.map(({ ok }) => ok), [false, false, true]);
  assert.deepEqual(viewports.map(({ issues }) => issues.map(({ rule }) => rule)), [
    ['table-overflow', 'code-overflow', 'callout-overflow'], ['table-overflow'], [],
  ]);
  assert.deepEqual(viewports.map((v) => v.checks.map((c) => c.status)), [
    ['wraps', 'overflows', 'wraps', 'overflows', 'overflows'],
    ['wraps', 'overflows', 'wraps', 'fits', 'fits'],
    ['fits', 'fits', 'fits', 'fits', 'fits'],
  ]);
  assert.deepEqual(find(viewports[0], '/blocks/0'), {
    path: '/blocks/0', type: 'table', availableCells: 78, naturalCells: 110, minimumCells: 18,
    status: 'wraps', columnCount: 2,
  });
  assert.deepEqual(find(viewports[0], '/blocks/2/slots/body/0'), {
    path: '/blocks/2/slots/body/0', type: 'code', availableCells: 74, naturalCells: 75, minimumCells: 75, status: 'overflows',
  });
});

test('counts terminal cells for wide and combining graphemes, code tabs and escaped controls', () => {
  const { stage1 } = analyzeTuiSurface([
    { type: 'code', code: `界e\u0301👨‍👩‍👧‍👦\t${'a'.repeat(68)}` },
    { type: 'code', content: [text(`${'a'.repeat(71)}\x1b`)] },
    { type: 'code-tabs', tabs: [
      { value: '🇳🇴', content: 'ignored' }, { code: '1️⃣' },
      { value: '', content: [text('🏔️'), { type: 'break' }, text('map')] },
      { code: '', text: 'x'.repeat(77) },
    ] },
    { type: 'callout', content: [text('漢'.repeat(40))] },
  ]);
  const compact = stage1.viewports[0];
  assert.deepEqual(compact.checks.map(({ path, naturalCells, minimumCells, status }) => [path, naturalCells, minimumCells, status]), [
    ['/blocks/0', 76, 76, 'fits'], ['/blocks/1', 77, 77, 'overflows'],
    ['/blocks/2/tabs/0', 2, 2, 'fits'], ['/blocks/2/tabs/1', 2, 2, 'fits'],
    ['/blocks/2/tabs/2', 3, 3, 'fits'], ['/blocks/2/tabs/3', 77, 77, 'overflows'],
    ['/blocks/3', 80, 4, 'wraps'],
  ]);
});

test('measures legacy table headers, sparse keyed rows and ragged rows', () => {
  const { stage1 } = analyzeTuiSurface([
    { type: 'table', header: ['Key', 'Value'], rows: [[1, 'yes'], ['solo']] },
    { type: 'table', columns: [{ key: 'a', label: 'A' }, { key: 'b', text: 'B' }, { key: 'c' }], rows: [{ b: 'large', c: 'end', ignored: 'x'.repeat(200) }] },
    { type: 'table', header: true, rows: [['Col', 'Label'], { cells: ['x', 'y', 'extra'] }] },
    { type: 'table', columns: ['Col A', 'Col B'], rows: [['a']] },
  ]);
  assert.equal(stage1.ok, true);
  assert.deepEqual(stage1.viewports[0].checks.map(({ columnCount, naturalCells }) => [columnCount, naturalCells]), [[2, 16], [3, 19], [3, 23], [2, 17]]);
});

test('keeps image alt available and distinguishes missing alt, decoration and overflow', () => {
  const { stage1, stage2 } = analyzeTuiSurface([
    { type: 'image', src: 'routes.png', alt: '  路線\n map  \x1b\u202e ' },
    { type: 'image', src: 'ornament.png', alt: '\u200b', role: 'presentation' },
    { type: 'image', src: 'unknown.png', alt: '   ' },
    { type: 'image', src: 'label.png', role: 'presentation', alt: 'Readable description' },
    { type: 'image', alt: 'x'.repeat(79) },
    { type: 'image', alt: '🖼️' },
    { type: 'image', alt: 'long label '.repeat(10) },
  ]);
  assert.deepEqual(stage1.images.map(({ kind, text: fallback }) => [kind, fallback]), [
    ['alt', '[Image] 路線 map \\u001b\\u202e'], ['decorative', ''], ['missing-alt', '[Image]'],
    ['alt', '[Image] Readable description'], ['alt', `[Image] ${'x'.repeat(79)}`],
    ['missing-alt', '[Image] 🖼️'], ['alt', `[Image] ${'long label '.repeat(10).trim()}`],
  ]);
  assert.deepEqual(stage1.issues.map(({ rule, path }) => [rule, path]), [['image-alt', '/blocks/2'], ['image-alt', '/blocks/5']]);
  assert.deepEqual(stage1.viewports[0].issues, [{ rule: 'image-overflow', path: '/blocks/4', availableCells: 78, minimumCells: 79 }]);
  assert.equal(find(stage1.viewports[0], '/blocks/6').status, 'wraps');
  assert.equal(find(stage1.viewports[1], '/blocks/4').status, 'fits');
  assert.deepEqual(stage2.hints.map(({ path, action, treatment }) => [path, action, treatment]), [
    ['/blocks/0', 'reinterpret', 'half-block-art'], ['/blocks/1', 'omit', 'spacing'], ['/blocks/3', 'reinterpret', 'half-block-art'],
  ]);
});

test('suggests box art and clean omissions without changing the checkpoint', () => {
  const blocks = [{ type: 'divider' }, { type: 'diagram', source: 'a -> b', caption: 'Flow' }, { type: 'callout', tone: 'warn', title: 'Careful' }];
  const result = analyzeTuiSurface(blocks);
  assert.deepEqual(result.stage2.hints, [
    { path: '/blocks/0', feature: 'ornamental-rule', action: 'omit', treatment: 'spacing', preserve: 'Keep the section break.' },
    { path: '/blocks/1', feature: 'diagram', action: 'reinterpret', treatment: 'box-art', preserve: 'Keep the labels, connections and caption.' },
    { path: '/blocks/2', feature: 'callout-chrome', action: 'reinterpret', treatment: 'box-art', preserve: 'Keep the text tone, title and body within the width budget.' },
  ]);
  assert.equal(result.stage1.ok, true);
  assert.equal(find(result.stage1.viewports[0], '/blocks/2').naturalCells, 17);
  assert.deepEqual(result.stage1.readingOrder.map(({ type }) => type), ['divider', 'diagram', 'callout']);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
});

test('does not pass empty input, malformed blocks or a walk truncated at the depth limit', () => {
  for (const [doc, issues] of [
    [null, [{ rule: 'not-a-doc', path: '/blocks' }]],
    [[], [{ rule: 'empty-doc', path: '/blocks' }]],
    [[null, {}, paragraph('valid')], [{ rule: 'invalid-block', path: '/blocks/0' }, { rule: 'invalid-block', path: '/blocks/1' }]],
  ]) {
    const { stage1 } = analyzeTuiSurface(doc);
    assert.equal(stage1.ok, false);
    assert.deepEqual(stage1.issues, issues);
  }
  let deep = paragraph('deep');
  for (let i = 0; i < MAX_DEPTH; i++) deep = { type: 'section', blocks: [deep] };
  const { stage1 } = analyzeTuiSurface([deep]);
  assert.equal(stage1.ok, false);
  assert.equal(stage1.readingOrder.length, MAX_DEPTH);
  assert.deepEqual(stage1.issues, [{ rule: 'block-depth', path: '/blocks/0'.repeat(MAX_DEPTH + 1), limit: MAX_DEPTH }]);
});
