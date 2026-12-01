// The playground's Check pane ends with the doc's size: words, headings, links and reading time,
// the same numbers `portable-doc stats` prints, kept from the last good JSON while the text does not parse.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { stats } from '../packages/cli/commands/stats.js';
import { playgroundExamples } from './playground/examples.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/** view.js, with React and the renderer from its TSX source, bundled for Node and loaded. */
function loadView() {
  const { outputFiles } = buildSync({
    absWorkingDir: root,
    entryPoints: ['scripts/playground/view.js'],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    loader: { '.md': 'text' },
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false,
    logLevel: 'silent',
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-playground-stats-'));
  try {
    const file = path.join(dir, 'view.cjs');
    fs.writeFileSync(file, outputFiles[0].contents);
    return createRequire(import.meta.url)(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const { statsLine, viewOf } = loadView();
const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const EMPTY = { html: '', markdown: '', text: '', blocks: 0, checks: [], more: 0, outline: [] };

test('viewOf carries the stats line', () => {
  const starter = playgroundExamples().find((e) => e.id === 'starter').doc;
  const view = viewOf(JSON.stringify(starter, null, 2), EMPTY);
  const cli = stats(starter);
  assert.ok(cli.words > 0 && cli.headings > 0 && cli.links > 0, 'the starter doc has words, headings and links to count');
  assert.deepEqual(view.stats, { words: cli.words, headings: cli.headings, links: cli.links, minutes: cli.minutes });
  assert.equal(statsLine(view.stats), `${counted(cli.words, 'word')} · ${counted(cli.headings, 'heading')} · ${counted(cli.links, 'link')} · about ${cli.minutes} min read`);
});

test('the stats line counts one in the singular, and a text that does not parse keeps the last good numbers', () => {
  const doc = { blocks: [{ type: 'h2', text: 'Tide tables' }, { type: 'paragraph', text: 'High water at noon.' }] };
  const good = viewOf(JSON.stringify(doc), EMPTY);
  const { words, headings, links, minutes } = stats(doc);
  assert.deepEqual(good.stats, { words, headings, links, minutes });
  assert.equal(statsLine({ words: 1, headings: 1, links: 1, minutes: 1 }), '1 word · 1 heading · 1 link · about 1 min read');
  const broken = viewOf('{ "blocks": [', good);
  assert.ok(broken.parseError && broken.stale);
  assert.deepEqual(broken.stats, good.stats);
  assert.equal(viewOf('[]', good).stats.words, 0, 'a doc that parses is counted afresh');
});
