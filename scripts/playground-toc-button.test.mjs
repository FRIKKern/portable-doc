// The playground toolbar's Contents button: a new toc block equals what `portable-doc toc --write` writes,
// a renamed heading turns the button to Refresh and the status bar to out of date, a refresh equals toc
// --write again with the block's id kept, and each change is one edit that Undo takes back whole.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from '../packages/cli/index.js';
import { contentsButton, contentsState, insertContents, refreshContents } from './playground/toc-button.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-toc-button-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// What `portable-doc toc <doc> [--depth N]` prints for the doc `text`, parsed.
async function tocWrite(text, args = []) {
  const file = path.join(tmp, 'doc.json');
  fs.writeFileSync(file, text);
  const out = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  assert.deepEqual([await main(['toc', file, ...args], io), out.stderr], [0, '']);
  return JSON.parse(out.stdout);
}

// The text after `edit`, and the text Undo of that one edit gives back.
const applied = (text, edit) => text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
const undone = (text, edit) => edit.text.slice(0, edit.start) + text.slice(edit.start, edit.end) + edit.text.slice(edit.start + edit.replacement.length);

const DOC = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour guide' },
    { type: 'paragraph', text: 'Before you sail.' },
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'section', blocks: [{ type: 'h3', text: 'Spring tides' }] },
    { type: 'heading', level: 2, text: 'Fuel' },
  ],
};
const TEXT = `${JSON.stringify(DOC, null, 2)}\n`;

test('a doc without contents gets a toc block at depth 2 equal to toc --write --depth 2, in one edit', async () => {
  assert.equal(contentsState(TEXT), 'none');
  assert.deepEqual(contentsButton('none'), { label: 'Add contents', title: contentsButton('none').title, disabled: false, note: null });
  const added = insertContents(TEXT, 0);
  assert.equal(added.error, undefined);
  assert.equal(applied(TEXT, added), added.text);
  assert.deepEqual(JSON.parse(added.text), await tocWrite(TEXT, ['--depth', '2']));
  assert.equal(JSON.parse(added.text).blocks[1].depth, 2);
  assert.ok(added.text.startsWith(TEXT.slice(0, added.start)) && added.start === added.end, 'only the new block goes in');
  assert.equal(undone(TEXT, added), TEXT, 'Undo of the one edit gives the doc back');
  assert.equal(contentsState(added.text), 'fresh');
  assert.equal(contentsButton('fresh').disabled, true);
  assert.equal(insertContents(added.text, 0).error, 'the doc already has a contents block');
});

test('the caret picks the place: after the block it is in, at the depth picked; one-line JSON stays one line', () => {
  const caret = TEXT.indexOf('Before you sail.');
  const added = insertContents(TEXT, caret, 3);
  const blocks = JSON.parse(added.text).blocks;
  assert.deepEqual([blocks[2].type, blocks[2].depth, blocks[1].type, blocks[3].text], ['toc', 3, 'paragraph', 'Tides']);
  const line = JSON.stringify(DOC);
  const flat = insertContents(line, line.indexOf('Fuel'), 1);
  assert.equal(flat.text.includes('\n'), false);
  assert.deepEqual(JSON.parse(flat.text).blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'section', 'heading', 'toc']);
  assert.equal(insertContents('{"blocks": [', 0).error, 'the JSON does not parse into a doc; fix it first');
  assert.equal(contentsState('{"blocks": ['), null);
});

test('a renamed heading makes the button Refresh and the status bar out of date; Refresh equals toc --write, id kept, one edit', async () => {
  const doc = JSON.parse(insertContents(TEXT, 0).text);
  doc.blocks[1] = { type: 'toc', id: 'contents', ...doc.blocks[1] };
  assert.equal(contentsState(JSON.stringify(doc, null, 2)), 'fresh');
  doc.blocks[3].text = 'Tides and currents';
  const renamed = `${JSON.stringify(doc, null, 2)}\n`;
  assert.equal(contentsState(renamed), 'stale');
  assert.deepEqual([contentsButton('stale').label, contentsButton('stale').note], ['Refresh contents', 'Contents out of date']);
  const refreshed = refreshContents(renamed);
  assert.equal(refreshed.error, undefined);
  assert.equal(applied(renamed, refreshed), refreshed.text);
  assert.deepEqual(JSON.parse(refreshed.text), await tocWrite(renamed));
  const toc = JSON.parse(refreshed.text).blocks[1];
  assert.equal(toc.id, 'contents');
  assert.ok(toc.items.some((item) => item.text === 'Tides and currents'));
  assert.equal(contentsState(refreshed.text), 'fresh');
  assert.equal(undone(renamed, refreshed), renamed, 'Undo of the one edit gives the old block back');
  assert.equal(refreshContents(refreshed.text).error, 'the contents block already matches the headings');
});
