import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CallToolResultSchema, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { MAX_NODES } from './limits.js';
import { MAX_ERRORS, MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { MAX_BODY_BYTES, MAX_HTML_BYTES, render } from './render.js';
import { MAX_MESSAGE_BYTES } from './stdio.js';
import { MAX_OPS } from './tools.js';
import { FAKE_TOKEN, readerHtml, startFakeReader } from './test/fake-reader.mjs';
import { readTwice } from '../../scripts/lib/cpu-budget.mjs';
import { HANG_MS } from '../../scripts/lib/hang.mjs';
import { READER_WAIT, REQUEST } from './test/request.mjs';

// The tools are the files in tools/, in the order each file's `order` gives, then by name.
const toolsDir = new URL('./tools/', import.meta.url);
const TOOL_NAMES = (await Promise.all(fs.readdirSync(toolsDir).filter((f) => /^[a-z][a-z0-9_]*\.js$/.test(f))
  .map(async (f) => ({ name: f.slice(0, -3), order: (await import(new URL(f, toolsDir))).order }))))
  .sort((a, b) => a.order - b.order || (a.name < b.name ? -1 : 1)).map((t) => t.name);

const BIN = fileURLToPath(new URL('bin/portable-doc-mcp.mjs', import.meta.url));
const CPU_REPORT = fileURLToPath(new URL('test/cpu-report.mjs', import.meta.url));
const FETCH_PROBE = fileURLToPath(new URL('test/fetch-probe.mjs', import.meta.url));
const brokenDir = new URL('../../fixtures/broken/', import.meta.url);
const broken = fs.readdirSync(brokenDir).filter((file) => file.endsWith('.json')).sort()
  .map((file) => ({ file, ...JSON.parse(fs.readFileSync(new URL(file, brokenDir), 'utf8')) }));

const golden = (name) => JSON.parse(fs.readFileSync(new URL(`../../goldens/blocks/${name}.golden.json`, import.meta.url), 'utf8')).input;
const SAMPLE = { title: 'Sample', blocks: [{ id: 'h', ...golden('heading') }, { id: 'c', ...golden('callout') }] };
const ARGS = { validate: { doc: SAMPLE }, explain: { errors: [] }, apply_ops: { doc: SAMPLE, ops: [] }, render: { doc: SAMPLE } };

function deepDoc(levels) {
  let block = { type: 'divider' };
  for (let i = 0; i < levels; i++) block = { type: 'section', blocks: [block] };
  return { blocks: [block] };
}

async function connect(env = {}, preload = []) {
  const client = new Client({ name: 'test', version: '0.0.0' });
  const args = [...preload.flatMap((file) => ['--import', file]), BIN];
  const transport = new StdioClientTransport({ command: process.execPath, args, env: { ...READER_WAIT, ...env }, stderr: 'pipe' });
  client.serverStderr = transport.stderr;
  await client.connect(transport, REQUEST);
  return client;
}

/**
 * A client whose server reports its CPU time after each reply (test/cpu-report.mjs).
 * `client.underBudget(limitMs, what, work)` holds the server's CPU, from its last reply
 * to its reply to `work`, under `limitMs`: the work runs in the child, where this
 * process's cpuUsage cannot see it.
 */
async function connectTimed(env = {}) {
  const transport = new StdioClientTransport({ command: process.execPath, args: ['--import', CPU_REPORT, BIN], env: { ...READER_WAIT, ...env }, stderr: 'pipe' });
  const cpu = [];
  let rest = '';
  transport.stderr.on('data', (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const line of lines) if (/^cpu-us \d+$/.test(line)) cpu.push(Number(line.slice(7)));
  });
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(transport, REQUEST);
  // Each message the server writes is followed by one report, on another pipe. Count the
  // messages (the initialize reply so far) so a report is never matched to the wrong one.
  let messages = 1;
  const onmessage = transport.onmessage;
  transport.onmessage = (message, extra) => {
    messages++;
    onmessage(message, extra);
  };
  const reportsIn = async () => {
    const deadline = Date.now() + HANG_MS; // hang deadline: a report follows each message at once
    while (cpu.length < messages) {
      if (Date.now() > deadline) throw new Error('the server sent no CPU report'); // hang deadline
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };
  client.underBudget = async (limitMs, what, work) => {
    await reportsIn();
    const { result } = await readTwice(limitMs, async () => {
      const from = cpu.at(-1);
      const result = await work();
      await reportsIn();
      return { used: cpu.at(-1) - from, result };
    }, what);
    return result;
  };
  return client;
}

const call = (client, name, args) => client.callTool({ name, arguments: args }, undefined, REQUEST);

async function protocolError(promise, pattern) {
  await assert.rejects(promise, (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, e.message);
    assert.match(e.message, pattern);
    return true;
  });
}

