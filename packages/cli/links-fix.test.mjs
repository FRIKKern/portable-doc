// links --check --fix rewrites each dead relative .json address, #name or [[target]] with one clear match, and lists the rest.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see ' }, { type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });

// setup.json was renamed set-up.json, #instal is a typo for #install, [[setup]] names the renamed doc,
// and ./tide.json is as near to ride.json as to tides.json, so it is left.
function folder(withTie = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-fix-'));
  fs.writeFileSync(path.join(dir, 'set-up.json'), JSON.stringify({ blocks: [heading('Ports')] }));
  fs.writeFileSync(path.join(dir, 'ride.json'), JSON.stringify({ blocks: [] }));
  fs.writeFileSync(path.join(dir, 'tides.json'), JSON.stringify({ blocks: [] }));
  const blocks = [heading('Install'), linked('./setup.json#ports'), linked('#instal'), ...(withTie ? [linked('./tide.json')] : []), wiki('setup')];
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify({ blocks }));
  return { dir, guide: path.join(dir, 'guide.json') };
}

const texts = (dir) => Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')]));
const TIE = /: missing \.\/tide\.json at \/blocks\/3; did you mean \.\/(ride|tides)\.json\?\n/;

test('links --check --fix rewrites a renamed file, a heading typo and a wikilink, leaves the tie listed, and exits 1', async () => {
  const { dir, guide } = folder();
  const r = await call(['links', '--check', '--fix', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.split('\n');
  assert.deepEqual(lines.slice(0, 3), [
    `${guide}: fixed ./setup.json#ports -> ./set-up.json#ports at /blocks/1`,
    `${guide}: fixed #instal -> #install at /blocks/2`,
    `${guide}: fixed [[setup]] -> [[set-up]] at /blocks/4`,
  ]);
  assert.match(r.stdout, TIE);
  assert.ok(r.stdout.endsWith('3 fixed, 1 left missing\n'), r.stdout);
  const doc = JSON.parse(fs.readFileSync(guide, 'utf8'));
  assert.equal(doc.blocks[1].content[0].marks[0].href, './set-up.json#ports');
  assert.equal(doc.blocks[2].content[0].marks[0].href, '#install');
  assert.equal(doc.blocks[3].content[0].marks[0].href, './tide.json');
  assert.equal(doc.blocks[4].content[1].target, 'set-up');

  const again = await call(['links', '--check', '--fix', dir]);
  assert.equal(again.status, 1);
  assert.doesNotMatch(again.stdout, /: fixed /);
  assert.ok(again.stdout.endsWith('0 fixed, 1 left missing\n'), again.stdout);
  fs.rmSync(dir, { recursive: true });
});

test('links --check --fix exits 0 when nothing is left dead', async () => {
  const { dir } = folder(false);
  const r = await call(['links', '--check', '--fix', dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.endsWith('3 fixed, 0 left missing\n'), r.stdout);
  const check = await call(['links', '--check', dir]);
  assert.equal(check.status, 0, check.stdout);
  fs.rmSync(dir, { recursive: true });
});

test('links --check --fix --dry-run lists what it would fix, changes no file, and exits 1', async () => {
  const { dir, guide } = folder();
  const before = texts(dir);
  const r = await call(['links', '--check', '--fix', '--dry-run', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stdout.startsWith(`${guide}: would fix ./setup.json#ports -> ./set-up.json#ports at /blocks/1\n`), r.stdout);
  assert.match(r.stdout, TIE);
  assert.ok(r.stdout.endsWith('3 to fix, no file written, 1 left missing\n'), r.stdout);
  assert.deepEqual(texts(dir), before);
  fs.rmSync(dir, { recursive: true });
});

test('links --check --fix --json lists fixed and left', async () => {
  const { dir, guide } = folder();
  const r = await call(['links', '--check', '--fix', '--json', dir]);
  assert.equal(r.status, 1, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.fixed, [
    { file: guide, path: '/blocks/1', from: './setup.json#ports', to: './set-up.json#ports' },
    { file: guide, path: '/blocks/2', from: '#instal', to: '#install' },
    { file: guide, path: '/blocks/4', from: '[[setup]]', to: '[[set-up]]' },
  ]);
  assert.equal(out.left.length, 1);
  assert.deepEqual({ ...out.left[0], near: undefined }, { file: guide, href: './tide.json', path: '/blocks/3', near: undefined });
  assert.match(out.left[0].near, /^\.\/(ride|tides)\.json$/);
  fs.rmSync(dir, { recursive: true });
});

test('links --fix needs --check, --dry-run needs --fix, and --fix needs files', async () => {
  assert.equal((await call(['links', '--fix', 'a.json'])).status, 2);
  assert.equal((await call(['links', '--check', '--dry-run', 'a.json'])).status, 2);
  assert.equal((await call(['links', '--check', '--fix', '-'])).status, 2);
});

test('check --fix fixes the dead links too', async () => {
  const { dir, guide } = folder();
  const r = await call(['check', dir, '--fix']);
  const fixed = r.stdout.split('\n').filter((l) => l.includes(' -> '));
  assert.deepEqual(fixed, [
    `${guide}: fixed ./setup.json#ports -> ./set-up.json#ports at /blocks/1`,
    `${guide}: fixed #instal -> #install at /blocks/2`,
    `${guide}: fixed [[setup]] -> [[set-up]] at /blocks/4`,
  ]);
  assert.match(r.stdout, /links: 1 problem\n/);
  const doc = JSON.parse(fs.readFileSync(guide, 'utf8'));
  assert.equal(doc.blocks[1].content[0].marks[0].href, './set-up.json#ports');
  assert.equal(doc.blocks[2].content[0].marks[0].href, '#install');
  fs.rmSync(dir, { recursive: true });
});
