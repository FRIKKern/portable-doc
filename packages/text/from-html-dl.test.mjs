// SPDX-License-Identifier: Apache-2.0
// readHtml reads a <dl> as a definition list: one list, each item its term in bold and then the
// definition's blocks, as the Markdown import reads one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const b = (value) => [{ type: 'strong', children: [t(value)] }];
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const read = (html) => {
  const out = readHtml(html, { wholePage: true });
  const r = validate({ blocks: out.blocks });
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
  return out;
};

test('a <dl> reads as one list of bold terms, each with its definition inside', () => {
  const { blocks, notices } = read('<dl><dt>API</dt><dd>Application programming interface.</dd><dt>SDK</dt><dd><p>Software kit.</p><p>Ships with docs.</p></dd></dl>');
  assert.deepEqual(blocks, [
    {
      type: 'list',
      ordered: false,
      items: [
        { content: b('API'), children: [p('Application programming interface.')] },
        { content: b('SDK'), children: [p('Software kit.'), p('Ships with docs.')] },
      ],
    },
  ]);
  assert.deepEqual(notices, []);
});

test('two <dt> before one <dd> join with " / "; unclosed tags close as a browser closes them', () => {
  const { blocks } = read('<dl><dt>Colour<dt>Color<dd>A hue.<dd>Also a flag.</dl>');
  assert.deepEqual(blocks, [{ type: 'list', ordered: false, items: [{ content: b('Colour / Color'), children: [p('A hue.'), p('Also a flag.')] }] }]);
});

test('a <dd> with no <dt> keeps its blocks, with one notice', () => {
  const { blocks, notices } = read('<p>Intro.</p>\n<dl><dd>Lone one.</dd><dd>Lone two.</dd><dt>T</dt><dd>Defined.</dd></dl>');
  assert.deepEqual(blocks, [
    p('Intro.'),
    p('Lone one.'),
    p('Lone two.'),
    { type: 'list', ordered: false, items: [{ content: b('T'), children: [p('Defined.')] }] },
  ]);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].code, 'markup_kept_as_text');
  assert.equal(notices[0].kind, 'dd');
  assert.equal(notices[0].path, '/blocks/1');
  assert.equal(notices[0].line, 2);
});

test('a <dl> inside a <dd> nests, and a <div> grouping a term is read through', () => {
  const { blocks } = read('<dl><div><dt>Outer</dt><dd>Top.<dl><dt>Inner</dt><dd>Below.</dd></dl></dd></div><dt>Last</dt></dl>');
  assert.deepEqual(blocks, [
    {
      type: 'list',
      ordered: false,
      items: [
        { content: b('Outer'), children: [p('Top.'), { type: 'list', ordered: false, items: [{ content: b('Inner'), children: [p('Below.')] }] }] },
        b('Last'),
      ],
    },
  ]);
});

test('{ } < > in a term or definition stay text', () => {
  const { blocks } = read('<dl><dt>&lt;b&gt;{x}&lt;/b&gt;</dt><dd>a &lt;script&gt; {{y}} &gt; z</dd></dl>');
  assert.deepEqual(blocks, [{ type: 'list', ordered: false, items: [{ content: b('<b>{x}</b>'), children: [p('a <script> {{y}} > z')] }] }]);
});