function toolError(result, pattern) {
  assert.equal(result.isError, true, JSON.stringify(result));
  assert.match(result.content[0].text, pattern);
  return result.structuredContent;
}

describe('over stdio with the SDK client', () => {
  let client;
  let reader;
  before(async () => {
    reader = await startFakeReader();
    client = await connectTimed({ BARKPARK_URL: reader.base, BARKPARK_TOKEN: FAKE_TOKEN });
  });
  after(async () => {
    await client.close();
    await reader.close();
  });

  test('initialize reports the package name and version, as --version prints it', () => {
    const { version } = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8'));
    assert.equal(client.getServerVersion().name, 'portable-doc');
    assert.equal(client.getServerVersion().version, version);
  });

  test('lists one tool per file in tools/, in order, each with an input schema', async () => {
    const { tools } = await client.listTools(undefined, REQUEST);
    assert.ok(TOOL_NAMES.length >= 23, `tools/ holds ${TOOL_NAMES.length} tool files`);
    assert.deepEqual(TOOL_NAMES.slice(0, 6), ['validate', 'lint', 'explain', 'apply_ops', 'ids', 'render']);
    assert.deepEqual(tools.map((t) => t.name), TOOL_NAMES);
    for (const t of tools) assert.equal(t.inputSchema.type, 'object');
  });

  test('every tool is read-only and idempotent; only render reaches the network', async () => {
    const { tools } = await client.listTools(undefined, REQUEST);
    for (const t of tools) {
      assert.equal(t.annotations?.readOnlyHint, true, t.name);
      assert.equal(t.annotations?.idempotentHint, true, t.name);
      assert.equal(t.annotations?.openWorldHint, t.name === 'render', t.name);
    }
  });

  test('the schemas state the limits the handlers enforce', async () => {
    const byName = Object.fromEntries((await client.listTools(undefined, REQUEST)).tools.map((t) => [t.name, t]));
    assert.equal(byName.explain.inputSchema.properties.errors.maxItems, MAX_ERRORS);
    assert.equal(byName.apply_ops.inputSchema.properties.ops.maxItems, MAX_OPS);
    assert.match(byName.validate.description, new RegExp(`at most ${MAX_ERRORS} errors`));
  });

  test("render's mode has no default, since html and text refuse any mode", async () => {
    const byName = Object.fromEntries((await client.listTools(undefined, REQUEST)).tools.map((t) => [t.name, t]));
    const mode = byName.render.inputSchema.properties.mode;
    assert.equal(Object.hasOwn(mode, 'default'), false);
    assert.match(mode.description, /^markdown only: leave it out for readable/);
  });

  test('validate, explain, apply_ops and render work on a sample doc', async () => {
    assert.deepEqual((await call(client, 'validate', { doc: SAMPLE })).structuredContent, { ok: true });
    const broken = { blocks: [{ type: 'heading', level: 0, text: 'x' }] };
    const checked = (await call(client, 'validate', { doc: broken })).structuredContent;
    assert.equal(checked.errors[0].code, 'value_not_allowed');
    const words = (await call(client, 'explain', { errors: checked.errors, doc: broken })).structuredContent.explanations;
    assert.match(words[0].text, /^block 1 \(heading\) › field "level": 0 is below 1\. Refused when /);
    const applied = (await call(client, 'apply_ops', { doc: SAMPLE, ops: [{ op: 'move-block', id: 'c', after: null }] })).structuredContent;
    assert.deepEqual(applied.doc.blocks.map((b) => b.id), ['c', 'h']);
    const rendered = (await call(client, 'render', { doc: applied.doc })).structuredContent;
    assert.equal(rendered.html, readerHtml(applied.doc.blocks));
    assert.deepEqual(JSON.parse(reader.requests.at(-1).body), { blocks: applied.doc.blocks });
    assert.equal(reader.requests.at(-1).auth, `Bearer ${FAKE_TOKEN}`);
  });

  test('explain takes every path validate returns, even a too_deep one over 10,000 characters', async () => {
    let deep = 'x';
    for (let i = 0; i < 1001; i += 1) deep = { kkkkkkkkkk: deep };
    const checked = (await call(client, 'validate', { doc: { blocks: [deep] } })).structuredContent;
    const tooDeep = checked.errors.filter((e) => e.code === 'too_deep');
    assert.ok(tooDeep.length > 0 && tooDeep.every((e) => e.path.length > 10_000));
    const reply = await call(client, 'explain', { errors: checked.errors });
    assert.equal(reply.isError, undefined);
    const words = reply.structuredContent.explanations;
    assert.equal(words.length, checked.errors.length);
    for (const w of words.filter((x) => x.code === 'too_deep')) assert.ok(w.text.startsWith('…'), w.text.slice(0, 40));
  });

  test('validate returns the shared broken fixtures exact codes and paths over SDK stdio', async () => {
    assert.ok(broken.length >= 20, `only ${broken.length} broken fixtures`);
    for (const { file, doc, expect } of broken) {
      const checked = (await call(client, 'validate', { doc })).structuredContent;
      assert.equal(checked.ok, false, file);
      assert.deepEqual(checked.errors.map(({ code, path }) => ({ code, path })), expect, file);
    }
  });

  test('every op golden applies through the server', async () => {
    const dir = new URL('../../goldens/ops/', import.meta.url);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
    // The nine classic verbs, or fourteen with seam 2's five (ops.test.mjs pins which).
    assert.ok([9, 14].includes(files.length), `${files.length} op goldens`);
    for (const f of files) {
      const g = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
      const { check, ...applied } = (await call(client, 'apply_ops', { doc: g.before, ops: [g.op] })).structuredContent;
      assert.deepEqual(applied, { ok: true, doc: g.after }, f);
      assert.equal(typeof check?.ok, 'boolean', f);
    }
  });

  test('missing, unknown and wrongly typed arguments are InvalidParams for every tool', async () => {
    for (const [name, args] of Object.entries(ARGS)) {
      await protocolError(call(client, name, {}), new RegExp(`${name} needs (doc|errors)`));
      await protocolError(call(client, name, { ...args, extra: 1 }), /takes no argument "extra"/);
    }
    await protocolError(call(client, 'render', { ...ARGS.render, fmt: 'html' }), /render takes no argument "fmt"; it takes doc, format, mode, standalone, width, links, heading_offset, section, omit_types, callouts, body, name, man_section, read_back, vars$/);
    await protocolError(call(client, 'render', { doc: 'x' }), /doc must be an object with a blocks array, or a blocks array, got "x"$/);
    await protocolError(call(client, 'apply_ops', { doc: {}, ops: [] }), /, got no blocks$/);
    await protocolError(call(client, 'apply_ops', { doc: { blocks: null }, ops: [] }), /, got blocks null$/);
    for (const doc of ['x', 5, null, true]) {
      for (const name of ['apply_ops', 'render']) await protocolError(call(client, name, { ...ARGS[name], doc }), /doc must be an object with a blocks array/);
      const checked = (await call(client, 'validate', { doc })).structuredContent;
      assert.deepEqual(checked.errors.map(({ code, path }) => ({ code, path })), [{ code: 'not_a_doc', path: '' }]);
    }
    for (const doc of [{}, { title: 'T' }, { blocks: 'x' }, { blocks: null }]) {
      for (const name of ['apply_ops', 'render']) await protocolError(call(client, name, { ...ARGS[name], doc }), /doc must be an object with a blocks array/);
      assert.equal((await call(client, 'validate', { doc })).isError, undefined);
    }
    await protocolError(call(client, 'apply_ops', { doc: SAMPLE, ops: 'x' }), /ops must be an array/);
    await protocolError(call(client, 'apply_ops', { doc: SAMPLE, ops: Array(MAX_OPS + 1).fill({ op: 'remove-block', id: 'x' }) }), new RegExp(`more than ${MAX_OPS} ops`));
    await protocolError(call(client, 'explain', { errors: 'x' }), /errors must be an array/);
    await protocolError(call(client, 'explain', { errors: [7] }), /errors\[0\] must be an object/);
    await protocolError(call(client, 'explain', { errors: [{ code: 'nope', path: '' }] }), /errors\[0\]\.code must be one of not_a_doc/);
    await protocolError(call(client, 'explain', { errors: [{ code: 'too_deep', path: 5 }] }), /errors\[0\]\.path must be a JSON pointer/);
    await protocolError(call(client, 'explain', { errors: [{ code: 'too_deep', path: 'blocks' }] }), /errors\[0\]\.path must be a JSON pointer/);
    await protocolError(call(client, 'explain', { errors: [{ code: 'too_deep', path: 'blocks/0' }] }), /errors\[0\]\.path must be a JSON pointer/);
    await protocolError(call(client, 'explain', { errors: [{ code: 'too_deep', path: 'x' }] }), /errors\[0\]\.path must be a JSON pointer/);
    await protocolError(call(client, 'explain', { errors: [{ code: 'too_deep', path: '', message: 3 }] }), /errors\[0\]\.message must be a string/);
    assert.equal((await call(client, 'explain', { errors: [{ code: 'too_deep', path: `/${'a'.repeat(100_000)}` }] })).isError, undefined);
    await protocolError(call(client, 'explain', { errors: Array(1001).fill({ code: 'too_deep', path: '' }) }), /more than 1000 entries/);
    assert.equal((await call(client, 'explain', { errors: Array(1000).fill({ code: 'too_deep', path: '' }) })).structuredContent.explanations.length, 1000);
    const scalar = (await call(client, 'validate', { doc: 'x' })).structuredContent.errors;
    const told = (await call(client, 'explain', { errors: scalar, doc: 'x' })).structuredContent.explanations;
    assert.deepEqual(told.map(({ code, where }) => ({ code, where })), [{ code: 'not_a_doc', where: 'the doc' }]);
    await protocolError(call(client, 'nope', {}), /no tool "nope"; tools: validate, lint, explain, apply_ops, ids, render, diff, blocks, outline, import_markdown, upgrade/);
    const emoji = `${'a'.repeat(99)}😀 more`;
    for (const [name, args, lead] of [['blocks', { type: emoji }, 'no block type'], ['render', { ...ARGS.render, [emoji]: 1 }, 'render takes no argument'], [emoji, {}, 'no tool']]) {
      await assert.rejects(call(client, name, args), (e) => {
        assert.equal(e.code, ErrorCode.InvalidParams, e.message);
        assert.ok(e.message.includes(`${lead} "${'a'.repeat(99)}"`), e.message);
        assert.ok(e.message.isWellFormed(), e.message);
        return true;
      });
    }
    await assert.rejects(client.request({ method: 'tools/call', params: { name: 'validate', arguments: [] } }, CallToolResultSchema, REQUEST), (e) => {
      assert.equal(e.code, ErrorCode.InvalidParams);
      assert.match(e.message, /"arguments"/);
      return true;
    });
  });

  test(`a doc past ${MAX_NODES} JSON values is InvalidParams, quickly`, async () => {
    const blocks = Array.from({ length: 70_000 }, (_, i) => ({ id: `p${i}`, type: 'divider' }));
    for (const name of ['validate', 'apply_ops', 'render']) {
      await client.underBudget(5000, name, () => protocolError(call(client, name, { ...ARGS[name], doc: { blocks } }), new RegExp(`more than ${MAX_NODES} JSON values`)));
    }
  });

  test('the largest doc allowed answers in time: validate, a full batch of ops, render', async () => {
    const blocks = Array.from({ length: 49_000 }, (_, i) => ({ id: `p${i}`, type: 'divider' }));
    const ops = Array.from({ length: MAX_OPS }, (_, i) => ({ op: 'patch-block', id: `p${48_999 - i}`, patch: { tone: 'x' } }));
    const checked = await client.underBudget(10_000, 'validate', () => call(client, 'validate', { doc: { blocks } }));
    assert.deepEqual(checked.structuredContent, { ok: true });
    const applied = (await client.underBudget(15_000, 'apply_ops', () => call(client, 'apply_ops', { doc: { blocks }, ops }))).structuredContent;
    assert.equal(applied.doc.blocks.at(-1).tone, 'x');
    toolError(await call(client, 'render', { doc: { blocks: [{ type: 'divider', tone: 'x' }] } }), /answered 422/);
  });

  test('a 600-section doc (over the server depth limit): validate answers too_deep, apply_ops and render refuse it, explain names its path', async () => {
    // Stay below the SDK serializer’s platform-dependent stack limit.
    const doc = deepDoc(600);
    const checked = (await call(client, 'validate', { doc })).structuredContent;
    assert.deepEqual(checked.errors.map((e) => e.code), ['too_deep']);
    const words = (await call(client, 'explain', { errors: checked.errors, doc })).structuredContent.explanations;
    assert.match(words[0].text, /^… › field "blocks" › block 1 \(section\)/);
    assert.ok(words[0].where.length <= 1000);
    assert.match(words[0].where, /› block 1 \(section\)$/);
    await protocolError(call(client, 'apply_ops', { doc, ops: [] }), new RegExp(`nest deeper than MAX_VALUE_DEPTH \\(${MAX_VALUE_DEPTH}\\) JSON levels.*validate`));
    await protocolError(call(client, 'render', { doc }), new RegExp(`nest deeper than MAX_VALUE_DEPTH \\(${MAX_VALUE_DEPTH}\\) JSON levels.*validate`));
    await protocolError(call(client, 'apply_ops', { doc: SAMPLE, ops: [{ op: 'append-block', block: deepDoc(600).blocks[0] }] }), /nest deeper/);
  });

  test('a refused op is a tool error that names the op index and the refusal', async () => {
    const r = toolError(await call(client, 'apply_ops', { doc: SAMPLE, ops: [{ op: 'remove-block', id: 'h' }, { op: 'patch-block', id: 'h', patch: {} }] }), /block_not_found/);
    assert.deepEqual(r, { ok: false, index: 1, error: { code: 'block_not_found', target: 'h', op: 'patch-block' } });
    for (const op of [null, 7, 'x', [], {}, { op: 'nope' }]) {
      assert.equal(toolError(await call(client, 'apply_ops', { doc: SAMPLE, ops: [op] }), /invalid_op/).error.code, 'invalid_op');
    }
  });

  test('twenty calls in flight at once all get their own answer', async () => {
    const calls = Array.from({ length: 20 }, (_, i) => call(client, 'apply_ops', { doc: SAMPLE, ops: [{ op: 'append-block', block: { id: `n${i}`, type: 'divider' } }] }));
    const answers = await Promise.all(calls);
    answers.forEach((a, i) => assert.equal(a.structuredContent.doc.blocks.at(-1).id, `n${i}`));
  });

  test('the server still answers after every bad call', async () => {
    assert.equal((await client.listTools(undefined, REQUEST)).tools.length, TOOL_NAMES.length);
  });
});

