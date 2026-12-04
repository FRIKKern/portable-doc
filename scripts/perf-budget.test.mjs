// Every read-only command, and every read-only MCP tool through its handler, finishes one large
// valid doc inside a CPU budget. The fixtures elsewhere are small, so a slow path (a quadratic
// walk, a regular expression per block, a re-validate per step) passes them and takes seconds
// here. The doc is built in memory from the block goldens: 20,000 top-level blocks and at least
// 2 MB of JSON, with headings, long paragraphs, and lists and callouts nested to MAX_DEPTH.
// Each run is timed in CPU (cpu-budget.mjs), so a busy CI machine does not move it, and fails
// naming the command and its time. Importers are left out: the shared work budget holds them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { MAX_DEPTH, validate, walkDepth } from '@portable-doc/validate';
import { main } from '../packages/cli/index.js';
import { TEXT_FORMATS } from '../packages/cli/text-formats.js';
import { MAX_ARGS_DEPTH } from '../packages/mcp/limits.js';
import { handlers } from '../packages/mcp/tools.js';
import { withinBudget } from './lib/cpu-budget.mjs';

const BLOCKS = 20_000;
const BYTES = 2_000_000;
// CPU ms for one run on the doc. A command whose work is inherently linear and still needs more
// gets its own row here, with the reason, instead of a raised default.
const DEFAULT_MS = 2000;
const BUDGET_MS = {
  // Eighteen rules, most a walk of every block of their own: linear, but many times over.
  lint: 3000,
  // The same rules through the handler, which swings from 1,449 to 3,157 ms between CI runners
  // on this doc with no change to lint. A rule made quadratic re-walks 20,000 blocks per block:
  // minutes, not seconds, so twice the worst run still catches it.
  'mcp lint': 6000,
  // validate, lint and the links check in one call.
  'mcp check': 4000,
  // validate, then two writers: the HTML part and the plain-text part wrapped at 72. About three
  // times render markdown, which swings from 460 to 1,000 ms between CI runners: 3,108 ms once.
  'mcp render email': 4000,
};
const budget = (name) => BUDGET_MS[name] ?? DEFAULT_MS;
const WORD = 'harbour';

const GOLDENS = new URL('../goldens/blocks/', import.meta.url);
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const chains = {
  list: (n) => Array.from({ length: n - 1 }).reduce((b, _, i) => ({ type: 'list', ordered: false, items: [{ content: t(`nested ${n - 1 - i}`), children: [b] }] }), { type: 'list', ordered: false, items: [t(`nested ${n}`)] }),
  callout: (n) => Array.from({ length: n - 1 }).reduce((b, _, i) => ({ type: 'callout', tone: 'info', content: t(`nested ${n - 1 - i}`), slots: { body: [b] } }), { type: 'callout', tone: 'info', content: t(`nested ${n}`) }),
};
const sentence = (i) => `Sentence ${i} of the long paragraph tells how the ${WORD} pilot reads the tide tables before the boats leave the quay.`;
const longParagraph = (n) => para(Array.from({ length: 30 }, (_, k) => sentence(n * 30 + k)).join(' '));

// A copy of a golden's block with each id made its own, so the repeats never share one.
function copied(value, tag) {
  if (Array.isArray(value)) return value.map((v) => copied(v, tag));
  if (value === null || typeof value !== 'object') return value;
  const out = {};
  for (const [key, v] of Object.entries(value)) out[key] = key === 'id' && typeof v === 'string' ? `${v}-${tag}` : copied(v, tag);
  return out;
}

/** Each golden block that validates on its own, by file name. */
function goldenBlocks() {
  return fs
    .readdirSync(GOLDENS)
    .filter((f) => f.endsWith('.golden.json'))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(new URL(f, GOLDENS), 'utf8')).input)
    .filter((block) => block !== null && typeof block === 'object' && !Array.isArray(block) && validate([block]).ok);
}

/** The large doc: a title, a toc, the nested chains, then goldens and short and long paragraphs, a heading every 100 blocks. */
function largeDoc(goldens) {
  const blocks = [{ type: 'heading', level: 1, text: 'The long harbour guide' }, { type: 'toc', items: [] }, chains.list(MAX_DEPTH), chains.callout(MAX_DEPTH)];
  let bytes = JSON.stringify(blocks).length;
  for (let i = 0; blocks.length < BLOCKS || bytes < BYTES; i++) {
    let block;
    if (i % 100 === 0) block = { type: 'heading', level: 2, text: `Part ${i / 100 + 1} of the guide` };
    else if (i % 200 === 50) block = longParagraph(i);
    else if (i % 3 === 0) block = copied(goldens[(i / 3) % goldens.length], `c${i}`);
    else block = para(`Line ${i} by the ${WORD} quay.`);
    blocks.push(block);
    bytes += JSON.stringify(block).length + 1;
  }
  return { title: 'The long harbour guide', blocks };
}

