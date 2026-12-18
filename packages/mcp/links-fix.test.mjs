// MCP links with check and fix: the docs sent are looked up against each other, and each dead link with one
// clear match is rewritten as links --check --fix rewrites it; web addresses are never fetched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from '../cli/index.js';
import { linkCheck } from './links-fix.js';
import { callTool } from './tools.js';

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see ' }, { type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });

// setup.json was renamed set-up.json and #instal is a typo for #install; notes.json links fine, and the web address is skipped.
const renamed = () => [
  { name: 'guide.json', doc: { blocks: [heading('Install'), linked('./setup.json#ports'), linked('#instal'), linked('https://example.com/tides')] } },
  { name: 'set-up.json', doc: { blocks: [heading('Ports')] } },
  { name: 'notes.json', doc: { title: 'Notes', blocks: [linked('./guide.json#install')] } },
];

let fetched;
let realFetch;
beforeEach(() => {
  realFetch = globalThis.fetch;
  fetched = [];
  globalThis.fetch = async (...args) => {
    fetched.push(args);
    throw new Error('links must not fetch');
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  assert.deepEqual(fetched, [], 'a web address was fetched');
});

const links = async (args) => (await callTool({}, 'links', args)).structuredContent;

// links --check --fix --json over the same docs written as files, its rows named as the docs were.
async function cliFix(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-links-fix-'));
  try {
    for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
    let stdout = '';
    const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
    await main(['links', '--check', '--fix', '--json', dir], io);
    const out = JSON.parse(stdout);
    const written = Object.fromEntries(docs.map(({ name }) => [name, JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))]));
    return { fixed: out.fixed.map(({ file, ...r }) => ({ name: path.relative(dir, file), ...r })), left: out.left.map(({ file, ...r }) => ({ name: path.relative(dir, file), ...r })), written };
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

test('check names the renamed doc and the heading typo, each with its near match', async () => {
  assert.deepEqual(await links({ docs: renamed(), check: true }), {
    missing: [
      { name: 'guide.json', href: './setup.json#ports', path: '/blocks/1', near: './set-up.json#ports' },
      { name: 'guide.json', href: '#instal', path: '/blocks/2', near: '#install' },
    ],
    checked: 3,
    skipped: 1,
  });
});

test('fix rewrites both, as links --check --fix does for the same files, and leaves the docs sent alone', async () => {
  const docs = renamed();
  const before = structuredClone(docs);
  const out = await links({ docs, check: true, fix: true });
  assert.deepEqual(docs, before);
  assert.deepEqual(out.fixed, [
    { name: 'guide.json', path: '/blocks/1', from: './setup.json#ports', to: './set-up.json#ports' },
    { name: 'guide.json', path: '/blocks/2', from: '#instal', to: '#install' },
  ]);
  assert.deepEqual(out.left, []);
  assert.deepEqual(out.docs.map((d) => d.name), ['guide.json']);
  const cli = await cliFix(before);
  assert.deepEqual(out.fixed, cli.fixed);
  assert.deepEqual(out.left, cli.left);
  assert.deepEqual(out.docs[0].doc, cli.written['guide.json']);
  assert.deepEqual(await links({ docs: out.docs.concat(before.slice(1)), check: true }), { missing: [], checked: 3, skipped: 1 });
});

test('an ambiguous link stays in left while a [[target]] with one clear match is rewritten', async () => {
  const docs = [
    { name: 'guide.json', doc: { blocks: [linked('./tide.json'), wiki('setup')] } },
    { name: 'set-up.json', doc: { blocks: [] } },
    { name: 'ride.json', doc: { blocks: [] } },
    { name: 'tides.json', doc: { blocks: [] } },
  ];
  const out = await links({ docs, check: true, fix: true });
  assert.deepEqual(out.fixed, [{ name: 'guide.json', path: '/blocks/1', from: '[[setup]]', to: '[[set-up]]' }]);
  assert.equal(out.left.length, 1);
  assert.deepEqual({ ...out.left[0], near: undefined }, { name: 'guide.json', href: './tide.json', path: '/blocks/0', near: undefined });
  assert.match(out.left[0].near, /^\.\/(ride|tides)\.json$/);
  assert.equal(out.docs[0].doc.blocks[0].content[0].marks[0].href, './tide.json');
  assert.equal(out.docs[0].doc.blocks[1].content[1].target, 'set-up');
  assert.deepEqual(out.fixed, (await cliFix(docs)).fixed);
});

test('a lone doc checks its own #anchors and [[#targets]], skips relative addresses, and gives back the doc', async () => {
  const doc = { blocks: [heading('Install'), linked('#instal'), linked('./setup.json'), wiki('#instal')] };
  assert.deepEqual(await links({ doc, check: true }), {
    missing: [
      { href: '#instal', path: '/blocks/1', near: '#install' },
      { href: '[[#instal]]', path: '/blocks/3', near: '[[#install]]' },
    ],
    checked: 2,
    skipped: 1,
  });
  const out = await links({ doc, check: true, fix: true });
  assert.deepEqual(out.fixed, [
    { path: '/blocks/1', from: '#instal', to: '#install' },
    { path: '/blocks/3', from: '[[#instal]]', to: '[[#install]]' },
  ]);
  assert.deepEqual(out.left, []);
  assert.equal(out.doc.blocks[1].content[0].marks[0].href, '#install');
  assert.equal(out.doc.blocks[3].content[1].target, '#install');
  assert.equal(out.doc.blocks[2].content[0].marks[0].href, './setup.json');
  assert.equal(doc.blocks[1].content[0].marks[0].href, '#instal');
});

test('docs without check, fix without check, doc with docs and bad names are InvalidParams', async () => {
  const doc = { blocks: [] };
  const cases = [
    [{ docs: [{ name: 'a.json', doc }] }, /docs works only with check: true/],
    [{ doc, fix: true }, /fix works only with check: true/],
    [{ doc, check: 'yes' }, /check must be true or false/],
    [{ doc, docs: [{ name: 'a.json', doc }], check: true }, /doc and docs cannot be used together/],
    [{ doc, check: true, by_address: true }, /by_address and check cannot be used together/],
    [{ docs: [{ name: '../a.json', doc }], check: true }, /docs\[0\]\.name "\.\.\/a\.json" is not a relative \.json path/],
    [{ docs: [{ name: 'a.json', doc }, { name: 'a.json', doc }], check: true }, /docs\[1\]\.name "a\.json" is already the name of an earlier doc/],
    [{ docs: [], check: true }, /docs must be an array of 1 to 50/],
    [{}, /links needs doc, or docs with check/],
  ];
  for (const [args, pattern] of cases) {
    await assert.rejects(callTool({}, 'links', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, e.message);
      assert.match(e.message, pattern);
      return true;
    });
  }
});

