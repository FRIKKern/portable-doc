// MCP links with by_domain: the docs' web links grouped by site, the rows links --by-domain --json prints
// for the same docs written as files; nothing is fetched, and by_domain with check is refused.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });

// Two hosts: docs.example.com in all three docs (one address twice, once with a #fragment), www.example.org in one,
// example.org in another; a relative link and a mailto: are not web links.
const three = () => [
  { name: 'a.json', doc: { blocks: [linked('https://docs.example.com/tides'), linked('https://docs.example.com/tides#low'), linked('https://www.example.org/')] } },
  { name: 'b.json', doc: { blocks: [linked('https://Docs.Example.com/ports'), linked('./a.json'), linked('mailto:harbour@example.com')] } },
  { name: 'c.json', doc: { blocks: [linked('http://example.org/fees'), linked('https://docs.example.com/tides')] } },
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

// links --by-domain --json over the same docs written as files.
async function cli(docs, ...flags) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-links-domain-'));
  try {
    for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
    let stdout = '';
    const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await main(['links', '--by-domain', ...flags, '--json', dir], io), 0);
    return JSON.parse(stdout);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
}

test('links takes optional booleans by_domain and fold_www', () => {
  const { properties } = TOOLS.find((t) => t.name === 'links').inputSchema;
  assert.equal(properties.by_domain.type, 'boolean');
  assert.equal(properties.fold_www.type, 'boolean');
});

test('three docs give the rows links --by-domain --json gives for the same files', async () => {
  const docs = three();
  const out = await links({ docs, by_domain: true });
  assert.deepEqual(out, {
    domains: [
      { domain: 'docs.example.com', links: 4, addresses: 2, docs: 3 },
      { domain: 'example.org', links: 1, addresses: 1, docs: 1 },
      { domain: 'www.example.org', links: 1, addresses: 1, docs: 1 },
    ],
  });
  assert.deepEqual(out.domains, await cli(docs));
});

test('fold_www merges www. hosts, as --fold-www does', async () => {
  const docs = three();
  const out = await links({ docs, by_domain: true, fold_www: true });
  assert.deepEqual(out.domains, [
    { domain: 'docs.example.com', links: 4, addresses: 2, docs: 3 },
    { domain: 'example.org', links: 2, addresses: 2, docs: 2 },
  ]);
  assert.deepEqual(out.domains, await cli(docs, '--fold-www'));
});

test('one doc counts as one doc, and a doc without web links gives no domains', async () => {
  assert.deepEqual(await links({ doc: three()[0].doc, by_domain: true }), {
    domains: [
      { domain: 'docs.example.com', links: 2, addresses: 1, docs: 1 },
      { domain: 'www.example.org', links: 1, addresses: 1, docs: 1 },
    ],
  });
  assert.deepEqual(await links({ doc: { blocks: [linked('./a.json')] }, by_domain: true }), { domains: [] });
});

test('by_domain with check or by_address, a non-boolean, and docs without check or by_domain are InvalidParams', async () => {
  const doc = three()[0].doc;
  const cases = [
    [{ doc, by_domain: true, check: true }, /by_domain and check cannot be used together/],
    [{ docs: three(), by_domain: true, check: true }, /by_domain and check cannot be used together/],
    [{ doc, by_domain: true, by_address: true }, /by_domain and by_address cannot be used together/],
    [{ doc, by_domain: 'yes' }, /by_domain must be true or false/],
    [{ doc, by_domain: true, fold_www: 1 }, /fold_www must be true or false/],
    [{ docs: three() }, /docs works only with check: true or by_domain: true/],
  ];
  for (const [args, pattern] of cases) {
    await assert.rejects(callTool({}, 'links', args), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams, e.message);
      assert.match(e.message, pattern);
      return true;
    });
  }
});
