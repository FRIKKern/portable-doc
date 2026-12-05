// SPDX-License-Identifier: Apache-2.0
// preflight [folder] runs the release checks over a docs folder, one pass, fail or skipped line per area,
// and exits 1 when any area fails. Each folder is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preflight-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['preflight', ...args], io);
  return r;
}

const doc = (title, ...blocks) => ({ title, meta: { lang: 'en' }, blocks: [{ type: 'heading', level: 1, text: title }, ...blocks] });
const p = (text) => ({ type: 'paragraph', text });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'Read ' }, { type: 'text', value: 'the setup page', marks: [{ type: 'link', href }] }] });
const GUIDE = doc('Guide', p('Run the installer once.'), linked('./setup.json'));
const SETUP = doc('Setup', p('Set it up.'));

let n = 0;
/** A fresh folder holding `files` ({ path: doc }). */
function folder(files) {
  const dir = path.join(tmp, `f${n++}`);
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return dir;
}

const lineOf = (out, name) => out.split('\n').find((l) => l.startsWith(`${name} `));

test('a folder with one check error and one dead link fails check and links with counts and exits 1', async () => {
  const dir = folder({ 'guide.json': doc('Guide', linked('./gone.json')), 'broken.json': doc('Broken', { type: 'nope' }), 'setup.json': SETUP });
  const r = await call([dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(lineOf(r.stdout, 'check'), /^check +fail 1$/);
  assert.match(lineOf(r.stdout, 'links'), /^links +fail 1$/);
  assert.match(lineOf(r.stdout, 'accessibility'), /^accessibility +pass$/);
  assert.match(r.stdout, /\ncheck:\n {2}broken\.json at \/blocks\/1\/type: .*nope/);
  assert.match(r.stdout, /\nlinks:\n {2}guide\.json at \/blocks\/1: \.\/gone\.json is not there\n/);
});

test('a clean folder passes every area that runs and exits 0', async () => {
  const r = await call([folder({ 'guide.json': GUIDE, 'setup.json': SETUP })]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const area of ['check', 'links', 'accessibility', 'translations']) assert.match(lineOf(r.stdout, area), / pass$/, area);
  assert.doesNotMatch(r.stdout, /fail/);
});

test('areas whose commands are not in portable-doc show skipped with a reason', async () => {
  const r = await call([folder({ 'guide.json': GUIDE, 'setup.json': SETUP })]);
  assert.match(lineOf(r.stdout, 'drafts'), /^drafts +skipped: doc status is not in portable-doc yet$/);
  assert.match(lineOf(r.stdout, 'reviews'), /^reviews +skipped: review dates are not in portable-doc yet$/);
});

test('--skip leaves areas out; an unknown area is a usage error naming the areas', async () => {
  const dir = folder({ 'guide.json': doc('Guide', linked('./gone.json')) });
  const r = await call([dir, '--skip', 'links']);
  assert.equal(r.status, 0, r.stdout);
  assert.equal(lineOf(r.stdout, 'links'), undefined);
  assert.equal((await call([dir, '--skip', 'links,check,translations'])).stdout.split('\n')[0].split(/ +/)[0], 'accessibility');
  const bad = await call([dir, '--skip', 'link']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /unknown area "?link"? in --skip; the areas: check, links, accessibility, drafts, reviews, translations/);
});

test('--json gives { areas: [{ name, status, count, problems }] }, a reason on skipped ones', async () => {
  const r = await call([folder({ 'guide.json': doc('Guide', linked('./gone.json')) }), '--json']);
  assert.equal(r.status, 1);
  const { areas } = JSON.parse(r.stdout);
  assert.deepEqual(areas.map((a) => [a.name, a.status, a.count]), [['check', 'pass', 0], ['links', 'fail', 1], ['accessibility', 'pass', 0], ['drafts', 'skipped', 0], ['reviews', 'skipped', 0], ['translations', 'pass', 0]]);
  assert.deepEqual(areas[1].problems, [{ file: 'guide.json', path: '/blocks/1', message: './gone.json is not there' }]);
  assert.equal(areas[3].reason, 'doc status is not in portable-doc yet');
});

test('accessibility fails docs under preflight.minA11y, and translations names a source with no translation', async () => {
  const lacking = { title: 'Bare', blocks: [p('No heading and no language.')] };
  const dir = folder({ 'bare.json': lacking, 'guide.json': GUIDE, 'guide.nb.json': GUIDE, 'setup.json': SETUP });
  const r = await call([dir, '--skip', 'check,links']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^accessibility +pass$/m, 'bare.json scores 82, over the default 80');
  assert.match(r.stdout, /\ntranslations:\n {2}bare\.nb\.json: no nb translation of bare\.json\n {2}setup\.nb\.json: no nb translation of setup\.json\n/);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ preflight: { minA11y: 100 } }));
  const strict = await call([dir, '--skip', 'check,links,translations', '--json']);
  assert.deepEqual(JSON.parse(strict.stdout).areas[0].problems, [{ file: 'bare.json', path: '', message: 'scores 82, under 100' }]);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ preflight: { minA11y: 101 } }));
  assert.equal((await call([dir])).status, 2);
});

test('a missing folder or a file is a usage error', async () => {
  for (const given of [path.join(tmp, 'missing'), path.join(folder({ 'a.json': SETUP }), 'a.json')]) {
    const r = await call([given]);
    assert.equal(r.status, 2, given);
    assert.match(r.stderr, /is not a folder/);
  }
});
