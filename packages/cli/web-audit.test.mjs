// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditWebSurface } from '@portable-doc/cli/web-audit';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const paragraph = (text) => ({ type: 'paragraph', text });
const heading = (level, text) => ({ type: 'heading', level, text });
const issuePaths = (result) => result.stage1.issues.map(({ rule, path }) => [rule, path]);
const responsive = ({ stage1 }) => stage1.viewports.map(({ width, ok }) => [width, ok]);
const resolve = (doc, path) => path === '' ? doc : path.slice(1).split('/')
  .reduce((node, part) => node[part.replaceAll('~1', '/').replaceAll('~0', '~')], doc);

test('a Web checkpoint with nested prose, images, table and code fits all three sizes', () => {
  const doc = { blocks: [
    { type: 'section', role: 'banner', blocks: [{ type: 'h1', text: 'Harbour guide' }] },
    { type: 'section', role: 'main', blocks: [
      { type: 'toc', items: [] },
      { type: 'heading', level: '2', content: [text('Safety')] },
      { type: 'table', head: ['Sailing', 'Time'], rows: [['East pier', 'Noon']] },
      { type: 'code', content: [text('a'), text('b')] },
      { type: 'figure', child: { type: 'image', src: 'img/harbour.png', alt: 'Harbour at dusk', width: '640', height: 480 } },
    ] },
    { type: 'section', role: 'contentinfo', blocks: [paragraph('Harbour office')] },
  ] };
  const { stage1, stage2 } = auditWebSurface(doc);
  assert.equal(stage1.ok, true);
  assert.deepEqual(stage1.issues, []);
  assert.deepEqual(stage1.landmarks, [
    { role: 'banner', path: '/blocks/0' },
    { role: 'main', path: '/blocks/1' },
    { role: 'navigation', path: '/blocks/1/blocks/0' },
    { role: 'contentinfo', path: '/blocks/2' },
  ]);
  assert.deepEqual(stage1.headings, [
    { path: '/blocks/0/blocks/0', level: 1 },
    { path: '/blocks/1/blocks/1', level: 2 },
  ]);
  assert.deepEqual(responsive({ stage1 }), [[1280, true], [768, true], [375, true]]);
  assert.deepEqual(stage2.hints, []);
});

test('heading checks follow authored depth-first order and accept a fragment starting below h1', () => {
  const doc = [
    heading(2, 'Start'),
    { type: 'card', slots: { action: [heading(3, 'Back up')], body: [heading(5, 'Too deep')], title: [heading(3, 'Title')] } },
    heading('9', 'Invalid'),
    heading(4, '\u200b \n'),
    { type: 'h1', text: 'Top' },
    heading(1, 'Duplicate top'),
  ];
  const report = auditWebSurface(doc);
  assert.deepEqual(issuePaths(report), [
    ['heading-jump', '/1/slots/body/0'], ['heading-level', '/2/level'],
    ['heading-empty', '/3'], ['heading-duplicate', '/5'],
  ]);
  assert.deepEqual(report.stage1.headings.map(({ level }) => level), [2, 3, 5, 3, 1, 1]);
  assert.equal(report.stage1.ok, false);
  assert.equal(auditWebSurface([heading(3, 'Fragment'), heading(4, 'Detail')]).stage1.ok, true);
});

test('page landmark order, nesting and singleton findings point to the declared blocks', () => {
  const region = (role, blocks = [paragraph('Content')]) => ({ type: 'section', role, blocks });
  const report = auditWebSurface([
    region('main', [region('main')]), region(' banner '), region('contentinfo'), region('complementary'),
  ]);
  assert.deepEqual(issuePaths(report), [
    ['landmark-duplicate', '/0/blocks/0'], ['landmark-nesting', '/0/blocks/0'],
    ['landmark-order', '/1'], ['landmark-order', '/3'],
  ]);
  assert.deepEqual(report.stage1.landmarks.map(({ role }) => role), ['main', 'main', 'banner', 'contentinfo', 'complementary']);
  assert.equal(auditWebSurface([region('banner', [region('navigation')]), region('main'), region('navigation'), region('contentinfo')]).stage1.ok, true);
});

test('images check each dimension and distinguish explicit decoration from missing alt', () => {
  const doc = { blocks: [
    paragraph('Map follows'),
    { type: 'card', slots: { media: [{ src: './map.png', alt: '\u200b', width: '100%', height: 0 }] } },
    { type: 'image', role: 'decorative', alt: '', src: '/ornament.png', width: 1, height: '2' },
    { type: 'image', role: 'presentation', width: 1.5, height: '1em' },
  ] };
  assert.deepEqual(issuePaths(auditWebSurface(doc)), [
    ['image-alt', '/blocks/1/slots/media/0/alt'],
    ['image-dimensions', '/blocks/1/slots/media/0/width'],
    ['image-dimensions', '/blocks/1/slots/media/0/height'],
    ['image-alt', '/blocks/3/alt'], ['image-src', '/blocks/3/src'],
    ['image-dimensions', '/blocks/3/width'], ['image-dimensions', '/blocks/3/height'],
  ]);
});

