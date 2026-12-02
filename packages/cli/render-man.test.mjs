import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });

test('render --format man prints a man page with --name and --man-section in its header; those flags are for man alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-man-'));
  const file = path.join(dir, 'tool.json');
  const blocks = [
    { type: 'heading', level: 1, content: [{ type: 'text', value: 'tool' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'make pages' }] },
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'OPTIONS' }] },
  ];
  fs.writeFileSync(file, JSON.stringify({ title: 'Tool', meta: { version: '2.0' }, blocks }));
  const r = run(['render', file, '--format', 'man', '--name', 'tool', '--man-section', '8']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '.TH "TOOL" "8" "" "2.0"\n.SH NAME\ntool \\- make pages\n.SH "OPTIONS"\n');
  assert.match(run(['render', file, '--format', 'man', '--man-section', 'x']).stderr, /--man-section must be 1 to 9/);
  const bad = run(['render', file, '--name', 'tool']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--name is for --format man/);
});
