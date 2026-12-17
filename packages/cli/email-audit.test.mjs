// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditEmail } from '@portable-doc/cli/email-audit';

const url = 'https://example.com/harbour';
const text = (value, marks) => ({ type: 'text', value, ...(marks && { marks }) });
const para = (...content) => ({ type: 'paragraph', content });
const link = (...children) => ({ type: 'link', href: url, children });
const image = { type: 'image', src: `${url}.png`, alt: 'Harbour at dawn', width: 600, height: 300 };
const doc = (...blocks) => ({ title: 'Harbour notes', preheader: 'This week at the harbour', blocks });
const findings = (input) => auditEmail(input).issues.map(({ code, path }) => [code, path]);
const cells = (count) => Array.from({ length: count }, (_, i) => `Cell ${i + 1}`);

test('a ready document passes with a stable checkpoint envelope', () => {
  const input = doc(
    { type: 'heading', level: 1, text: 'Harbour notes' },
    { type: 'figure', child: image, caption: 'Dawn' },
    para(link({ type: 'strong', children: [text('Harbour map')] })),
    para(text('Email the team', [{ type: 'link', attrs: { href: 'mailto:team@example.com' } }])),
    { type: 'table', head: cells(6), rows: [cells(6)] },
  );
  assert.deepEqual(auditEmail(input), { ok: true, surface: 'email', stage: 'safe-checkpoint', issues: [] });
});

test('the renderer’s first heading can supply a title and stored preview copy can supply a preheader', () => {
  const heading = { type: 'h1', content: [text('Harbour notes')] };
  assert.deepEqual(findings({ meta: { preheader: 'A preview' }, blocks: [heading] }), []);
  assert.deepEqual(findings({ meta: { description: 'A preview' }, blocks: [heading] }), []);
  const section = { type: 'section', blocks: [para(text('Welcome')), { type: 'section', blocks: [heading] }] };
  assert.deepEqual(findings({ preheader: 'A preview', blocks: [section] }), []);
  assert.deepEqual(findings([heading]), [['missing_preheader', '/preheader']]);

  const blankHeading = { type: 'heading', level: 1, content: [text('\u200b')] };
  assert.deepEqual(findings({ title: ' \u2060 ', preheader: '\u00a0', blocks: [blankHeading, heading] }), [
    ['missing_title', '/title'],
    ['missing_preheader', '/preheader'],
  ]);
  assert.deepEqual(findings({ preheader: 'A preview', blocks: [{ type: 'section', blocks: [blankHeading] }, heading] }), [
    ['missing_title', '/title'],
  ]);
  assert.deepEqual(findings(doc()), [['empty_body', '/blocks']]);
  assert.deepEqual(findings(doc(null, {})), [['empty_body', '/blocks']]);
  assert.deepEqual(findings(doc(null, {}, para(text('Harbour')))), []);
  assert.deepEqual(findings(null), [['not_a_doc', '/blocks']]);
});

test('images need a source, visible alt text and each dimension as a positive integer', () => {
  const input = doc(
    { type: 'image', src: image.src },
    { type: 'figure', child: { ...image, alt: ' \u200b ', width: '600', height: 0 } },
    { type: 'card', slots: { media: [{ src: image.src, alt: image.alt, width: 600, height: 2.5 }] } },
    image,
    { type: 'image', alt: image.alt, width: image.width, height: image.height },
    { ...image, src: '  ' },
  );
  assert.deepEqual(findings(input), [
    ['missing_image_alt', '/blocks/0/alt'],
    ['missing_image_dimensions', '/blocks/0/width'],
    ['missing_image_dimensions', '/blocks/0/height'],
    ['missing_image_alt', '/blocks/1/child/alt'],
    ['missing_image_dimensions', '/blocks/1/child/width'],
    ['missing_image_dimensions', '/blocks/1/child/height'],
    ['missing_image_dimensions', '/blocks/2/slots/media/0/height'],
    ['missing_image_src', '/blocks/4/src'],
    ['missing_image_src', '/blocks/5/src'],
  ]);
});

