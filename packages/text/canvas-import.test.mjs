// SPDX-License-Identifier: Apache-2.0
// fromCanvas reads an Obsidian JSON Canvas (canvas-import.js): groups as headings over the nodes inside
// them in reading order, text nodes as Markdown, file and link nodes as links, the edges a Connections
// list; no file is read; a file that is not JSON Canvas is a usage failure; and hostile boards are cut by
// the import's one work meter in under a second. Synthetic boards.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { fromCanvas, readMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const node = (id, type, x, y, width, height, more) => ({ id, type, x, y, width, height, ...more });
const TEXTS = { intro: '# Overview\n\nStart **here**.', pack: 'Pack *water*.', list: '- one\n- two' };
const BOARD = {
  nodes: [
    node('plan', 'group', 0, 0, 1000, 800, { label: 'Plan', color: '4' }),
    node('details', 'group', 500, 300, 400, 400, { label: 'Details' }),
    node('note', 'file', 20, 400, 200, 60, { file: 'Notes/note.md' }),
    node('list', 'text', 520, 350, 200, 100, { text: TEXTS.list }),
    node('map', 'file', 520, 500, 200, 100, { file: 'img/map.png' }),
    node('site', 'link', 300, 100, 200, 60, { url: 'https://example.com/plan' }),
    node('pack', 'text', 20, 100, 200, 60, { text: TEXTS.pack, color: '#ff0000' }),
    node('intro', 'text', -500, -200, 300, 100, { text: TEXTS.intro }),
  ],
  edges: [
    { id: 'e1', fromNode: 'pack', toNode: 'note', label: 'then' },
    { id: 'e2', fromNode: 'list', fromSide: 'right', toNode: 'site', toSide: 'left', label: 'see' },
  ],
};
const md = (key) => readMarkdown(TEXTS[key]).blocks;

test('a board imports to headings for its groups, its nodes in reading order and a Connections list', () => {
  const { doc, notices } = fromCanvas(JSON.stringify(BOARD), undefined, { title: 'board' });
  assert.deepEqual(notices, []);
  assert.deepEqual(doc, {
    title: 'board',
    blocks: [
      ...md('intro'),
      { type: 'heading', level: 1, content: [t('Plan')] },
      ...md('pack'),
      { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/plan', children: [t('https://example.com/plan')] }] },
      { type: 'heading', level: 2, content: [t('Details')] },
      ...md('list'),
      { type: 'image', src: 'img/map.png' },
      { type: 'paragraph', content: [{ type: 'link', href: './Notes/note.json', children: [t('note')] }] },
      { type: 'heading', level: 1, content: [t('Connections')] },
      { type: 'list', ordered: false, items: [{ content: [t('Pack water. → note: then')] }, { content: [t('one → https://example.com/plan: see')] }] },
    ],
  });
  assert.ok(validate(doc).ok);
});

test('import, convert and MCP read a .canvas by its row, titled by the file name', () => {
  const out = importText('vault/board.canvas', JSON.stringify(BOARD));
  assert.equal(out.doc.title, 'board');
  assert.deepEqual(out.doc.blocks, fromCanvas(JSON.stringify(BOARD)).doc.blocks);
});

test('no file is read and nothing fetched: unsafe paths and addresses stay words', () => {
  const source = fs.readFileSync(new URL('./canvas-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]node:|\bfetch\s*\(|\brequire\s*\(|XMLHttpRequest/);
  const board = {
    nodes: [
      node('a', 'file', 0, 0, 10, 10, { file: '../secret.md' }),
      node('b', 'link', 0, 20, 10, 10, { url: 'javascript:alert(1)' }),
      node('c', 'file', 0, 40, 10, 10, { file: '/etc/passwd' }),
      node('d', 'file', 0, 60, 10, 10, { file: 'Boards/Road map.canvas' }),
    ],
  };
  assert.deepEqual(fromCanvas(JSON.stringify(board)).doc.blocks, [
    { type: 'paragraph', content: [t('../secret.md')] },
    { type: 'paragraph', content: [t('javascript:alert(1)')] },
    { type: 'paragraph', content: [t('/etc/passwd')] },
    { type: 'paragraph', content: [{ type: 'link', href: './Boards/Road%20map.json', children: [t('Road map')] }] },
  ]);
});

test('a .canvas that is not JSON Canvas is a usage failure', () => {
  for (const text of ['not json', '[1, 2]', '{"title": "x"}', '{"nodes": {}}', '{"nodes": [{"id": "a", "type": "text"}]}', '{"nodes": [], "edges": [{"id": "e"}]}']) {
    const out = fromCanvas(text);
    assert.equal(out.doc, null, text);
    assert.equal(out.failure.kind, 'usage', text);
    assert.match(out.failure.message, /^not a JSON Canvas file: /, text);
    assert.equal(importText('board.canvas', text).failure.kind, 'usage', text);
  }
  assert.deepEqual(fromCanvas('{"nodes": [], "edges": []}').doc, { blocks: [] });
});

test('200,000 nodes, 1,000,000 edges, 10,000 nested groups and a 4 MB text node end with the budget notice, each under 1 s', () => {
  const card = JSON.stringify(node('n', 'text', 0, 0, 10, 10, { text: 'a' }));
  const edge = JSON.stringify({ id: 'e', fromNode: 'a', toNode: 'b' });
  const ends = [node('a', 'text', 0, 0, 10, 10, { text: 'a' }), node('b', 'text', 0, 20, 10, 10, { text: 'b' })].map((x) => JSON.stringify(x)).join(',');
  const N = 10_000;
  const groups = Array.from({ length: N }, (_, i) => JSON.stringify(node(`g${i}`, 'group', i, i, 2 * (N - i), 2 * (N - i), { label: `g${i}` }))).join(',');
  const hostile = {
    nodes: `{"nodes":[${`${card},`.repeat(199_999)}${card}]}`,
    edges: `{"nodes":[${ends}],"edges":[${`${edge},`.repeat(999_999)}${edge}]}`,
    groups: `{"nodes":[${groups}]}`,
    text: JSON.stringify({ nodes: [node('big', 'text', 0, 0, 10, 10, { text: 'word '.repeat(800_000) })] }),
  };
  for (const [name, text] of Object.entries(hostile)) {
    for (const limits of [undefined, { budget: 1_000_000 }, { budget: 6_000_000 }]) {
      const { doc, notices } = underBudget(1000, () => fromCanvas(text, limits));
      assert.ok(validate(doc).ok, name);
      // The groups fit 6,000,000 and the 4 MB card the default budget: those read whole.
      const whole = (name === 'groups' && limits?.budget !== 1_000_000) || (name === 'text' && !limits);
      if (!whole) assert.equal(notices.at(-1)?.code, 'import_work_spent', `${name} ${limits?.budget}`);
    }
  }
  // Under the default budget the 4 MB card is read whole, and the nested groups are headings, h6 at most.
  assert.equal(fromCanvas(hostile.text).doc.blocks.length, 1);
  const nested = fromCanvas(hostile.groups).doc.blocks;
  assert.equal(nested.length, N);
  assert.deepEqual([nested[0].level, nested[4].level, nested[5].level, nested.at(-1).level], [1, 5, 6, 6]);
});