describe('render failures are tool errors, never a hang', () => {
  const renderWith = async (env, doc = SAMPLE) => {
    const client = await connect({ BARKPARK_TOKEN: FAKE_TOKEN, ...env });
    try {
      return await call(client, 'render', { doc });
    } finally {
      await client.close();
    }
  };

  test('no BARKPARK_URL renders locally; a bad URL, a non-http URL', async () => {
    for (const env of [{}, { BARKPARK_URL: '' }]) assert.deepEqual((await renderWith(env)).structuredContent, { html: readerHtml(SAMPLE.blocks) });
    toolError(await renderWith({ BARKPARK_URL: 'not a url' }), /is not a URL/);
    toolError(await renderWith({ BARKPARK_URL: 'file:///etc' }), /must be http or https/);
  });

  test('no BARKPARK_TOKEN sends nothing; a wrong one gets the reader\'s 401', async () => {
    const reader = await startFakeReader();
    try {
      toolError(await renderWith({ BARKPARK_URL: reader.base, BARKPARK_TOKEN: '' }), /render needs BARKPARK_TOKEN/);
      assert.equal(reader.requests.length, 0);
      toolError(await renderWith({ BARKPARK_URL: reader.base, BARKPARK_TOKEN: 'wrong' }), /answered 401: .*invalid ingest token/);
      assert.equal(reader.requests[0].auth, 'Bearer wrong');
    } finally {
      await reader.close();
    }
  });

  test('a BARKPARK_TOKEN or BARKPARK_URL of the wrong shape is named, never echoed, and sends nothing', async () => {
    const reader = await startFakeReader();
    try {
      for (const token of [`${FAKE_TOKEN}\nX: 1`, `${FAKE_TOKEN} x`, `${FAKE_TOKEN}\u{1f4a5}`, `${FAKE_TOKEN}\r\n`, `\t${FAKE_TOKEN}`]) {
        const answer = await renderWith({ BARKPARK_URL: reader.base, BARKPARK_TOKEN: token });
        toolError(answer, /BARKPARK_TOKEN must be printable ASCII with no spaces or line breaks/);
        assert.ok(!JSON.stringify(answer).includes(FAKE_TOKEN), JSON.stringify(token));
      }
      for (const base of [`http://[${FAKE_TOKEN}`, reader.base.replace('//', `//u:${FAKE_TOKEN}@`)]) {
        const answer = await renderWith({ BARKPARK_URL: base });
        toolError(answer, /BARKPARK_URL (is not a URL|must not carry a user or password)/);
        assert.ok(!JSON.stringify(answer).includes(FAKE_TOKEN), base);
      }
      assert.equal(reader.requests.length, 0);
    } finally {
      await reader.close();
    }
  });

  test(`a doc over the reader's ${MAX_BODY_BYTES}-byte body cap is refused by name and sends nothing`, async () => {
    const reader = await startFakeReader();
    try {
      const doc = { blocks: [{ id: 'p', type: 'paragraph', text: 'x'.repeat(3 * 1024 * 1024) }] };
      const answer = await render(doc, { base: reader.base, token: FAKE_TOKEN, timeoutMs: HANG_MS });
      assert.equal(answer.ok, false);
      assert.match(answer.error, new RegExp(`over the reader's ${MAX_BODY_BYTES}-byte body cap; local formats have no such cap`));
      assert.equal(reader.requests.length, 0);
    } finally {
      await reader.close();
    }
  });

  test('a reader that errors, answers no html, answers junk, redirects, is too big, is gone, or is slow', async () => {
    for (const [options, pattern] of [
      [{ status: 500 }, /answered 500: .*fake reader answers 500/],
      [{ status: 429, headers: { 'retry-after': '7' } }, /answered 429 \(retry after 7\): .*fake reader answers 429/],
      [{ status: 500, headers: { 'retry-after': '7' } }, /answered 500: /],
      [{ raw: '{"nohtml":1}' }, /answered 200 without an html string/],
      [{ raw: 'not json' }, /answered 200 without an html string/],
      [{ status: 302, raw: '' }, /failed/],
      [{ status: 204, raw: '' }, /answered 204 without an html string/],
      [{ raw: JSON.stringify({ html: 'x'.repeat(MAX_HTML_BYTES) }) }, new RegExp(`more than ${MAX_HTML_BYTES} bytes`)],
    ]) {
      const reader = await startFakeReader(options);
      try {
        toolError(await renderWith({ BARKPARK_URL: reader.base }), pattern);
      } finally {
        await reader.close();
      }
    }
    const emoji = await startFakeReader({ status: 500, raw: `${'a'.repeat(499)}\u{1f600} more` });
    try {
      const answer = await render({ blocks: [] }, { base: emoji.base, token: FAKE_TOKEN, timeoutMs: HANG_MS });
      assert.equal(answer.error, `the reader answered 500: ${'a'.repeat(499)}`);
      assert.ok(answer.error.isWellFormed());
    } finally {
      await emoji.close();
    }
    const full = await startFakeReader({ raw: JSON.stringify({ html: 'x'.repeat(MAX_HTML_BYTES - 11) }) });
    try {
      assert.equal((await render({ blocks: [] }, { base: full.base, token: FAKE_TOKEN, timeoutMs: HANG_MS })).html.length, MAX_HTML_BYTES - 11);
      await render([{ id: 'b', type: 'divider' }], { base: full.base, token: FAKE_TOKEN, timeoutMs: HANG_MS });
      assert.deepEqual(JSON.parse(full.requests.at(-1).body), { blocks: [{ id: 'b', type: 'divider' }] });
    } finally {
      await full.close();
    }
    const gone = await startFakeReader();
    await gone.close();
    toolError(await renderWith({ BARKPARK_URL: gone.base }), /failed: connect ECONNREFUSED/);
    // A reader that never answers while the test runs: only BARKPARK_TIMEOUT_MS can end the
    // call, and the error names it. No clock is read; if the timeout did not fire, the call
    // would hang until the SDK request's hang deadline (HANG_MS) and fail. The verdict is which
    // deadline fires first. Whether the request reaches the reader inside the 300 ms is the
    // machine's speed, so the reader's count is only bounded: one request at most. The server's
    // own fetches are counted exactly (test/fetch-probe.mjs): one, so no retry and no second
    // fetch after the timeout. The second run holds the server busy past the 300 ms before its
    // fetch starts, so nothing is sent (the reader gets no request), and the verdict is the same.
    for (const stallMs of [0, 1_000]) {
      const slow = await startFakeReader({ delayMs: 600_000 });
      try {
        const client = await connect({ BARKPARK_TOKEN: FAKE_TOKEN, BARKPARK_URL: slow.base, BARKPARK_TIMEOUT_MS: '300', FETCH_STALL_MS: String(stallMs) }, [FETCH_PROBE]);
        let log = '';
        client.serverStderr.on('data', (chunk) => (log += chunk));
        const ended = new Promise((resolve) => client.serverStderr.on('end', resolve));
        try {
          toolError(await call(client, 'render', { doc: SAMPLE }), /no answer within 300 ms/);
        } finally {
          await client.close();
        }
        await ended; // the server has exited: every fetch it made is in the log
        assert.equal(log.match(/^fetch$/gm)?.length ?? 0, 1, `stall ${stallMs} ms: the server fetched once`);
        if (stallMs) assert.equal(slow.requests.length, 0, `stall ${stallMs} ms: the deadline ran out first, so the reader got no request`);
        else assert.ok(slow.requests.length <= 1, 'the reader got one request at most');
      } finally {
        await slow.close();
      }
    }
  });

  test('BARKPARK_URL keeps its path prefix', async () => {
    const reader = await startFakeReader();
    try {
      toolError(await renderWith({ BARKPARK_URL: `${reader.base}/w/ws/p/pj/` }), /answered 404/);
      assert.equal(reader.requests[0].url, '/w/ws/p/pj/v1/plugins/bulldocs/render');
    } finally {
      await reader.close();
    }
  });
});