test('link nodes, marked text and action blocks need labels that render visibly', () => {
  const mark = { type: 'link', href: url };
  const input = doc(
    para(link(), link(text(' \u00ad\u200d\u202e '), { type: 'hardBreak' })),
    para(text('', [mark]), { type: 'text', text: '\u2060', marks: [mark] }),
    { type: 'action', href: url, label: '\u00a0' },
    para({ type: 'link', href: url, content: [{ type: 'em', children: [text('港 ⚓️')] }] }),
    para(link({ type: 'code', value: 'harbour' }), text('', [mark, { type: 'wikilink', attrs: { alias: 'Map' } }])),
    { type: 'action', href: url, label: 'See the harbour map' },
  );
  assert.deepEqual(findings(input), [
    ['missing_link_label', '/blocks/0/content/0'],
    ['missing_link_label', '/blocks/0/content/1'],
    ['missing_link_label', '/blocks/1/content/0/marks/0'],
    ['missing_link_label', '/blocks/1/content/1/marks/0'],
    ['missing_link_label', '/blocks/2'],
  ]);
});

test('raw markup is flagged and literal examples in code pass', () => {
  const input = doc(
    { type: 'raw-html', content: '<div>Harbour</div>' },
    para({ type: 'htmlInline', value: '<span>Harbour</span>' }),
    { type: 'script', content: '' },
    { type: 'paragraph', html: '<p>Harbour</p>' },
    para(text('A <SCRIPT> tag'), '<!-- an HTML comment -->'),
    { type: 'code', value: '<div>Harbour</div>', lang: 'html' },
    para({ type: 'code', value: '<b>' }, text('<i>', ['code']), text('3 < 5 and &lt;b&gt;')),
    { type: 'code-tabs', tabs: [
      { label: 'HTML', value: '<div>Harbour</div>' },
      { label: '<b>Markup in the label</b>', code: '<b>Harbour</b>' },
      { content: [{ type: 'raw-html', value: '<img>' }] },
      { text: '<span>Harbour</span>' },
    ] },
  );
  assert.deepEqual(findings(input), [
    ['raw_html', '/blocks/0'],
    ['raw_html', '/blocks/1/content/0'],
    ['raw_html', '/blocks/2'],
    ['raw_html', '/blocks/3/html'],
    ['raw_html', '/blocks/4/content/0/value'],
    ['raw_html', '/blocks/4/content/1'],
    ['raw_html', '/blocks/7/tabs/1/label'],
  ]);
});

test('unsafe and unsupported addresses are located without echoing their values', () => {
  const input = doc(
    para({ ...link(text('Map')), href: '\u0000 JaVa\tScRiPt:\n' }),
    para(text('Map', [{ type: 'link', attrs: { href: 'data:text/plain,example' } }])),
    { ...image, src: 'mailto:team@example.com' },
    { type: 'video', src: url, poster: '//example.com/preview.jpg' },
    { type: 'embed', url: 'https://' },
    { type: 'action', label: 'Read more', href: '/more' },
    para(text('Examples of protocols: javascript: and file:')),
    { ...image, src: 'HTTP://example.com/harbour.png' },
    para({ ...link(text('Email')), href: 'mailto:' }),
    para(text('Email', [{ type: 'link', attrs: { href: 'mailto:?subject=Hello' } }])),
    { type: 'embed', url: 'mailto:team@example.com' },
    { type: 'embed', url },
    para({ ...link(text('Email')), href: 'mailto:team@example.com,crew@example.org?subject=Hello' }),
  );
  assert.deepEqual(findings(input), [
    ['unsafe_url', '/blocks/0/content/0/href'],
    ['unsafe_url', '/blocks/1/content/0/marks/0/attrs/href'],
    ['unsafe_url', '/blocks/2/src'],
    ['unsafe_url', '/blocks/3/poster'],
    ['unsafe_url', '/blocks/4/url'],
    ['unsafe_url', '/blocks/5/href'],
    ['unsafe_url', '/blocks/8/content/0/href'],
    ['unsafe_url', '/blocks/9/content/0/marks/0/attrs/href'],
    ['unsafe_url', '/blocks/10/url'],
  ]);
  assert.ok(auditEmail(input).issues.every(({ message }) => !message.includes('example.com')));
});

