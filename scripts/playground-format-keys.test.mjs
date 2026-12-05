// The playground's formatting keys: Ctrl or Cmd+B, I, E and Shift+X on words selected in the preview toggle strong,
// em, code and strike as one JSON edit, splitting runs at the selection and joining like runs after; the shortcuts panel lists them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARK_KEYS, markEdit, mergeRuns } from './playground/format-keys.js';
import { rankTargets } from './playground/link-picker.js';
import { pageActionOf, shortcutGroups } from './playground/shortcuts.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const DOC = {
  blocks: [
    { type: 'heading', level: 1, text: 'Saving' },
    { type: 'paragraph', content: [t('Press save to keep '), t('every', [{ type: 'em' }]), t(' change.')] },
    { type: 'code', language: 'js', value: 'save();' },
  ],
};
const TEXT = JSON.stringify(DOC, null, 2);
const apply = (text, made) => text.slice(0, made.start) + made.text + text.slice(made.end);
const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: { tagName: 'DIV' }, ...mods });

test('Ctrl or Cmd+B, I, E and Shift+X are the bold, italic, code and strike keys outside a text field', () => {
  assert.equal(pageActionOf(key('b', { ctrlKey: true })), 'bold');
  assert.equal(pageActionOf(key('b', { metaKey: true }), true), 'bold', 'Cmd+B on a Mac');
  assert.equal(pageActionOf(key('i', { ctrlKey: true })), 'italic');
  assert.equal(pageActionOf(key('e', { ctrlKey: true })), 'code');
  assert.equal(pageActionOf(key('X', { ctrlKey: true, shiftKey: true })), 'strike');
  assert.equal(pageActionOf(key('b', { ctrlKey: true, target: { tagName: 'TEXTAREA' } })), null, 'the JSON editor keeps its own keys');
  for (const action of ['bold', 'italic', 'code', 'strike']) assert.ok(MARK_KEYS[action], `${action} toggles a mark`);
});

test('the shortcuts panel lists the formatting keys beside Ctrl+K', () => {
  const page = shortcutGroups(false).find((group) => group.pane === 'page');
  const keys = page.rows.map((row) => row.keys);
  for (const k of ['Ctrl+K', 'Ctrl+B', 'Ctrl+I', 'Ctrl+E', 'Ctrl+Shift+X']) assert.ok(keys.includes(k), `${k} is listed`);
  assert.ok(shortcutGroups(true).find((group) => group.pane === 'page').rows.some((row) => row.keys === 'Cmd+B'), 'Cmd+B on a Mac');
});

test('selecting "save" and Ctrl+B makes it strong; again takes it off, back to the very same doc', () => {
  const made = markEdit(TEXT, { block: 1, words: 'save', offset: 6, action: 'bold' });
  assert.equal(made.on, true);
  const bold = apply(TEXT, made);
  assert.deepEqual(JSON.parse(bold).blocks[1].content, [t('Press '), t('save', [{ type: 'strong' }]), t(' to keep '), t('every', [{ type: 'em' }]), t(' change.')]);
  assert.equal(bold.slice(0, made.start), TEXT.slice(0, made.start), 'one range changes, so one Undo step');
  const again = markEdit(bold, { block: 1, words: 'save', offset: 6, action: 'bold' });
  assert.equal(again.on, false);
  assert.deepEqual(JSON.parse(apply(bold, again)), DOC, 'the runs join back as they were');
});

test('a selection across a plain and an italic run makes both bold and keeps italic', () => {
  const made = markEdit(TEXT, { block: 1, words: 'keep every', offset: 14, action: 'bold' });
  assert.deepEqual(JSON.parse(apply(TEXT, made)).blocks[1].content, [
    t('Press save to '),
    t('keep ', [{ type: 'strong' }]),
    t('every', [{ type: 'em' }, { type: 'strong' }]),
    t(' change.'),
  ]);
});

test('Ctrl+E makes code, Shift+X strikes, Ctrl+I on words already italic takes italic off', () => {
  const code = markEdit(TEXT, { block: 1, words: 'save', offset: 6, action: 'code' });
  assert.deepEqual(JSON.parse(apply(TEXT, code)).blocks[1].content[1], t('save', [{ type: 'code' }]));
  const strike = markEdit(TEXT, { block: 1, words: 'change', offset: 25, action: 'strike' });
  assert.deepEqual(JSON.parse(apply(TEXT, strike)).blocks[1].content.slice(-3), [t(' '), t('change', [{ type: 'strike' }]), t('.')]);
  const plain = markEdit(TEXT, { block: 1, words: 'every', offset: 19, action: 'italic' });
  assert.equal(plain.on, false);
  assert.deepEqual(JSON.parse(apply(TEXT, plain)).blocks[1].content, [t('Press save to keep every change.')], 'the plain runs join into one');
});

test('a code block takes no marks, and an address that is not http or https is never offered as a link', () => {
  assert.match(markEdit(TEXT, { block: 2, words: 'save', action: 'bold' }).error, /no/);
  assert.match(markEdit(TEXT, { block: 1, words: 'nowhere', action: 'bold' }).error, /not in one paragraph/);
  assert.ok(!rankTargets([], 'javascript:alert(1)').some((pick) => pick.kind === 'address'), 'javascript: is refused');
  assert.equal(rankTargets([], 'https://example.com/a')[0].kind, 'address');
});

test('like runs join; runs with other marks or fields stay apart', () => {
  assert.deepEqual(mergeRuns([t('a'), t('b'), t('c', [{ type: 'em' }]), t('d', [{ type: 'em' }])]), [t('ab'), t('cd', [{ type: 'em' }])]);
  assert.deepEqual(mergeRuns([t('a', [{ type: 'em' }]), t('b', [{ type: 'strong' }])]).length, 2);
});
