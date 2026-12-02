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

test('render --format rst prints reStructuredText, and says on stderr where a mark rst cannot nest was written as words', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-rst-'));
  const file = path.join(dir, 'tool.json');
  const blocks = [
    { type: 'heading', level: 1, content: [{ type: 'text', value: 'Tool' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'docs', marks: [{ type: 'bold' }, { type: 'link', href: 'https://example.com' }] }] },
  ];
  fs.writeFileSync(file, JSON.stringify({ title: 'Tool', blocks }));
  const r = run(['render', file, '--format', 'rst']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'Tool\n====\n\n`docs <https://example.com>`__\n');
  assert.match(r.stderr, /\/blocks\/1: reStructuredText cannot mark words inside a link/);
});
