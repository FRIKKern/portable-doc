// The restored-draft status says when the draft last changed, so a person can tell this
// morning's work from an old doc before typing over it. Times are built in local time, as the
// page shows them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRAFT_AT_KEY, DRAFT_KEY, draftAge, readDraftAt, saveDraft } from './playground/draft.js';
import { enter, opening } from './playground/ways-in.js';

const EXAMPLES = [{ id: 'starter', label: 'Starter', doc: { blocks: [{ type: 'divider' }] } }];
const DRAFT = '{"blocks":[{"type":"paragraph","text":"half typed"}]}';

const mapStorage = () => {
  const map = new Map();
  return { map, getItem: (key) => (map.has(key) ? map.get(key) : null), setItem: (key, value) => void map.set(key, String(value)) };
};
const throwing = {
  getItem() {
    throw new Error('SecurityError');
  },
  setItem() {
    throw new Error('QuotaExceededError');
  },
};

const SAVED = new Date(2026, 10, 28, 14, 2).getTime();

test('a draft saved today opens saying the hour it last changed', async () => {
  const storage = mapStorage();
  saveDraft(storage, DRAFT, SAVED);
  assert.equal(readDraftAt(storage), SAVED);
  const opened = await opening(EXAMPLES, '', storage, new Date(2026, 10, 28, 18, 30).getTime());
  assert.deepEqual(opened, { text: DRAFT, exampleId: '', status: 'Restored your draft from today at 14:02.', draft: true });
});

test('a draft from two days back gives the date; another year gives the year too', async () => {
  const storage = mapStorage();
  saveDraft(storage, DRAFT, new Date(2026, 10, 26, 9, 5).getTime());
  assert.equal((await opening(EXAMPLES, '', storage, SAVED)).status, 'Restored your draft from 26 Nov.');
  assert.equal(draftAge(new Date(2025, 10, 28, 9, 5).getTime(), SAVED), '28 Nov 2025');
});

test('a draft saved before times were kept keeps the old wording', async () => {
  const storage = mapStorage();
  storage.setItem(DRAFT_KEY, DRAFT);
  assert.equal(readDraftAt(storage), null);
  assert.equal((await opening(EXAMPLES, '', storage, SAVED)).status, 'Restored your draft.');
  storage.setItem(DRAFT_AT_KEY, 'not a time');
  assert.equal((await opening(EXAMPLES, '', storage, SAVED)).status, 'Restored your draft.');
});

test('a store that throws opens as before', async () => {
  assert.doesNotThrow(() => saveDraft(throwing, DRAFT, SAVED));
  assert.equal(readDraftAt(throwing), null);
  assert.deepEqual(await opening(EXAMPLES, '', throwing, SAVED), { text: enter('example', EXAMPLES[0], '').text, exampleId: 'starter' });
});