describe('raw stdio: lines that are not MCP still get an answer', () => {
  let child;
  let lines;
  let waiters;
  before(() => {
    child = spawn(process.execPath, [BIN], { stdio: ['pipe', 'pipe', 'pipe'] });
    lines = [];
    waiters = [];
    let buffer = '';
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let at;
      while ((at = buffer.indexOf('\n')) !== -1) {
        lines.push(JSON.parse(buffer.slice(0, at)));
        buffer = buffer.slice(at + 1);
        waiters.shift()?.();
      }
    });
  });
  after(() => child.kill());

  const reply = async (text) => {
    const count = lines.length;
    const answered = new Promise((resolve) => waiters.push(resolve));
    child.stdin.write(text);
    let timer;
    await Promise.race([answered, new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`no answer within ${HANG_MS} ms`)), HANG_MS)))]).finally(() => clearTimeout(timer));
    assert.equal(lines.length, count + 1);
    return lines.at(-1);
  };

  test('not JSON is ParseError, not JSON-RPC is InvalidRequest, an unknown method is MethodNotFound', async () => {
    assert.deepEqual(await reply('not json\n'), { jsonrpc: '2.0', id: null, error: { code: ErrorCode.ParseError, message: 'message is not JSON' } });
    assert.equal((await reply('{"id":3,"foo":1}\n')).error.code, ErrorCode.InvalidRequest);
    assert.equal((await reply('{"id":3,"foo":1}\n')).id, 3);
    assert.equal((await reply('{"id":"s","foo":1}\n')).id, 's');
    assert.equal((await reply('{"jsonrpc":"2.0","id":4,"method":"nope"}\n')).error.code, ErrorCode.MethodNotFound);
    const bare = await reply('{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"validate"}}\n');
    assert.deepEqual([bare.error.code, bare.error.message.includes('validate needs doc')], [ErrorCode.InvalidParams, true]);
  });

  test('blank lines get no answer; a line ending in CRLF is read like one ending in LF', async () => {
    assert.deepEqual(await reply('\n  \r\n\t\n{"jsonrpc":"2.0","id":7,"method":"ping"}\n'), { jsonrpc: '2.0', id: 7, result: {} });
    assert.deepEqual(await reply('{"jsonrpc":"2.0","id":8,"method":"ping"}\r\n'), { jsonrpc: '2.0', id: 8, result: {} });
  });

  test('tools/call params of the wrong shape are InvalidParams naming the bad field; params null is not JSON-RPC, so InvalidRequest', async () => {
    for (const [params, field] of [
      ['{"name":"validate","arguments":[]}', /"arguments"/],
      ['{"name":"validate","arguments":"x"}', /"arguments"/],
      ['{"name":"validate","arguments":null}', /"arguments"/],
      [undefined, /"params"/],
      ['{"name":1,"arguments":{}}', /"name"/],
    ]) {
      const line = `{"jsonrpc":"2.0","id":6,"method":"tools/call"${params === undefined ? '' : `,"params":${params}`}}\n`;
      const { error } = await reply(line);
      assert.equal(error.code, ErrorCode.InvalidParams, line);
      assert.match(error.message, field, line);
    }
    assert.equal((await reply('{"jsonrpc":"2.0","id":6,"method":"tools/call","params":null}\n')).error.code, ErrorCode.InvalidRequest);
  });

  test('tools/call rejects unexpected argument keys and non-finite numbers over stdio', async () => {
    const callLine = (id, name, args) => `{"jsonrpc":"2.0","id":${id},"method":"tools/call","params":{"name":"${name}","arguments":${args}}}\n`;
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const { id, error } = await reply(callLine(14, 'validate', `{"doc":[],"${key}":null}`));
      assert.deepEqual([id, error.code, error.data], [14, ErrorCode.InvalidParams, { code: 'bad_argument' }]);
      assert.ok(error.message.includes(`takes no argument "${key}"`));
    }
    const { error } = await reply(callLine(15, 'render', '{"doc":[],"format":"text","width":1e999}'));
    assert.deepEqual([error.code, error.data], [ErrorCode.InvalidParams, { code: 'bad_argument' }]);
    assert.match(error.message, /width must be a whole number/);
    assert.deepEqual((await reply(callLine(16, 'validate', '{"doc":[]}'))).result.structuredContent, { ok: true });
  });

  test('a depth-5000 doc (10000 JSON levels, past what JSON.stringify can write): validate answers too_deep, explain names it, apply_ops and render refuse it', async () => {
    const deep = `{"blocks":[${'{"type":"section","blocks":['.repeat(5000)}{"type":"divider"}${']}'.repeat(5000)}]}`;
    const callLine = (id, name, args) => `{"jsonrpc":"2.0","id":${id},"method":"tools/call","params":{"name":"${name}","arguments":${args}}}\n`;
    const checked = (await reply(callLine(20, 'validate', `{"doc":${deep}}`))).result.structuredContent;
    assert.deepEqual(checked.errors.map((e) => e.code), ['too_deep']);
    const words = (await reply(callLine(21, 'explain', `{"errors":${JSON.stringify(checked.errors)},"doc":${deep}}`))).result.structuredContent;
    assert.match(words.explanations[0].where, /› block 1 \(section\)$/);
    for (const [id, name] of [[22, 'apply_ops'], [23, 'render']]) {
      const refused = await reply(callLine(id, name, `{"doc":${deep}${name === 'apply_ops' ? ',"ops":[]' : ''}}`));
      assert.equal(refused.id, id);
      assert.equal(refused.error.code, ErrorCode.InvalidParams);
      assert.match(refused.error.message, new RegExp(`nest deeper than MAX_VALUE_DEPTH \\(${MAX_VALUE_DEPTH}\\) JSON levels.*validate`));
    }
  });

  test(`a message past ${MAX_MESSAGE_BYTES} bytes is InvalidRequest under its own id, wherever the id sits, and the next call works`, async () => {
    const pad = 'x'.repeat(MAX_MESSAGE_BYTES);
    const tail = await reply(`{"method":"tools/call","params":{"name":"validate","arguments":{"doc":{"blocks":[],"pad":"${pad}${'y'.repeat(1 << 20)}"}}},"jsonrpc":"2.0","id":9}\n`);
    assert.equal(tail.id, 9);
    assert.equal(tail.error.code, ErrorCode.InvalidRequest);
    assert.match(tail.error.message, new RegExp(`the limit is ${MAX_MESSAGE_BYTES}`));
    const head = await reply(`{"jsonrpc":"2.0","id":"ten","method":"tools/call","params":{"pad":"${pad}"}}\n`);
    assert.equal(head.id, 'ten');
    assert.equal((await reply(`{"jsonrpc":"2.0","id":0,"method":"tools/call","params":{"pad":"${pad}"}}\n`)).id, 0);
    assert.equal((await reply(`{"jsonrpc":"2.0","id":"\\x","method":"tools/call","params":{"pad":"${pad}"}}\n`)).id, null);
    const sized = (extra) => {
      const line = (pad) => `{"jsonrpc":"2.0","id":12,"method":"tools/call","params":{"name":"explain","arguments":{"errors":[],"pad":"${pad}"}}}`;
      return `${line('x'.repeat(MAX_MESSAGE_BYTES - line('').length + extra))}\n`;
    };
    assert.match((await reply(sized(0))).error.message, /takes no argument "pad"/);
    assert.match((await reply(sized(1))).error.message, new RegExp(`the limit is ${MAX_MESSAGE_BYTES}`));
    const ok = await reply('{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"validate","arguments":{"doc":{"blocks":[]}}}}\n');
    assert.deepEqual(ok.result.structuredContent, { ok: true });
  });
});

