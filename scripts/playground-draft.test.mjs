// The playground keeps the editor's draft in localStorage: opening restores it unless a link
// names a doc, and a store that refuses or holds too much changes nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRAFT_KEY, readDraft, saveDraft } from './playground/draft.js';
import { encodeShare, MAX_DOC_BYTES } from './playground/share.js';
import { enter, opening } from './playground/ways-in.js';

const EXAMPLES = [{ id: 'starter', label: 'Starter', doc: { blocks: [{ type: 'divider' }] } }];
const DRAFT = '{\n  "blocks": [{ "type": "paragraph", "text": "half typed"';

const stubStorage = (held = {}) => ({
  held,
  getItem: (key) => (key in held ? held[key] : null),
  setItem: (key, value) => void (held[key] = String(value)),
});
const throwing = {
  getItem() {
    throw new Error('SecurityError');
  },
  setItem() {
    throw new Error('QuotaExceededError');
  },
};

test('opening restores a saved draft unless a link is given', async () => {
  const storage = stubStorage({ [DRAFT_KEY]: DRAFT });
  assert.deepEqual(await opening(EXAMPLES, '', storage), { text: DRAFT, exampleId: '', status: 'Restored your draft.', draft: true });

  const hash = await encodeShare('{"blocks":[]}');
  const linked = await opening(EXAMPLES, hash, storage);
  assert.equal(linked.text, (await enter('link', hash, '')).text);
  assert.equal(linked.status, 'Opened the doc from the link.');

  const starter = enter('example', EXAMPLES[0], '').text;
  assert.deepEqual(await opening(EXAMPLES, '', throwing), { text: starter, exampleId: 'starter' }, 'a store that throws opens the starter');
  assert.deepEqual(await opening(EXAMPLES, '', stubStorage()), { text: starter, exampleId: 'starter' }, 'no draft opens the starter');
  assert.deepEqual(await opening(EXAMPLES, '', null), { text: starter, exampleId: 'starter' }, 'no store opens the starter');
  assert.equal((await opening(EXAMPLES, '#example=starter', storage)).text, starter, 'a named example wins over the draft');
});

test('a draft over MAX_DOC_BYTES is neither kept nor restored; a refusing store keeps nothing and throws nothing', () => {
  const storage = stubStorage();
  saveDraft(storage, DRAFT);
  assert.equal(storage.held[DRAFT_KEY], DRAFT);
  assert.equal(readDraft(storage), DRAFT);
  saveDraft(storage, 'a'.repeat(MAX_DOC_BYTES + 1));
  assert.equal(storage.held[DRAFT_KEY], DRAFT, 'a text over the cap leaves the old draft');
  assert.equal(readDraft(stubStorage({ [DRAFT_KEY]: 'a'.repeat(MAX_DOC_BYTES + 1) })), null);
  assert.doesNotThrow(() => saveDraft(throwing, DRAFT));
  assert.equal(readDraft(throwing), null);
});
