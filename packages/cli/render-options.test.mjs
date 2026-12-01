import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });

const blocks = JSON.stringify([
  { type: 'heading', level: 2, text: 'Install' },
  { type: 'paragraph', text: 'Run the installer once, then open the harbour map and follow the tide tables for each quay along the northern shore.' },
]);

test('render --format html --heading-ids gives the heading its anchor', () => {
  const r = run(['render', '--format', 'html', '--heading-ids'], blocks);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<h2 id="install">Install<\/h2>/);
  const plain = run(['render', '--format', 'html'], blocks);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, /<h2>Install<\/h2>/, 'without the flag headings carry no id');
});

test('render --format html --standalone --heading-ids keeps the anchor in the page', () => {
  const r = run(['render', '--format', 'html', '--standalone', '--heading-ids'], blocks);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<h2 id="install">Install<\/h2>/);
});

test('render --format text --width 30 wraps every line at 30 cells', () => {
  const r = run(['render', '--format', 'text', '--width', '30'], blocks);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  assert.ok(lines.length > 4, 'the paragraph wraps');
  for (const line of lines) assert.ok(line.length <= 30, `line over 30 cells: ${JSON.stringify(line)}`);
});

test('render --width outside 20 to 1000, or not a number, is a usage error', () => {
  for (const w of ['5', '1001', '30.5', 'wide']) {
    const r = run(['render', '--format', 'text', `--width=${w}`], blocks);
    assert.equal(r.status, 2, `--width ${w}`);
    assert.match(r.stderr, /--width must be a whole number from 20 to 1000/);
  }
});

test('each flag with the wrong format is a usage error', () => {
  const ids = run(['render', '--format', 'text', '--heading-ids'], blocks);
  assert.equal(ids.status, 2);
  assert.match(ids.stderr, /--heading-ids is for --format html/);
  const width = run(['render', '--width', '72'], blocks);
  assert.equal(width.status, 2);
  assert.match(width.stderr, /--width is for --format text/);
});
