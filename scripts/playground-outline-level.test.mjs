// The playground Outline's Promote and Demote (regradeHeading in outline.js): a top-level heading and every
// heading in its section move one level as one edit of the editor's text, ids kept, offered only when every
// level stays 1 to 6 and no heading jump opens; the same regradeSection the language server's Promote section uses.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { lint } from '../packages/cli/lint-core.js';
import { canRegrade, regradeHeading } from './playground/outline.js';
import { SHORTCUTS, actionOf } from './playground/shortcuts.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const heading = (level, words, id) => ({ type: 'heading', level, text: words, id });
const para = (words) => ({ type: 'paragraph', content: [{ type: 'text', value: words }] });
const guide = {
  title: 'Guide',
  blocks: [
    heading(1, 'Guide', 'guide'),
    heading(2, 'Install', 'install'),
    heading(3, 'Check', 'check'),
    para('Run the checker.'),
    heading(2, 'Use', 'use'),
    heading(3, 'Basics', 'basics'),
    para('Open a doc.'),
    heading(3, 'Tips', 'tips'),
    heading(2, 'More', 'more'),
  ],
};
const TEXT = `${JSON.stringify(guide, null, 2)}\n`;
const levels = (doc) => doc.blocks.flatMap((b) => (b.type === 'heading' || /^h[1-6]$/.test(b.type) ? [[b.id, b.type === 'heading' ? b.level : b.type]] : []));
const jumps = (doc) => lint(doc.blocks).filter((p) => p.rule === 'heading-jump');

test('demoting an h2 with h3 children gives an h3 with h4s, no heading jump, ids and other blocks unchanged', () => {
  const out = regradeHeading(TEXT, '/blocks/4', 1);
  assert.equal(out.error, undefined);
  const doc = JSON.parse(out.text);
  assert.deepEqual(levels(doc), [['guide', 1], ['install', 2], ['check', 3], ['use', 3], ['basics', 4], ['tips', 4], ['more', 2]]);
  assert.deepEqual(jumps(doc), []);
  assert.equal(out.count, 3);
  assert.deepEqual(doc.blocks.filter((b) => b.type !== 'heading'), [para('Run the checker.'), para('Open a doc.')]);
  // Only the level values changed: the text around them is byte for byte the same.
  assert.equal(out.text.replace(/"level": \d/g, ''), TEXT.replace(/"level": \d/g, ''));
});

test('promoting an h1, demoting into a jump or past h6, a nested path or broken JSON is not offered', () => {
  assert.equal(canRegrade(guide, '/blocks/0', -1), false, 'an h1 has no level above it');
  assert.match(regradeHeading(TEXT, '/blocks/0', -1).error, /leave 1 to 6/);
  assert.equal(canRegrade(guide, '/blocks/1', 1), false, 'Install as an h3 would jump from the h1');
  assert.equal(canRegrade(guide, '/blocks/4', 1), true);
  assert.equal(canRegrade(guide, '/blocks/2', -1), true);
  assert.equal(canRegrade(guide, '/blocks/3', 1), false, 'a paragraph is no heading');
  const deep = { blocks: [heading(1, 'A', 'a'), heading(2, 'B', 'b'), heading(3, 'C', 'c'), heading(4, 'D', 'd'), heading(5, 'E', 'e'), heading(6, 'F', 'f')] };
  assert.equal(canRegrade(deep, '/blocks/4', 1), false, 'its h6 would be an h7');
  assert.equal(canRegrade({ blocks: [{ type: 'callout', slots: { body: [heading(2, 'In', 'in')] } }] }, '/blocks/0/slots/body/0', -1), false);
  assert.match(regradeHeading('{"blocks": [', '/blocks/0', 1).error, /does not parse/);
  assert.equal(canRegrade(undefined, '/blocks/0', 1), false);
});

test('undo restores the levels: the change is one replacement, and putting the old text back gives the doc as it was', () => {
  const out = regradeHeading(TEXT, '/blocks/2', -1);
  assert.deepEqual(levels(JSON.parse(out.text)), [['guide', 1], ['install', 2], ['check', 2], ['use', 2], ['basics', 3], ['tips', 3], ['more', 2]]);
  assert.equal(out.text, TEXT.slice(0, out.start) + out.replacement + TEXT.slice(out.end));
  const undone = out.text.slice(0, out.start) + TEXT.slice(out.start, out.end) + out.text.slice(out.start + out.replacement.length);
  assert.equal(undone, TEXT);
});

test('an h1–h3 heading changes its type, a heading with no level of its own gets one, and a bare blocks array works', () => {
  const blocks = [{ type: 'h1', text: 'Top', id: 'top' }, { type: 'heading', text: 'Read as 2', id: 'two' }, { type: 'h3', text: 'Low', id: 'low' }];
  const out = regradeHeading(JSON.stringify(blocks, null, 2), '/1', -1);
  assert.equal(out.error, undefined);
  assert.deepEqual(JSON.parse(out.text), [{ type: 'h1', text: 'Top', id: 'top' }, { type: 'heading', text: 'Read as 2', id: 'two', level: 1 }, { type: 'h2', text: 'Low', id: 'low' }]);
});

test('Shift+Alt+Left promotes and Shift+Alt+Right demotes in the Outline', () => {
  const key = (k) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: true, altKey: true });
  assert.equal(actionOf('outline', key('ArrowLeft')), 'promote');
  assert.equal(actionOf('outline', key('ArrowRight'), true), 'demote');
  assert.ok(SHORTCUTS.some((row) => row.action === 'promote'));
});

test('the outline bundles for the browser with regrade-section.js, no node: import and no command module', () => {
  const { metafile, outputFiles } = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/outline.js'], bundle: true, format: 'esm', platform: 'browser', metafile: true, write: false, logLevel: 'silent' });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('packages/cli/regrade-section.js'), 'the language server’s code is bundled, not copied');
  assert.deepEqual(inputs.filter((f) => f.startsWith('node:') || f.includes('packages/cli/commands/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
});
