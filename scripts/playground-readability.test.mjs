// The playground's Readability tab: readabilityOf gives the same doc and section scores as
// `portable-doc stats --readability --sections --json` (Flesch for English, LIX for other langs),
// and each row's jump is the JSON pointer of the block holding its longest sentence, which
// rangeOfPointer selects. The tab bundles for the browser with no node: import.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { run } from '../packages/cli/commands/stats.js';
import { rangeOfPointer } from './playground/parse.js';
import { readabilityOf, SCALES, scoreLine } from './playground/readability.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const para = (text) => ({ type: 'paragraph', text });
const heading = (text) => ({ type: 'heading', level: 2, text });

// Three sections; the second's longest sentence sits in a paragraph inside an expandable.
const THREE = {
  blocks: [
    heading('Tides'),
    para('The sea comes in twice a day. It goes out again.'),
    heading('Boats'),
    para('Small boats wait.'),
    { type: 'expandable', summary: 'Mooring', open: false, blocks: [para('Every boat in the harbour must be tied to the quay before the evening tide comes in over the wall.')] },
    heading('Code'),
    { type: 'code', language: 'sh', value: 'echo one. echo two.' },
  ],
};

/** `stats --readability --sections --json` of `doc`, written to a file as the CLI reads one. */
async function cliOf(doc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-readability-'));
  try {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    let out = '';
    let err = '';
    const io = { stdout: (t) => void (out += t), stderr: (t) => void (err += t), readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await run(['--readability', '--sections', '--json', file], io), 0, err);
    return JSON.parse(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** The value `pointer` names in `doc`. */
const at = (doc, pointer) => pointer.split('/').slice(1).reduce((v, key) => v[key], doc);

test('the rows of a three-section doc are the sections stats --readability --sections --json gives', async () => {
  const found = readabilityOf(THREE);
  const cli = await cliOf(THREE);
  assert.equal(found.sections.length, 3);
  assert.deepEqual(found.doc, cli.readability, 'the doc score is the CLI one');
  assert.deepEqual(found.sections.map(({ jump, ...row }) => row), cli.sections, 'each row is the CLI section');
  assert.equal(found.doc.measure, 'Flesch', 'no meta.lang reads as English');
  assert.equal(SCALES[found.doc.measure], 'Flesch reading ease, for English (meta.lang absent or en): higher reads easier');
});

test('a click on a row selects the block holding its longest sentence; a section with no sentence, its first block', () => {
  const found = readabilityOf(THREE);
  assert.deepEqual(found.sections.map((s) => s.jump), ['/blocks/1', '/blocks/4/blocks/0', '/blocks/5']);
  assert.equal(found.sections[1].jump, found.sections[1].readability.longestPath, 'the jump is the path the CLI gives');
  assert.equal(found.sections[1].jump, found.doc.longestPath, "the doc's longest sentence is in that block");
  const text = JSON.stringify(THREE, null, 2);
  for (const { jump } of found.sections) {
    const range = rangeOfPointer(text, jump);
    assert.ok(range, jump);
    assert.deepEqual(JSON.parse(text.slice(range.start, range.end)), at(THREE, jump), `${jump} selects its block`);
  }
  assert.equal(scoreLine(found.sections[2].readability), 'no sentences, no Flesch score');
});

test('a Norwegian doc is scored in LIX, as the CLI scores it', async () => {
  const doc = { meta: { lang: 'nb' }, blocks: [heading('Havna'), para('Havnefogden åpner havna. Vi seiler i morgen tidlig.')] };
  const found = readabilityOf(doc);
  const cli = await cliOf(doc);
  assert.deepEqual(found.doc, cli.readability);
  assert.deepEqual(found.sections.map(({ jump, ...row }) => row), cli.sections);
  assert.equal(found.doc.measure, 'LIX');
  assert.ok(found.sections.every((s) => s.readability.measure === 'LIX'));
  assert.match(scoreLine(found.doc), /^2 sentences, 4 words a sentence, longest 5, LIX \d+(\.\d)?$/);
  assert.match(SCALES.LIX, /lower reads easier/);
});

test('a bare blocks array jumps to /N paths; a doc over the cap is not scored', () => {
  const found = readabilityOf([heading('One'), para('A short line here.'), heading('Two'), para('Another one.')]);
  assert.deepEqual(found.sections.map((s) => s.jump), ['/1', '/3']);
  assert.deepEqual(readabilityOf(THREE, 100), { tooBig: true });
  assert.deepEqual(readabilityOf(undefined).sections, []);
});

test('the Readability tab bundles for the browser with no node: import', () => {
  const { metafile, outputFiles } = buildSync({
    absWorkingDir: root,
    entryPoints: ['scripts/playground/readability-pane.jsx'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    external: ['react', 'react/jsx-runtime'],
    metafile: true,
    write: false,
    logLevel: 'silent',
  });
  const inputs = Object.keys(metafile.inputs);
  for (const file of ['packages/cli/readability.js', 'packages/cli/section-stats.js']) assert.ok(inputs.includes(file), `${file} is bundled, not copied`);
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:') || file.includes('packages/cli/commands/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
});
