import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
/** A folder under the temp one holding `files` (name to doc, or text), its path back. */
function folder(name, files) {
  const dir = path.join(root, name);
  for (const [file, doc] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), typeof doc === 'string' ? doc : JSON.stringify(doc));
  }
  return dir;
}
const doc = (title, ...blocks) => ({ title, meta: { lang: 'en' }, blocks: [{ type: 'heading', level: 1, text: title }, ...blocks] });
const para = (text) => ({ type: 'paragraph', text });
const linkTo = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See the tides', marks: [{ type: 'link', href }] }] });
const SKIPPED = ['drafts', 'reviews'];

const clean = folder('clean', { 'guide.json': doc('Guide', linkTo('./tides.json')), 'tides.json': doc('Tides', para('Tides turn twice a day.')) });
const broken = folder('broken', {
  'guide.json': doc('Guide', linkTo('./gone.json')),
  'bad.json': doc('Bad', { type: 'paragraf', text: 'Tides turn twice a day.' }),
});

test('a folder with one check error and one dead link fails check and links with their counts and exits 1', async () => {
  const r = await call(['preflight', broken]);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.split('\n');
  assert.equal(lines[0], 'check          fail  1');
  assert.equal(lines[1], 'links          fail  1');
  assert.equal(lines[2], 'accessibility  pass');
  assert.match(r.stdout, /\ncheck: 1 problem\n {2}.*bad\.json at \/blocks\/1\/type: unknown_block_type: "paragraf"/);
  assert.match(r.stdout, /\nlinks: 1 problem\n {2}.*guide\.json at \/blocks\/1: \.\/gone\.json is not there\n/);
  assert.match(r.stdout, /\n2 failed, 2 passed, 2 skipped\n$/);
});

test('a clean folder passes every area that runs and exits 0', async () => {
  const r = await call(['preflight', clean]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.split('\n').slice(0, 6).map((l) => l.split(/\s+/).slice(0, 2).join(' ')), ['check pass', 'links pass', 'accessibility pass', 'drafts skipped', 'reviews skipped', 'translations pass']);
});

test('--skip leaves areas out, and an unknown area is a usage error', async () => {
  const r = await call(['preflight', broken, '--skip', 'links']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^links {10}skipped {2}left out by --skip$/m);
  assert.doesNotMatch(r.stdout, /gone\.json/);
  assert.equal((await call(['preflight', broken, '--skip', 'check,links'])).status, 0);
  const bad = await call(['preflight', broken, '--skip', 'spelling']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown area spelling in --skip; the areas: check, links, accessibility, drafts, reviews, translations/);
});

test('areas whose checks docs cannot have yet show skipped with the reason', async () => {
  const { areas } = JSON.parse((await call(['preflight', clean, '--json'])).stdout);
  for (const name of SKIPPED) {
    const area = areas.find((a) => a.name === name);
    assert.equal(area.status, 'skipped');
    assert.match(area.reason, /does not have yet/);
  }
});

test('--json gives { areas: [{ name, status, count, problems, reason }] } with every problem', async () => {
  const r = await call(['preflight', broken, '--json']);
  assert.equal(r.status, 1);
  const { areas, ...rest } = JSON.parse(r.stdout);
  assert.deepEqual(rest, {});
  assert.deepEqual(areas.map((a) => [a.name, a.status, a.count]), [['check', 'fail', 1], ['links', 'fail', 1], ['accessibility', 'pass', 0], ['drafts', 'skipped', 0], ['reviews', 'skipped', 0], ['translations', 'pass', 0]]);
  for (const a of areas) assert.deepEqual(Object.keys(a), ['name', 'status', 'count', 'problems', 'reason']);
  assert.deepEqual(areas[1].problems, [{ file: path.join(broken, 'guide.json'), path: '/blocks/1', message: './gone.json is not there' }]);
});

test('accessibility fails docs under preflight.minA11y (90 when unset), and translations names the missing ones', async () => {
  const blocks = [{ type: 'heading', level: 1, text: 'Tides' }, para('Tides turn twice a day.')];
  // No meta.lang and an image with no alt text: 100 - 10 - 10 = 80.
  const weak = { title: 'Tides', blocks: [...blocks, { type: 'image', src: 'https://example.com/tide.png' }] };
  const dir = folder('a11y', { 'tides.json': weak, 'guide.json': doc('Guide', para('Moor here.')), 'guide.nb.json': doc('Guide', para('Fortoy her.')) });
  const r = await call(['preflight', dir]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^accessibility {2}fail {2}1$/m);
  assert.match(r.stdout, /tides\.json: scores 80, under 90; first /);
  assert.match(r.stdout, /^translations {3}fail {2}1$/m);
  assert.match(r.stdout, /tides\.json: no nb translation \(tides\.nb\.json\)/);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ preflight: { minA11y: 80 } }));
  assert.match((await call(['preflight', dir])).stdout, /^accessibility {2}pass$/m);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ preflight: { minA11y: 101 } }));
  assert.equal((await call(['preflight', dir])).status, 2);
});

test('a file in place of the folder is a usage error, and a doc that cannot be read exits 2 naming it', async () => {
  assert.equal((await call(['preflight', path.join(clean, 'guide.json')])).status, 2);
  const dir = folder('unreadable', { 'guide.json': doc('Guide'), 'bad.json': '{ "blocks": [ }' });
  const r = await call(['preflight', dir]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /bad\.json/);
});
