// split points a #link at the part that now holds its heading: #configure becomes ./02-configure.json#configure.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-links-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const heading = (value, level = 2) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const hrefs = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks.filter((b) => b.type === 'paragraph').map((b) => b.content[0].marks[0].href);
const guide = { title: 'Guide', blocks: [linked('#configure'), heading('Install'), linked('#install'), linked('#configure'), heading('Configure'), linked('https://example.com/a')] };

test('split points #configure at ./02-configure.json#configure, leaves #install, names two moves, and links --check passes', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    fs.writeFileSync(file, JSON.stringify(guide));
    const r = await call(['split', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readdirSync(out).sort(), ['00-intro.json', '01-install.json', '02-configure.json']);
    assert.deepEqual(hrefs(path.join(out, '00-intro.json')), ['./02-configure.json#configure']);
    assert.deepEqual(hrefs(path.join(out, '01-install.json')), ['#install', './02-configure.json#configure']);
    assert.deepEqual(hrefs(path.join(out, '02-configure.json')), ['https://example.com/a']);
    assert.equal(
      r.stderr,
      `${path.join(out, '00-intro.json')}: /blocks/0: link #configure -> ./02-configure.json#configure\n` +
        `${path.join(out, '01-install.json')}: /blocks/2: link #configure -> ./02-configure.json#configure\n`,
    );
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
  }));

test('--keep-links leaves both #configure links as they were, with no link line', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    fs.writeFileSync(file, JSON.stringify(guide));
    const r = await call(['split', file, '-o', out, '--keep-links']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    assert.deepEqual(hrefs(path.join(out, '00-intro.json')), ['#configure']);
    assert.deepEqual(hrefs(path.join(out, '01-install.json')), ['#install', '#configure']);
  }));

test('a heading that was #setup-2 in the whole doc is linked by #setup, its anchor in its part', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    const blocks = [heading('Install'), heading('Setup', 3), linked('#setup-2'), heading('Configure'), heading('Setup', 3), linked('#setup-2')];
    fs.writeFileSync(file, JSON.stringify({ blocks }));
    const r = await call(['split', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hrefs(path.join(out, '01-install.json')), ['./02-configure.json#setup']);
    assert.deepEqual(hrefs(path.join(out, '02-configure.json')), ['#setup']);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
  }));

test('split --dry-run counts the links it would move and writes nothing', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    fs.writeFileSync(file, JSON.stringify(guide));
    const r = await call(['split', file, '-o', out, '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '2 links would move\n');
    assert.equal(fs.existsSync(out), false);
  }));
