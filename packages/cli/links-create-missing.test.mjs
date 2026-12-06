// SPDX-License-Identifier: Apache-2.0
// links --create-missing writes a stub doc for each [[wikilink]] or ./link whose doc is not written yet,
// inside the folder only and never over a file; check's stubs note and report keep the stubs in view.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-create-missing-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => ({ type: 'text', value });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [text(target)] }] });
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

let n = 0;
function folder(docs) {
  const dir = path.join(tmp, `docs-${n++}`);
  for (const [name, doc] of Object.entries(docs)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof doc === 'string' ? doc : `${JSON.stringify(doc, null, 2)}\n`);
  }
  return dir;
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// api, intro and zeta all link the missing Rate Limits page (zeta in other case); intro links ./guides/setup.json,
// api a doc outside the folder and the Intro doc that is there.
const DOCS = () => ({
  'api.json': { title: 'API', blocks: [wiki('Rate Limits'), linked('../outside.json'), wiki('Intro')] },
  'intro.json': { title: 'Intro', blocks: [wiki('Rate Limits'), linked('./guides/setup.json')] },
  'zeta.json': { title: 'Zeta', blocks: [wiki('rate limits')] },
});
const backLinks = (doc) => doc.blocks[0].content.filter((c) => c.marks).map((c) => c.marks[0].href);

test('each missing wikilink and ./link gets one stub doc with its title, meta.stub and the docs linking to it', async () => {
  const dir = folder(DOCS());
  const r = await call(['links', '--create-missing', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `created ${path.join(dir, 'rate-limits.json')}\ncreated ${path.join(dir, 'guides/setup.json')}\ncreated 2 stub docs\n`);
  const [limits, setup] = [read(path.join(dir, 'rate-limits.json')), read(path.join(dir, 'guides/setup.json'))];
  assert.deepEqual([limits.title, limits.meta, backLinks(limits).sort()], ['Rate Limits', { stub: true }, ['./api.json', './intro.json', './zeta.json']]);
  assert.deepEqual([setup.title, setup.meta, backLinks(setup)], ['Setup', { stub: true }, ['../intro.json']]);
  assert.match(JSON.stringify(limits.blocks[0]), /This page is a stub/);
  for (const doc of [limits, setup]) assert.equal(validate(doc).ok, true);
  // A link leaving the folder is never created.
  assert.equal(fs.existsSync(path.join(tmp, 'outside.json')), false);
  // The links resolve now; only the one leaving the folder is still missing.
  const check = await call(['links', '--check', dir]);
  assert.deepEqual(check.stdout.match(/missing \S+/g), ['missing ../outside.json']);
});

test('--dry-run names what it would create and writes nothing', async () => {
  const dir = folder(DOCS());
  const r = await call(['links', '--create-missing', '--dry-run', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `would create ${path.join(dir, 'rate-limits.json')}\nwould create ${path.join(dir, 'guides/setup.json')}\nwould create 2 stub docs\n`);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['api.json', 'intro.json', 'zeta.json']);
});

test('an existing file a link implies is never touched, and nothing to create says so', async () => {
  const dir = folder({ ...DOCS(), 'rate-limits.json': '{ "title": "Limits", "blocks": [] }\n', 'guides/setup.json': '{ "title": "Set up", "blocks": [] }\n' });
  const r = await call(['links', '--create-missing', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'created 0 stub docs\n');
  assert.equal(fs.readFileSync(path.join(dir, 'rate-limits.json'), 'utf8'), '{ "title": "Limits", "blocks": [] }\n');
  assert.equal(fs.readFileSync(path.join(dir, 'guides/setup.json'), 'utf8'), '{ "title": "Set up", "blocks": [] }\n');
});

test('--template gives each stub the template blocks after its note; --template alone and --create-missing with --check are usage errors', async () => {
  const dir = folder(DOCS());
  const r = await call(['links', '--create-missing', '--template', 'meeting', dir]);
  assert.equal(r.status, 0, r.stderr);
  const limits = read(path.join(dir, 'rate-limits.json'));
  assert.deepEqual([limits.title, limits.meta.stub, limits.blocks.length > 1, validate(limits).ok], ['Rate Limits', true, true, true]);
  assert.equal((await call(['links', '--template', 'meeting', dir])).status, 2);
  assert.equal((await call(['links', '--create-missing', '--check', dir])).status, 2);
});

test('check ends with a stubs note naming them, --skip stubs silences it, and report lists them', async () => {
  const dir = folder(DOCS());
  await call(['links', '--create-missing', dir]);
  const on = await call(['check', '--only', 'stubs', dir]);
  assert.equal(on.status, 0, on.stdout + on.stderr);
  assert.match(on.stdout, /^stubs: 2 stub docs not written yet: \S+(guides\/setup|rate-limits)\.json, \S+(guides\/setup|rate-limits)\.json\n$/);
  assert.match((await call(['check', '--skip', 'lint', dir])).stdout, /\nstubs: 2 stub docs not written yet: /);
  assert.doesNotMatch((await call(['check', '--skip', 'lint,stubs', dir])).stdout, /stubs/);
  const data = JSON.parse((await call(['report', '--json', dir])).stdout);
  assert.deepEqual(data.stubs.map((f) => path.basename(f)).sort(), ['rate-limits.json', 'setup.json']);
  assert.match((await call(['report', dir])).stdout, /<h2>Stubs<\/h2>[\s\S]*rate-limits\.json/);
  assert.doesNotMatch((await call(['report', folder(DOCS())])).stdout, /<h2>Stubs<\/h2>/);
});

test('a link through a symlinked folder that leads out of the folder gets no stub there', { skip: process.platform === 'win32' }, async () => {
  const away = fs.mkdtempSync(path.join(tmp, 'away-'));
  const dir = folder({ 'a.json': { title: 'A', blocks: [linked('./out/new.json'), linked('./here.json')] } });
  fs.symlinkSync(away, path.join(dir, 'out'), 'dir');
  const r = await call(['links', '--create-missing', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(away), []);
  assert.equal(read(path.join(dir, 'here.json')).meta.stub, true);
});
