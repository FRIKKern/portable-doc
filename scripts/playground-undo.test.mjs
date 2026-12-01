// Picking an example, opening a file, pasting Markdown or following a link replaces the editor's
// doc; the playground then offers Undo with the text it replaced, and keeps that text by the
// draft's cap rules.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPLACED_KEY, replaced, saveReplaced } from './playground/draft.js';
import { MAX_DOC_BYTES } from './playground/share.js';

const MINE = '{\n  "blocks": [{ "type": "paragraph", "text": "my own words" }]\n}';
const EXAMPLE = '{\n  "blocks": [{ "type": "divider" }]\n}';

const stubStorage = (held = {}) => ({
  held,
  getItem: (key) => (key in held ? held[key] : null),
  setItem: (key, value) => void (held[key] = String(value)),
});

test('replacing a doc keeps the old text for Undo', () => {
  assert.deepEqual(replaced(MINE, EXAMPLE), { undo: MINE });
  assert.deepEqual(replaced('{"blocks":[', EXAMPLE), { undo: '{"blocks":[' }, 'broken JSON is still the reader\'s work');

  const storage = stubStorage();
  saveReplaced(storage, MINE);
  assert.equal(storage.held[REPLACED_KEY], MINE);
  saveReplaced(storage, 'a'.repeat(MAX_DOC_BYTES + 1));
  assert.equal(storage.held[REPLACED_KEY], MINE, 'a text over the cap is not kept');
  const throwing = {
    setItem() {
      throw new Error('QuotaExceededError');
    },
  };
  assert.doesNotThrow(() => saveReplaced(throwing, MINE));
  assert.doesNotThrow(() => saveReplaced(null, MINE));
});

test('an unchanged or empty doc offers no Undo', () => {
  assert.equal(replaced(EXAMPLE, EXAMPLE), null, 'the same text again');
  assert.equal(replaced('', EXAMPLE), null, 'an empty editor');
  assert.equal(replaced('  \n', EXAMPLE), null, 'an editor holding only blank space');
  assert.equal(replaced(undefined, EXAMPLE), null);
});
