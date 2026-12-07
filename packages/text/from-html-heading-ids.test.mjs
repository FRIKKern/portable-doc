// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { anchorsOf } from '../cli/doc-anchors.js';
import { fragment, links } from '../cli/link-list.js';
import { fromHtml, readHtml } from './index.js';

const heading = (value, id) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }], ...(id ? { id } : {}) });

test('a heading keeps its HTML id for links from this page and another page', () => {
  const { blocks, notices } = readHtml('<main><h2 id="install-steps">Set up the tool</h2><p><a href="#install-steps">Install</a></p></main>');
  const other = fromHtml('<p><a href="./guide.html#install-steps">Install</a></p>');
  assert.deepEqual(blocks[0], heading('Set up the tool', 'install-steps'));
  assert.deepEqual(notices, []);
  assert.deepEqual(validate({ blocks }), { ok: true });

  const hrefs = [links(blocks)[0].href, links(other)[0].href];
  assert.deepEqual(hrefs, ['#install-steps', './guide.html#install-steps']);
  for (const href of hrefs) assert.ok(anchorsOf(blocks).has(fragment(href)), href);
});

test('an empty named anchor immediately before an h3 supplies its id', () => {
  const { blocks } = readHtml('<a name="x"></a><h3>X</h3>');
  assert.deepEqual(blocks, [heading('X', 'x')]);
});

test('an anchor id next to or inside a heading supplies its id', () => {
  for (const html of ['<a id="old"></a>\n<h2>New title</h2>', '<h2><a id="old"></a>New title</h2>']) {
    const { blocks, notices } = readHtml(html);
    assert.deepEqual(blocks, [heading('New title', 'old')], html);
    assert.deepEqual(notices, [], html);
  }
});

test('a heading id takes precedence over a nearby anchor, and prose separates a preceding anchor', () => {
  const { blocks } = readHtml('<a name="before"></a><h2 id="own"><a id="inside"></a>Title</h2><a name="stray"></a>Text<h2>Closing</h2>');
  assert.deepEqual(blocks, [heading('Title', 'own'), { type: 'paragraph', content: [{ type: 'text', value: 'Text' }] }, heading('Closing')]);
});

test('duplicate heading ids get a numbered id and an anchor notice', () => {
  const { blocks, notices } = readHtml('<h2 id="dup">First title</h2>\n<h2 id="dup">Second title</h2>');
  assert.deepEqual(blocks, [heading('First title', 'dup'), heading('Second title', 'dup-2')]);
  assert.deepEqual(validate({ blocks }), { ok: true });
  assert.deepEqual(notices.map(({ code, path, line, count }) => ({ code, path, line, count })), [
    { code: 'heading_anchors_numbered', path: '/blocks/1', line: 2, count: 1 },
  ]);
});

test('a generated anchor yields to an HTML id and skips any reserved suffix', () => {
  const { blocks } = readHtml('<h2>Install steps</h2><h2 id="install-steps">Set up the tool</h2><h2 id="install-steps-2">Further reading</h2>');
  assert.deepEqual(blocks.map((block) => block.id), ['install-steps-3', 'install-steps', 'install-steps-2']);
  assert.deepEqual(validate({ blocks }), { ok: true });
});

test('a heading with no id keeps its generated anchor', () => {
  const { blocks, notices } = readHtml('<h2>Quick start!</h2><h2 id="">Next steps</h2>');
  assert.deepEqual(blocks, [heading('Quick start!'), heading('Next steps')]);
  assert.deepEqual([...anchorsOf(blocks)], ['quick-start', 'next-steps']);
  assert.deepEqual(notices, []);
});
