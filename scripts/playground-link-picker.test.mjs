// The playground's link picker: headings, folder docs and a typed address ranked for the selected words, and
// the one edit that links them, keeping their marks, to an address check resolves.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchorsOf } from '../packages/cli/doc-anchors.js';
import { folderLinks } from './playground/folder-links.js';
import { folderIndex } from './playground/folder-search.js';
import { linkEdit, linkTargets, rankTargets } from './playground/link-picker.js';
import { headingsOf } from './playground/outline.js';
import { actionOf, pageActionOf } from './playground/shortcuts.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const DOC = {
  blocks: [
    { type: 'heading', level: 1, text: 'Overview' },
    { type: 'paragraph', content: [t('Mind the '), t('rate limits', [{ type: 'bold' }]), t(' here.')] },
    { type: 'heading', level: 2, text: 'Rate limit errors' },
    { type: 'heading', level: 2, text: 'Rate limits' },
  ],
};
const API = { blocks: [{ type: 'heading', level: 1, text: 'API' }, { type: 'heading', level: 2, text: 'Auth' }, { type: 'paragraph', content: [t('Send a token.')] }] };
const TEXT = JSON.stringify(DOC, null, 2);
const apply = (text, made) => text.slice(0, made.start) + made.text + text.slice(made.end);
const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: { tagName: 'DIV' }, ...mods });

test('selected "rate limits": Ctrl+K lists the Rate limits heading first, fuzzy matches follow', () => {
  assert.equal(pageActionOf(key('k', { ctrlKey: true })), 'link');
  assert.equal(pageActionOf(key('k', { metaKey: true }), true), 'link', 'Cmd+K on a Mac');
  assert.deepEqual(['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].map((k) => actionOf('link', key(k))), ['up', 'down', 'pick', 'close'], 'in the picker; Escape changes nothing');
  const targets = linkTargets({ outline: headingsOf(DOC) });
  const picks = rankTargets(targets, 'rate limits');
  assert.deepEqual(picks.map((p) => p.href), ['#rate-limits', '#rate-limit-errors']);
  assert.equal(rankTargets(targets, 'rt lmts')[0].href, '#rate-limits', 'letters in order match');
  assert.equal(rankTargets(targets, '').length, 3, 'a blank box lists every heading');
});

test('Enter links the words to #rate-limits keeping bold, as one edit that check resolves', () => {
  const made = linkEdit(TEXT, { block: 1, words: 'rate limits', offset: 9, href: '#rate-limits' });
  const after = JSON.parse(apply(TEXT, made));
  assert.deepEqual(after.blocks[1].content, [t('Mind the '), t('rate limits', [{ type: 'bold' }, { type: 'link', href: '#rate-limits' }]), t(' here.')]);
  assert.deepEqual(after.blocks.filter((_, i) => i !== 1), DOC.blocks.filter((_, i) => i !== 1), 'nothing else changes');
  assert.ok(anchorsOf(after).has('rate-limits'));
  // One range: putting its old text back (the browser's one Undo step) gives the doc as it was, link gone.
  assert.equal(apply(apply(TEXT, made), { start: made.start, end: made.start + made.text.length, text: TEXT.slice(made.start, made.end) }), TEXT);
});

test('words across spans are cut where they start and end; an old link mark is replaced; one-line JSON stays one line', () => {
  const text = JSON.stringify({ blocks: [{ type: 'paragraph', content: [t('Mind the '), t('rate limits', [{ type: 'link', href: '#old' }]), t(' here.')] }] });
  const made = linkEdit(text, { block: 0, words: 'the rate', offset: 5, href: '#rate-limits' });
  const out = apply(text, made);
  assert.ok(!out.includes('\n'));
  assert.deepEqual(JSON.parse(out).blocks[0].content, [
    t('Mind '),
    t('the ', [{ type: 'link', href: '#rate-limits' }]),
    t('rate', [{ type: 'link', href: '#rate-limits' }]),
    t(' limits', [{ type: 'link', href: '#old' }]),
    t(' here.'),
  ]);
  const errorOf = (json, block, words) => linkEdit(json, { block, words, href: '#x' }).error;
  assert.deepEqual([errorOf(text, 0, 'nowhere'), errorOf(text, 4, 'Mind'), errorOf('{', 0, 'Mind')], ['the selected words are not in one paragraph or item of that block', 'that block is gone', 'the JSON does not parse']);
});

test("with a folder open, another doc and its headings are offered as ./api.json#auth, and check finds the links live", () => {
  const folder = { docs: [{ path: 'api.json', text: JSON.stringify(API) }, { path: 'index.json', text: TEXT }], open: 1 };
  const targets = linkTargets({ outline: headingsOf(DOC), index: folderIndex(folder), open: 'index.json' });
  assert.deepEqual(targets.filter((p) => p.href.startsWith('./')).map((p) => [p.kind, p.label, p.href]), [
    ['doc', 'API', './api.json'],
    ['heading', 'API', './api.json#api'],
    ['heading', 'Auth', './api.json#auth'],
  ]);
  assert.equal(rankTargets(targets, 'auth')[0].href, './api.json#auth');
  const deeper = linkTargets({ index: folderIndex({ docs: [{ path: 'api.json', text: JSON.stringify(API) }, { path: 'guide/start.json', text: TEXT }], open: 1 }), open: 'guide/start.json' });
  assert.equal(deeper.at(-1).href, '../api.json#auth');
  let text = apply(TEXT, linkEdit(TEXT, { block: 1, words: 'Mind', offset: 0, href: './api.json#auth' }));
  text = apply(text, linkEdit(text, { block: 1, words: 'rate limits', offset: 9, href: '#rate-limits' }));
  const links = folderLinks({ ...folder, docs: [folder.docs[0], { path: 'index.json', text }] });
  assert.equal(links.dead, 0);
  assert.deepEqual(links.docs[1].list.map((l) => [l.href, l.dead]), [['./api.json#auth', false], ['#rate-limits', false]]);
});

test('a typed https address is offered first as an external link; other text is not', () => {
  const targets = linkTargets({ outline: headingsOf(DOC) });
  assert.deepEqual(rankTargets(targets, ' https://example.org ')[0], { kind: 'address', label: 'https://example.org', detail: 'external link, not fetched', href: 'https://example.org' });
  for (const typed of ['example.org', 'javascript:alert(1)', 'ftp://example.org', 'https://']) assert.ok(rankTargets(targets, typed).every((p) => p.kind !== 'address'), typed);
});