describe('the bin run in a terminal', () => {
  const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { input: '', encoding: 'utf8', timeout: HANG_MS });

  test('--help prints usage, the tools and the env vars, and exits 0', () => {
    const { status, stdout } = run('--help');
    assert.equal(status, 0);
    assert.match(stdout, /^Usage: portable-doc-mcp/m);
    for (const word of [...TOOL_NAMES, 'BARKPARK_URL', 'BARKPARK_TOKEN', 'BARKPARK_TIMEOUT_MS']) assert.match(stdout, new RegExp(`\\b${word}\\b`), word);
    const listed = stdout.slice(stdout.indexOf('\nTools:\n'), stdout.indexOf('\nEnvironment:')).split('\n').slice(2, -1).map((l) => l.trim().split(/\s+/)[0]);
    assert.deepEqual(listed, TOOL_NAMES, 'one --help line per tool file, in order');
  });

  test('--version prints the package version and exits 0', () => {
    const version = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8')).version;
    for (const flag of ['--version', '-v']) {
      const { status, stdout } = run(flag);
      assert.equal(status, 0, flag);
      assert.equal(stdout, `${version}\n`, flag);
    }
  });

  test('any other argument is refused with exit 2', () => {
    const { status, stdout, stderr } = run('--nope');
    assert.equal(status, 2);
    assert.equal(stdout, '');
    assert.match(stderr, /takes no arguments/);
  });

  test('a bad BARKPARK_TIMEOUT_MS is warned about on stderr at startup', () => {
    const { stderr } = spawnSync(process.execPath, [BIN], { input: '', encoding: 'utf8', timeout: HANG_MS, env: { ...process.env, BARKPARK_TIMEOUT_MS: '0' } });
    assert.match(stderr, /^portable-doc-mcp: BARKPARK_TIMEOUT_MS "0"/m);
  });
});
