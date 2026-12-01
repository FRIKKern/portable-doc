import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });

/** A temp folder holding `docs`, a map from file name to doc. */
function folder(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-command-'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  return dir;
}

const broken = () =>
  folder({
    'a-type.json': { blocks: [{ type: 'nope' }] },
    'b-alt.json': { blocks: [{ type: 'image', src: 'https://example.com/harbour.png' }] },
    'c-link.json': { blocks: [linked('the guide', './missing.json')] },
  });

test('check prints one line from each of validate, lint and links, their counts, and exits 1', async () => {
  const dir = broken();
  const r = await call(['check', dir]);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  const of = (check) => lines.filter((l) => l.includes(`: ${check} `));
  // The unknown type is validate's; how many errors it gives is validate's own business.
  assert.ok(of('validate').length >= 1, r.stdout);
  assert.ok(of('validate').every((l) => l.startsWith(`${path.join(dir, 'a-type.json')}: validate `)), r.stdout);
  assert.ok(of('validate').some((l) => l.startsWith(`${path.join(dir, 'a-type.json')}: validate unknown_block_type at /blocks/0`)), r.stdout);
  assert.deepEqual(of('lint'), [`${path.join(dir, 'b-alt.json')}: lint image-alt at /blocks/0: the image has no alt text; say what it shows in alt`]);
  assert.deepEqual(of('links'), [`${path.join(dir, 'c-link.json')}: links missing at /blocks/0: ./missing.json is not there`]);
  const n = of('validate').length;
  assert.deepEqual(lines.slice(-3), [`validate: ${n} problem${n === 1 ? '' : 's'}`, 'lint: 1 problem', 'links: 1 problem']);
  fs.rmSync(dir, { recursive: true });
});

test('check exits 0 on a clean folder with three zero counts', async () => {
  const dir = folder({ 'a.json': { blocks: [words('Boats leave at noon.'), linked('the fuel dock', './b.json')] }, 'b.json': { blocks: [words('The dock opens at six.')] } });
  const r = await call(['check', dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, 'validate: 0 problems\nlint: 0 problems\nlinks: 0 problems\n');
  fs.rmSync(dir, { recursive: true });
});

test('check --skip lint leaves the alt line and the lint count out', async () => {
  const dir = broken();
  const r = await call(['check', '--skip', 'lint', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(!r.stdout.includes('image-alt'), r.stdout);
  assert.ok(!r.stdout.includes('lint: '), r.stdout);
  assert.match(r.stdout, /\nvalidate: \d+ problems?\nlinks: 1 problem\n$/);
  const unknown = await call(['check', '--skip', 'spelling', dir]);
  assert.equal(unknown.status, 2);
  fs.rmSync(dir, { recursive: true });
});

test('check --json prints rows of { file, check, rule, path, message }', async () => {
  const dir = broken();
  const r = await call(['check', '--json', dir]);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(
    rows.map((row) => Object.keys(row)),
    rows.map(() => ['file', 'check', 'rule', 'path', 'message']),
  );
  const checks = rows.map((row) => row.check);
  assert.ok(checks.indexOf('lint') > 0 && checks.every((c, i) => c === (i < checks.length - 2 ? 'validate' : i === checks.length - 2 ? 'lint' : 'links')), checks.join());
  assert.deepEqual(rows.at(-2), { file: path.join(dir, 'b-alt.json'), check: 'lint', rule: 'image-alt', path: '/blocks/0', message: 'the image has no alt text; say what it shows in alt' });
  assert.deepEqual(rows.at(-1), { file: path.join(dir, 'c-link.json'), check: 'links', rule: 'missing', path: '/blocks/0', message: './missing.json is not there' });
  fs.rmSync(dir, { recursive: true });
});

test('check exits 2 for an unreadable file and for no file', async () => {
  const dir = folder({});
  fs.writeFileSync(path.join(dir, 'bad.json'), '{');
  const r = await call(['check', dir]);
  assert.equal(r.status, 2);
  assert.ok(r.stderr.startsWith(`${path.join(dir, 'bad.json')}: `), r.stderr);
  assert.equal((await call(['check'])).status, 2);
  fs.rmSync(dir, { recursive: true });
});
