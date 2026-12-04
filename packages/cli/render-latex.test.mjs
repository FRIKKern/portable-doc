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

test('render --format latex prints a LaTeX article: escaped text, a native equation and table', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-latex-'));
  const file = path.join(dir, 'paper.json');
  const blocks = [
    { type: 'heading', level: 2, text: 'Costs & rates' },
    { type: 'paragraph', text: '50% of #3' },
    { type: 'equation', display: true, tex: 'a^2 + b^2 = c^2' },
    { type: 'table', head: ['Item', 'Cost'], rows: [['pen', '2']] },
  ];
  fs.writeFileSync(file, JSON.stringify({ title: 'Paper', blocks }));
  const r = run(['render', file, '--format', 'latex']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.startsWith('\\documentclass{article}\n'), r.stdout);
  for (const part of ['\\title{Paper}', '\\subsection{Costs \\& rates}', '50\\% of \\#3', '\\begin{equation*}\na^2 + b^2 = c^2\n\\end{equation*}', 'Item & Cost \\\\', '\\toprule', '\\end{document}\n']) {
    assert.ok(r.stdout.includes(part), part);
  }
  const bad = run(['render', file, '--format', 'tex']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--format must be html, markdown, text, email, latex, confluence, man, wikitext, rst, org, asciidoc, docbook, opml, jira, typst, dita, textile, bbcode, ssml, mjml, revealjs, gemtext, docx, odt, ipynb, slack-blocks, slack, discord, chunks, slides or pptx/);
});
