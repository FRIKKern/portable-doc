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

test('render --format asciidoc prints the doc as AsciiDoc, its markup characters as references', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-asciidoc-'));
  const file = path.join(dir, 'notes.json');
  const blocks = [
    { type: 'heading', level: 1, content: [{ type: 'text', value: 'Hello' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'A *star*.' }] },
  ];
  fs.writeFileSync(file, JSON.stringify({ title: 'Notes', blocks }));
  const r = run(['render', file, '--format', 'asciidoc']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '= Notes\n\n== Hello\n\nA &#42;star&#42;.\n');
});
