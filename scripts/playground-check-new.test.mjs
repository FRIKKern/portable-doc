// The playground's Check tab marks the problems that are new since the doc was opened: openedOf keeps the opened
// doc's problems by check's own fingerprint (packages/cli/check-fingerprint.js, bundled, not copied), newRowsOf
// takes each block back to where it was by diff's block match, and New only leaves just the new rows.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { fingerprintKeys } from '../packages/cli/check-fingerprint.js';
import { fingerprints } from '../packages/cli/check-gitlab.js';
import { checkTabOf, checkTitleOf, filterRows, newRowsOf, openedOf } from './playground/check.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const text = (value) => [{ type: 'text', value }];
const opened = {
  blocks: [
    { type: 'paragraph', content: text('The harbour, tide by tide.') },
    { type: 'heading', level: 2, content: text('Tides') },
    { type: 'heading', level: 4, content: text('Spring tides') },
    { type: 'paragraph', content: text('Ships sail at the the turn.') },
  ],
};
const added = { blocks: [{ type: 'paragraph', content: text('Boats wait wait for the tide.') }, ...opened.blocks] };
const moved = { blocks: [opened.blocks[3], ...opened.blocks.slice(0, 3)] };
const brief = (rows) => rows.map((r) => `${r.rule} ${r.path}`);
const freshOf = (base, doc) => {
  const found = checkTabOf(doc);
  return { found, fresh: newRowsOf(openedOf(JSON.stringify(base, null, 2)), doc, found.rows) };
};

test('a doc opened with two lint problems and edited to add a third marks only the third as new', () => {
  assert.deepEqual(brief(checkTabOf(opened).rows), ['heading-jump /blocks/2', 'repeated-word /blocks/3']);
  const { found, fresh } = freshOf(opened, added);
  assert.deepEqual(brief(found.rows), ['heading-jump /blocks/3', 'repeated-word /blocks/0', 'repeated-word /blocks/4']);
  assert.deepEqual(brief([...fresh]), ['repeated-word /blocks/0'], 'the old problems moved down a block and stay old');
  assert.equal(checkTitleOf('Check', found, fresh), 'Check (3, 1 new since opened)');
});

test('New only shows the one new problem, with the chips still applying', () => {
  const { found, fresh } = freshOf(opened, added);
  assert.deepEqual(brief(filterRows(found.rows, { fresh })), ['repeated-word /blocks/0']);
  assert.deepEqual(filterRows(found.rows, { checks: ['lint'], rules: ['heading-jump'], fresh }), []);
  assert.equal(filterRows(found.rows, { fresh: null }).length, 3, 'New only off lists them all');
});

test('moving a block with an old problem does not mark it new', () => {
  const { found, fresh } = freshOf(opened, moved);
  assert.deepEqual(brief(found.rows), ['heading-jump /blocks/3', 'repeated-word /blocks/0']);
  assert.equal(fresh.size, 0);
  assert.equal(checkTitleOf('Check', found, fresh), 'Check (2)');
});

test('loading another doc resets the count; a doc opened from nothing marks none', () => {
  assert.equal(freshOf(opened, added).fresh.size, 1);
  const reopened = freshOf(added, added);
  assert.equal(reopened.fresh.size, 0);
  assert.equal(checkTitleOf('Check', reopened.found, reopened.fresh), 'Check (3)');
  assert.equal(newRowsOf(openedOf(null), added, checkTabOf(added).rows).size, 0);
  assert.equal(newRowsOf(openedOf('not json'), added, checkTabOf(added).rows).size, 0);
});

test('a bare blocks array opened and edited marks the same way', () => {
  const { fresh } = freshOf(opened.blocks, added.blocks);
  assert.deepEqual(brief([...fresh]), ['repeated-word /0']);
});

test('the playground keys are what check hashes into its fingerprints', () => {
  const problems = checkTabOf(added).rows.map((r) => ({ ...r, file: 'docs/a.json' }));
  const hashed = fingerprintKeys(problems).map((key) => createHash('sha256').update(key).digest('hex'));
  assert.deepEqual(hashed, fingerprints(problems, new Map()));
});

test('the Check tab bundles check\'s fingerprint and diff\'s block match for the browser, with no node: import', () => {
  const { metafile, outputFiles } = buildSync({
    absWorkingDir: root,
    stdin: { contents: "export { newRowsOf, openedOf } from './scripts/playground/check.js';\nexport { Check } from './scripts/playground/check-pane.jsx';\n", resolveDir: root, loader: 'js' },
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
  for (const file of ['packages/cli/check-fingerprint.js', 'packages/cli/diff-match.js', 'scripts/playground/check.js']) assert.ok(inputs.includes(file), `${file} is bundled, not copied`);
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:') || file.includes('packages/cli/check-gitlab.js')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
});