test('URL checks follow link marks, actions and caption tracks while preserving local links', () => {
  const links = ['#details', '?view=full', './next', '../next', '/guide', 'https://example.test/', 'mailto:editor@example.test', 'tel:+12025550100'];
  const ok = { type: 'paragraph', content: links.map((href) => ({ type: 'link', href, children: [text('Read more')] })) };
  assert.equal(auditWebSurface([ok, { type: 'image', src: 'img/map.png', alt: 'Harbour map', width: 24, height: 24 }]).stage1.ok, true);
  const bad = { type: 'paragraph', content: [
    { type: 'link', href: '\tjava\nscript:blocked', children: [text('More')] },
    text('Unsafe', [{ type: 'link', attrs: { href: '/\t/example.test/' } }]),
    { type: 'strong', children: [text('Unsafe', [{ type: 'link', href: 'file:///example' }])] },
  ] };
  assert.deepEqual(issuePaths(auditWebSurface([
    ok, bad,
    { type: 'action', href: '/\\example.test', label: 'Go' },
    { type: 'video', src: 'https://', poster: 'data:image/png;base64,AA', captions: [{ src: '//example.test/subs' }] },
    { type: 'code', value: [{ type: 'text', value: 'A URL-like string', marks: [{ type: 'link', href: 'file:///example' }] }] },
  ])), [
    ['unsafe-url', '/1/content/0/href'], ['unsafe-url', '/1/content/1/marks/0/attrs/href'],
    ['unsafe-url', '/1/content/2/children/0/marks/0/href'], ['unsafe-url', '/2/href'],
    ['unsafe-url', '/3/src'], ['unsafe-url', '/3/poster'], ['unsafe-url', '/3/captions/0/src'],
  ]);
});

test('pointer escapes preserve the identity of links in dynamic keyed table rows', () => {
  const key = 'tide/~height~1';
  const link = { type: 'link', href: '//example.test', children: [text('Depth')] };
  const doc = { blocks: [{ type: 'table', columns: [{ key, text: 'Depth' }], rows: [{ [key]: [link] }] }] };
  const report = auditWebSurface(doc);
  assert.deepEqual(issuePaths(report), [['unsafe-url', '/blocks/0/rows/0/tide~1~0height~01/0/href']]);
  assert.equal(resolve(doc, report.stage1.issues[0].path), link.href);
});

test('physical code lines and tab stops produce distinct desktop, tablet and phone results', () => {
  const doc = [
    { type: 'code', value: `${'x'.repeat(38)}\r\n${'y'.repeat(38)}` },
    { type: 'code', code: `${'x'.repeat(32)}\t` },
    { type: 'code', value: '字'.repeat(50) },
    { type: 'code-tabs', tabs: [{ text: 'Short' }, { value: 'x'.repeat(159) }] },
  ];
  const report = auditWebSurface(doc);
  assert.equal(report.stage1.ok, false);
  assert.deepEqual(report.stage1.issues, []);
  assert.deepEqual(report.stage1.viewports.map(({ issues }) => issues), [
    [{ rule: 'code-overflow', path: '/3/tabs/1', requiredPx: 1308, availablePx: 1216 }],
    [
      { rule: 'code-overflow', path: '/2', requiredPx: 836, availablePx: 736 },
      { rule: 'code-overflow', path: '/3/tabs/1', requiredPx: 1308, availablePx: 704 },
    ],
    [
      { rule: 'code-overflow', path: '/1', requiredPx: 356, availablePx: 343 },
      { rule: 'code-overflow', path: '/2', requiredPx: 836, availablePx: 343 },
      { rule: 'code-overflow', path: '/3/tabs/1', requiredPx: 1308, availablePx: 311 },
    ],
  ]);
  assert.deepEqual(report.stage2.hints.map(({ path }) => path), ['/1', '/2', '/3/tabs/1']);
});