test('links that share a dead href each get its near match, in order, and a fix only where one is clear', () => {
  const doc = { blocks: [heading('Part 0'), heading('Part 1'), linked('#part-x'), linked('#part-x'), linked('./b.json#part-x'), linked('#part-1')] };
  const entries = [{ name: 'a.json', doc }, { name: 'b.json', doc: { blocks: [heading('Part 1')] } }];
  assert.deepEqual(linkCheck(entries), {
    missing: [
      { name: 'a.json', href: '#part-x', path: '/blocks/2', near: '#part-0' },
      { name: 'a.json', href: '#part-x', path: '/blocks/3', near: '#part-0' },
      { name: 'a.json', href: './b.json#part-x', path: '/blocks/4', near: './b.json#part-1' },
    ],
    checked: 4,
    skipped: 0,
  });
  const { fixed, left } = linkCheck(entries, true);
  assert.deepEqual(fixed, [{ name: 'a.json', path: '/blocks/4', from: './b.json#part-x', to: './b.json#part-1' }]);
  assert.deepEqual(left, [
    { name: 'a.json', href: '#part-x', path: '/blocks/2', near: '#part-0' },
    { name: 'a.json', href: '#part-x', path: '/blocks/3', near: '#part-0' },
  ]);
});

// Many links to one dead #name in a doc of many headings: the near match is looked for once, not once per link
// against every heading, and whether a link is checked is no scan of every link.
const manyDead = (n) => [{ name: 'a.json', doc: { blocks: [...Array.from({ length: n }, (_, i) => heading(`Part ${i}`)), ...Array.from({ length: n }, () => linked('#part-x'))] } }];
const deadRows = (n) => Array.from({ length: n }, (_, i) => ({ name: 'a.json', href: '#part-x', path: `/blocks/${n + i}`, near: '#part-0' }));

test('check over thousands of links to one dead #name among thousands of headings stays linear', () => {
  const n = 3000;
  const entries = manyDead(n);
  const got = underBudget(250, () => linkCheck(entries));
  assert.deepEqual(got, { missing: deadRows(n), checked: n, skipped: 0 });
});

test('fix over thousands of links to one dead #name among thousands of headings stays linear', () => {
  const n = 3000;
  const entries = manyDead(n);
  const got = underBudget(250, () => linkCheck(entries, true));
  assert.deepEqual(got, { docs: [], fixed: [], left: deadRows(n) });
});

test('thousands of links from a doc in a long folder are resolved without walking the folder per link', () => {
  const dir = 'x'.repeat(20_000);
  const n = 20_000;
  const entries = [
    { name: `${dir}/a.json`, doc: { blocks: Array.from({ length: n }, () => linked('b.json')) } },
    { name: `${dir}/b.json`, doc: { blocks: [heading('Top')] } },
  ];
  const got = underBudget(250, () => linkCheck(entries));
  assert.deepEqual(got, { missing: [], checked: n, skipped: 0 });
});

test('dead links into thousands of folders are matched without walking every long doc name per folder', () => {
  const n = 10_000;
  const entries = [
    { name: 'a.json', doc: { blocks: Array.from({ length: n }, (_, i) => linked(`d${i}/b.json`)) } },
    { name: `${'x'.repeat(100_000)}.json`, doc: { blocks: [] } },
  ];
  const got = underBudget(250, () => linkCheck(entries));
  assert.deepEqual(got, { missing: Array.from({ length: n }, (_, i) => ({ name: 'a.json', href: `d${i}/b.json`, path: `/blocks/${i}`, near: null })), checked: n, skipped: 0 });
});

test('thousands of [[#heading]] links among thousands of headings are looked up without a pass over the anchors each', () => {
  const n = 3000;
  const name = `part-${'x'.repeat(1000)}`;
  const entries = [{ name: 'a.json', doc: { blocks: [...Array.from({ length: n }, () => heading(name)), ...Array.from({ length: n }, () => wiki(`#${name}`))] } }];
  assert.deepEqual(underBudget(250, () => linkCheck(entries)), { missing: [], checked: n, skipped: 0 });
  assert.deepEqual(underBudget(250, () => linkCheck(entries, true)), { docs: [], fixed: [], left: [] });
});
