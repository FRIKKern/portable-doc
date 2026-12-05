// portable-doc lsp: workspace/symbol finds doc titles, block ids and tags as well as headings, best match first,
// headings and titles before ids and tags on a tie, each tag once with its count of docs, at most MAX_SYMBOLS.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_SYMBOLS, workspaceSymbols } from './lsp-workspace-symbols.js';

const FILE = 1;
const FIELD = 8;
const STRING = 15;
const KEY = 20;

const write = (dir, name, doc) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
const rows = (list) => list.map((s) => [s.name, s.kind, s.containerName, s.location.range.start.line]);

test('workspace symbols find titles, headings, block ids with their type and tags with their count', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-ws-')));
  try {
    write(dir, 'api.json', {
      meta: { title: 'Rate limits', tags: ['api'] },
      blocks: [
        { type: 'heading', level: 2, id: 'rate-limits', text: 'Rate limits' },
        { type: 'table', id: 'rate-table', rows: [] },
        { type: 'paragraph', content: [{ type: 'tag', name: 'api' }] },
      ],
    });
    write(dir, 'errors.json', {
      meta: { tags: ['api', 'ops'] },
      blocks: [
        { type: 'heading', level: 2, text: 'Errors' },
        { type: 'callout', id: 'errors-note', blocks: [{ type: 'paragraph', id: 'inner', text: 'Nested.' }] },
      ],
    });
    // A bare blocks array: its ids and tags count too.
    write(dir, 'list.json', [{ type: 'code', id: 'rate-sample', value: 'x' }, { type: 'paragraph', content: [{ type: 'tag', name: 'api' }] }]);
    const index = workspaceSymbols(() => undefined);
    index.start([dir]);
    const found = async (query) => rows(await index.query({ query }));

    // The title and the heading first, then the block ids, each id with its block type.
    assert.deepEqual(await found('rate'), [
      ['Rate limits', FILE, 'api.json', 2],
      ['Rate limits', STRING, 'api.json', 8],
      ['rate-table', FIELD, 'table · api.json', 16],
      ['rate-sample', FIELD, 'code · list.json', 3],
    ]);
    // A tag once, counted by docs (api.json uses it twice), at its first use: api.json's meta.tags.
    assert.deepEqual(await found('#api'), [['#api', KEY, '3 docs · api.json', 4]]);
    assert.deepEqual(await found('api'), [['#api', KEY, '3 docs · api.json', 4]]);
    assert.deepEqual(await found('#ops'), [['#ops', KEY, '1 doc · errors.json', 4]]);
    // A nested block's id is found; the whole name ranks before a start of one.
    assert.deepEqual(await found('inner'), [['inner', FIELD, 'paragraph · errors.json', 19]]);
    assert.deepEqual(await found('errors'), [
      ['Errors', STRING, 'errors.json', 8],
      ['errors-note', FIELD, 'callout · errors.json', 15],
    ]);
    // Letters in order match last, after any that hold the query whole.
    assert.deepEqual(await found('rtlm'), [
      ['Rate limits', FILE, 'api.json', 2],
      ['Rate limits', STRING, 'api.json', 8],
    ]);
    assert.deepEqual(await found('limits'), [
      ['Rate limits', FILE, 'api.json', 2],
      ['Rate limits', STRING, 'api.json', 8],
    ]);
    assert.deepEqual(await found('nothing like it'), []);

    // An open doc's live text replaces its entry: a title typed in shows, the old one goes.
    index.edited(pathToFileURL(path.join(dir, 'api.json')).href, JSON.stringify({ meta: { title: 'Quotas' }, blocks: [] }));
    assert.deepEqual(await found('quota'), [['Quotas', FILE, 'api.json', 0]]);
    assert.deepEqual(await found('#api'), [['#api', KEY, '2 docs · errors.json', 3]]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a 2,000-doc folder answers within the budget, at most MAX_SYMBOLS', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-ws-big-')));
  try {
    for (let i = 0; i < 2000; i++) {
      write(dir, `doc-${i}.json`, {
        meta: { title: `Doc ${i}`, tags: [`t${i % 10}`] },
        blocks: [
          { type: 'heading', level: 2, text: `Part ${i}` },
          { type: 'table', id: `table-${i}`, rows: [] },
          { type: 'paragraph', content: [{ type: 'text', value: 'Words.' }, { type: 'tag', name: 'all' }] },
        ],
      });
    }
    const index = workspaceSymbols(() => undefined);
    index.start([dir]);
    // The first query builds the index; later ones read only it.
    let started = process.cpuUsage();
    const cold = await index.query({ query: 'doc' });
    let used = process.cpuUsage(started);
    withinBudget(5000, used.user + used.system, 'first query, index built');
    assert.equal(cold.length, MAX_SYMBOLS);
    assert.ok(cold.every((s) => s.kind === FILE));

    for (const query of ['', 'part', 'table', 'e']) {
      started = process.cpuUsage();
      const list = await index.query({ query });
      used = process.cpuUsage(started);
      withinBudget(1000, used.user + used.system, `query "${query}"`);
      assert.equal(list.length, MAX_SYMBOLS);
    }
    const all = await index.query({ query: '#all' });
    assert.equal(all[0].name, '#all');
    assert.match(all[0].containerName, /^2000 docs · /);
    assert.equal((await index.query({ query: '#t3' }))[0].containerName.split(' · ')[0], '200 docs');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