test('table width uses the widest row, header or column declaration', () => {
  const input = doc(
    { type: 'table', head: cells(7) },
    { type: 'table', header: cells(8) },
    { type: 'table', columns: cells(9) },
    { type: 'table', cols: cells(10).map(() => ({})) },
    { type: 'table', header: true, rows: [cells(5), cells(11)] },
    { type: 'table', rows: [{ header: true, cells: cells(5) }, { cells: cells(12) }] },
    { type: 'table', header: true, rows: [{ cells: cells(6) }] },
  );
  const { issues } = auditEmail(input);
  assert.deepEqual(issues.map(({ code, path }) => [code, path]),
    [0, 1, 2, 3, 4, 5].map((i) => ['table_too_wide', `/blocks/${i}`]));
  for (const [i, { message }] of issues.entries()) {
    assert.match(message, new RegExp(`has ${i + 7} columns.*at most 6.*600px`));
  }
});

test('nesting counts blocks through layouts, slots and list items, with later checks still running', () => {
  const section = (...blocks) => ({ type: 'section', blocks });
  const input = doc(
    section(section(section(para(link({ type: 'strong', children: [text('Map')] }))))),
    { type: 'columns', columns: [[{ type: 'card', slots: { body: [
      { type: 'list', items: [{ content: [text('See more')], children: [
        { type: 'expandable', children: [{ ...image, width: 0 }] },
      ] }] },
    ] } }]] },
    section(section(section(section(section(section(para(text('Still checked')))))))),
  );
  assert.deepEqual(findings(input), [
    ['nesting_too_deep', '/blocks/1/columns/0/0/slots/body/0/items/0/children/0/children/0'],
    ['missing_image_dimensions', '/blocks/1/columns/0/0/slots/body/0/items/0/children/0/children/0/width'],
    ['nesting_too_deep', '/blocks/2/blocks/0/blocks/0/blocks/0/blocks/0'],
  ]);
});

test('counts typed list item blocks while checking inline children at the depth limit', () => {
  const section = (...blocks) => ({ type: 'section', blocks });
  const root = '/blocks/0/blocks/0/blocks/0/blocks';
  const input = doc(section(section(section(
    { type: 'paragraph', children: [link({ type: 'em', children: [text('<b>Inline</b>')] })] },
    { type: 'ordered-list', items: [
      { type: 'list-item', content: [text('List item')], children: [para(text('<b>Nested</b>'))] },
      [link({ type: 'strong', children: [text('<i>Another label</i>')] })],
      '<b>Legacy item</b>',
    ] },
  ))));
  assert.deepEqual(findings(input), [
    ['raw_html', `${root}/0/children/0/children/0/children/0/value`],
    ['nesting_too_deep', `${root}/1/items/0/children/0`],
    ['raw_html', `${root}/1/items/0/children/0/content/0/value`],
    ['raw_html', `${root}/1/items/1/0/children/0/children/0/value`],
    ['raw_html', `${root}/1/items/2`],
  ]);
});

test('findings are repeatable, leave the input intact, and escape JSON pointer steps', () => {
  const a = doc({ type: 'paragraph', 'a~b/c': { href: 'file:///example' }, content: [link()] });
  const b = doc({ content: [link()], 'a~b/c': { href: 'file:///example' }, type: 'paragraph' });
  const snapshot = structuredClone(a);
  const result = auditEmail(a);
  assert.equal(result.ok, false);
  assert.deepEqual(result, auditEmail(a));
  assert.deepEqual(result, auditEmail(b));
  assert.deepEqual(a, snapshot);
  assert.deepEqual(findings(a), [
    ['unsafe_url', '/blocks/0/a~0b~1c/href'],
    ['missing_link_label', '/blocks/0/content/0'],
  ]);
});
