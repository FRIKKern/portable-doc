// linked-heading-id: a heading with no id that links reach by its anchor is named with how many links, over a
// folder counting every doc's links; lint --fix gives it that anchor as its id, so the links still resolve.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix.js';

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const text = (value) => [{ type: 'text', value }];
const heading = (words, id) => ({ type: 'heading', level: 2, content: text(words), ...(id ? { id } : {}) });
const link = (href, words) => ({ type: 'paragraph', content: [{ type: 'link', href, children: text(words) }] });
// Install has no id and b.json links to it; Moorings has an id; Fees has no id and no link reaches it.
const a = { title: 'Harbour', blocks: [heading('Install'), heading('Moorings', 'moorings'), heading('Fees')] };
const b = { title: 'Guide', blocks: [link('./a.json#install', 'the install steps'), link('./a.json#moorings', 'the moorings')] };
const MESSAGE = 'the heading has no id and 1 link reaches its anchor #install, so editing its words breaks them; give it the id install';

/** A temp git root holding a.json and b.json. */
function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'linked-heading-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(a));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(b));
  return dir;
}

test('over a folder, the heading b.json links to with no id is one problem naming 1 link; one doc alone counts its own links', async () => {
  const dir = folder();
  try {
    const r = await call(dir, ['lint', '.', '--json', '--no-config']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const found = JSON.parse(r.stdout).flatMap((d) => d.problems.map((p) => ({ file: path.basename(d.file), ...p })));
    assert.deepEqual(found, [{ file: 'a.json', rule: 'linked-heading-id', path: '/blocks/0', message: MESSAGE }]);
    const alone = await call(dir, ['lint', 'a.json', '--json', '--no-config']);
    assert.equal(alone.status, 0, alone.stdout + alone.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('lint --fix --write gives the heading the id install, lint then finds nothing and the links still resolve', async () => {
  const dir = folder();
  try {
    const r = await call(dir, ['lint', '.', '--fix', '--write', '--no-config']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stderr, /a\.json: fixed linked-heading-id at \/blocks\/0: no id -> install\n/);
    const fixed = JSON.parse(fs.readFileSync(path.join(dir, 'a.json'), 'utf8'));
    assert.deepEqual(fixed.blocks, [heading('Install', 'install'), a.blocks[1], a.blocks[2]]);
    const links = await call(dir, ['links', '.', '--check']);
    assert.equal(links.status, 0, links.stdout + links.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('in one doc a #anchor link counts; a heading with an id, with no link, or whose anchor is a block id gives none', () => {
  const blocks = [heading('Tides'), link('#tides', 'the tides'), link('#tides', 'back to the tides'), heading('Fuel', 'fuel'), link('#fuel', 'fuel'), heading('Notes')];
  assert.deepEqual(lint(structuredClone(blocks)).filter((p) => p.rule === 'linked-heading-id').map((p) => [p.path, p.message.includes('2 links reach')]), [['/blocks/0', true]]);
  const taken = [heading('Notes'), { ...link('#notes', 'the notes'), id: 'notes' }];
  assert.deepEqual(lint(taken).filter((p) => p.rule === 'linked-heading-id'), []);
  assert.deepEqual(fixDoc(structuredClone(blocks), new Set(['linked-heading-id'])).fixes, [], '--ignore leaves it unfixed');
});

test('MCP lint with both docs sent gives the same problem, and fix: true the same id', async () => {
  const docs = [{ name: 'b.json', doc: b }, { name: 'a.json', doc: a }];
  const reply = (await callTool({}, 'lint', { docs })).structuredContent;
  assert.deepEqual(reply.docs, [{ name: 'a.json', problems: [{ rule: 'linked-heading-id', path: '/blocks/0', message: MESSAGE, severity: 'warning', uri: 'portable-doc://rules/linked-heading-id' }] }, { name: 'b.json', problems: [] }]);
  assert.deepEqual(reply.summary, { by_rule: { 'linked-heading-id': 1 }, docs_with_problems: 1 });
  const one = (await callTool({}, 'lint', { doc: a })).structuredContent;
  assert.deepEqual(one.problems, []);
  const fixed = (await callTool({}, 'lint', { docs, fix: true })).structuredContent.docs[0];
  assert.deepEqual(fixed.fixed, [{ rule: 'linked-heading-id', path: '/blocks/0', before: 'no id', after: 'install' }]);
  assert.deepEqual(fixed.doc.blocks[0], heading('Install', 'install'));
  assert.deepEqual(fixed.problems, []);
});