test('tables account for column padding, unwrapped headers and the longest wrapping cell token', () => {
  const doc = [
    { type: 'table', rows: [[('tide '.repeat(100)), 'L'].map((text) => ({ text }))] },
    { type: 'table', rows: [Array.from({ length: 10 }, () => 'x')] },
    { type: 'table', header: ['x '.repeat(25)], rows: [{ cells: ['short'] }] },
    { type: 'table', columns: [{ key: 'reading', label: 'Reading' }], rows: [{ reading: 'R'.repeat(90) }] },
  ];
  const report = auditWebSurface(doc);
  assert.deepEqual(responsive(report), [[1280, true], [768, false], [375, false]]);
  assert.deepEqual(report.stage1.viewports[1].issues, [
    { rule: 'table-overflow', path: '/3', availablePx: 736, requiredPx: 748 },
  ]);
  assert.deepEqual(report.stage1.viewports[2].issues.map(({ path, requiredPx }) => [path, requiredPx]), [
    ['/1', 360], ['/2', 420], ['/3', 748],
  ]);
});

test('columns can overflow on a tablet and fit when stacked on a phone', () => {
  const doc = [{ type: 'columns', columns: [[{ type: 'code', text: 'c'.repeat(30) }], [paragraph('A')], [paragraph('B')]] }];
  const report = auditWebSurface(doc);
  assert.deepEqual(responsive(report), [[1280, true], [768, false], [375, true]]);
  assert.deepEqual(report.stage1.viewports[1].issues, [
    { rule: 'code-overflow', path: '/0/columns/0/0', requiredPx: 276, availablePx: 228 },
  ]);
  assert.deepEqual(report.stage2.hints.map(({ path, treatment }) => [path, treatment]), [
    ['/0', 'stacked-flow'], ['/0/columns/0/0', 'scrollable-code'],
  ]);
});

test('empty and malformed documents fail the checkpoint with precise paths', () => {
  assert.deepEqual(issuePaths(auditWebSurface(null)), [['not-a-doc', '/blocks']]);
  assert.deepEqual(issuePaths(auditWebSurface({ blocks: [] })), [['empty-body', '/blocks']]);
  assert.deepEqual(issuePaths(auditWebSurface([])), [['empty-body', '']]);
  assert.deepEqual(issuePaths(auditWebSurface([paragraph(' \u200b'), { type: 'divider' }, { type: 'section', blocks: [] }])), [['empty-body', '']]);
  assert.deepEqual(issuePaths(auditWebSurface([{ type: 'diagram', id: 'empty-diagram', source: '  ' }])), [['empty-body', '']]);
  assert.equal(auditWebSurface([{ type: 'status-legend' }]).stage1.ok, true);
  const doc = [
    null, { type: 2 }, { type: 'section', blocks: {} }, { type: 'card', slots: 9 },
    { type: 'figure', child: false }, { type: 'tabs', tabs: [null] },
    { type: 'paragraph', content: [{ bogus: true }, null] }, paragraph('Valid text stays readable'),
  ];
  assert.deepEqual(issuePaths(auditWebSurface(doc)), [
    ['malformed-node', '/0'], ['malformed-node', '/1'], ['malformed-node', '/2/blocks'],
    ['malformed-node', '/3/slots'], ['malformed-node', '/4/child'], ['malformed-node', '/5/tabs/0'],
    ['malformed-node', '/6/content/0'], ['malformed-node', '/6/content/1'],
  ]);
});

test('all Stage 2 hints resolve to source nodes and the audit preserves values and bindings', () => {
  const code = Object.freeze({ type: 'code', value: 'x'.repeat(60), bindings: { value: 'sample' } });
  const doc = { blocks: [
    { type: 'section', layout: { mode: 'grid', tracks: 2 }, blocks: [
      { type: 'expandable', children: [{ type: 'terminal', blocks: [code] }] },
      { type: 'steps', steps: [{ children: [{ type: 'list', items: [{ text: 'Step', children: [{ type: 'divider' }] }] }] }] },
    ] },
  ] };
  const copy = structuredClone(doc);
  const { stage2 } = auditWebSurface(doc);
  assert.deepEqual(stage2.hints.map(({ path, feature }) => [path, feature]), [
    ['/blocks/0', 'section-grid'],
    ['/blocks/0/blocks/0/children/0/blocks/0', 'code'],
    ['/blocks/0/blocks/1/steps/0/children/0/items/0/children/0', 'ornamental-rule'],
  ]);
  for (const { path, preserve } of stage2.hints) {
    assert.equal(typeof resolve(doc, path).type, 'string');
    assert.ok(preserve.length > 0);
  }
  assert.deepEqual(doc, copy);
  assert.deepEqual(auditWebSurface(structuredClone(doc)), auditWebSurface(doc));
});

test('cyclic input fails while shared blocks keep their own paths', () => {
  const shared = { type: 'divider' };
  const section = { type: 'section', blocks: [shared] };
  section.blocks.push(section);
  const report = auditWebSurface([paragraph('Intro'), section, shared]);
  assert.deepEqual(issuePaths(report), [['malformed-node', '/1/blocks/1']]);
  assert.deepEqual(report.stage2.hints.map(({ path }) => path), ['/1/blocks/0', '/2']);
});
