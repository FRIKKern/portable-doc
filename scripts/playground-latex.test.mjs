// The playground's LaTeX tab: the article it shows, what Copy puts on the clipboard and the .tex Download saves.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { copyOf, downloadOf, latexOf } from './playground/outputs.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'cli', 'bin', 'portable-doc.mjs');
// Synthetic.
const DOC = {
  title: 'Tide tables & notes',
  blocks: [
    { id: 'h', type: 'heading', level: 2, text: 'Install' },
    { id: 'p', type: 'paragraph', text: 'Half (50%) of the charts.' },
  ],
};

test('the LaTeX tab shows the whole article portable-doc render --format latex prints', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-latex-'));
  try {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, JSON.stringify(DOC));
    const cli = spawnSync(process.execPath, [bin, 'render', file, '--format', 'latex'], { encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr);
    const tex = latexOf(DOC);
    assert.equal(tex, cli.stdout);
    assert.ok(tex.startsWith('\\documentclass{article}\n'), tex);
    assert.ok(tex.includes('\\title{Tide tables \\& notes}'));
    assert.ok(tex.includes('Half (50\\%) of the charts.'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Download on the LaTeX tab saves a .tex named after the doc, and Copy copies it', () => {
  const view = { latex: latexOf(DOC) };
  assert.deepEqual(downloadOf('latex', view, '{}', undefined, DOC), { name: 'tide-tables-notes.tex', type: 'text/x-tex;charset=utf-8', text: view.latex });
  assert.equal(downloadOf('latex', view, '{}').name, 'doc.tex');
  assert.deepEqual(copyOf('latex', view, '{}'), { label: 'LaTeX', text: view.latex });
  assert.equal(downloadOf('latex', { latex: '' }, '{}'), null);
  assert.equal(copyOf('latex', { latex: '' }, '{}'), null);
});