const goldens = goldenBlocks();
const doc = largeDoc(goldens);
const last = `/blocks/${doc.blocks.length - 1}`;
let dir;
let file;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-perf-budget-'));
  file = path.join(dir, 'large.json');
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
  // Load the commands once, so the first timed one is not charged for every module's import.
  await call(['--version']);
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: 0, stderr: '' };
  const io = { stdout: (s) => void (r.stdout += s.length), stderr: (s) => void (r.stderr += s), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** CPU microseconds `work()` took, awaited, with what it gave. */
async function timed(work) {
  const started = process.cpuUsage();
  const value = await work();
  const { user, system } = process.cpuUsage(started);
  return { value, used: user + system };
}

test('the large doc is valid, 20,000 blocks and 2 MB, nests to MAX_DEPTH and holds most golden block types', () => {
  assert.ok(goldens.length >= 40, `only ${goldens.length} golden blocks validate on their own`);
  assert.deepEqual(validate(doc), { ok: true });
  assert.ok(doc.blocks.length >= BLOCKS, `${doc.blocks.length} blocks`);
  assert.ok(JSON.stringify(doc).length >= BYTES, `${JSON.stringify(doc).length} bytes`);
  assert.deepEqual([validate([chains.list(MAX_DEPTH + 1)]).ok, validate([chains.callout(MAX_DEPTH + 1)]).ok], [false, false], 'the chains are at the depth limit');
  const types = new Set(doc.blocks.map((b) => b.type));
  for (const g of goldens) assert.ok(types.has(g.type), `golden ${g.type} is in the doc`);
});

// Each command as a user types it; exit 2 (usage error, unreadable file) would time nothing.
const COMMANDS = [
  ['validate'],
  ['lint'],
  ['links'],
  ['stats'],
  ['outline'],
  ['find', WORD],
  ['words'],
  ['excerpt'],
  ['tree'],
  ['get', '<file>', last],
  ['search', WORD],
  ['format', '--check'],
  ['toc', '--check'],
  ...TEXT_FORMATS.map((row) => ['render', '--format', row.name]),
];
const argv = (words) => (words.includes('<file>') ? words.map((w) => (w === '<file>' ? file : w)) : [...words, file]);
const label = (words) => words.filter((w) => w !== '<file>' && w !== last).join(' ');

for (const words of COMMANDS) {
  const name = `portable-doc ${label(words)}`;
  test(`${name} finishes the large doc inside ${budget(label(words))} ms of CPU`, async (ctx) => {
    const { value: r, used } = await timed(() => call(argv(words)));
    ctx.diagnostic(`${name}: ${Math.round(used / 1000)} ms of CPU`);
    assert.ok(r.status === 0 || r.status === 1, `${name} exited ${r.status}: ${r.stderr.slice(0, 500)}`);
    assert.ok(r.stdout > 0 || ['format --check', 'toc --check', 'validate'].includes(label(words)), `${name} printed nothing`);
    withinBudget(budget(label(words)), used, name);
  });
}

// Each read-only tool with the arguments it needs. find goes by type: its words run under a
// wall-clock stop (time-limit.js), which a loaded machine could trip. The server refuses
// arguments of more than MAX_NODES values before any handler runs; the handler is called here
// on the same doc as the commands, so its own work is what is timed.
const TOOLS = [
  ['validate', { doc }],
  ['check', { doc }],
  ['lint', { doc }],
  ['links', { doc }],
  ['stats', { doc }],
  ['outline', { doc }],
  ['find', { doc, type: 'heading' }],
  ['words', { doc }],
  ['excerpt', { doc }],
  ['tree', { doc }],
  ['get', { doc, key: last }],
  ['search', { docs: [{ name: 'large.json', doc }], query: WORD }],
  ['format', { doc }],
  ['toc', { doc }],
  ['images', { doc }],
  ...TEXT_FORMATS.filter((row) => row.mcp).map((row) => [`render ${row.name}`, { doc, format: row.name }]),
];
const HANDLERS = handlers({});

for (const [name, args] of TOOLS) {
  const tool = name.split(' ')[0];
  test(`the MCP tool ${name} finishes the large doc inside ${budget(`mcp ${name}`)} ms of CPU`, async (ctx) => {
    assert.ok(Object.hasOwn(HANDLERS, tool), `no MCP tool ${tool}`);
    const size = { depth: walkDepth(args, { limit: MAX_ARGS_DEPTH }), over: null };
    const { value: reply, used } = await timed(() => HANDLERS[tool](args, size));
    ctx.diagnostic(`mcp ${name}: ${Math.round(used / 1000)} ms of CPU`);
    assert.notEqual(reply.isError, true, `mcp ${name} answered an error: ${reply.content?.[0]?.text?.slice(0, 500)}`);
    withinBudget(budget(`mcp ${name}`), used, `mcp ${name}`);
  });
}
