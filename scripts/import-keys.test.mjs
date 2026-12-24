// SPDX-License-Identifier: Apache-2.0
// An import that hides secrets hides what has the shape of a key or token in its finished doc, and changes nothing else
// (hides-keys.js, masked-doc.js). The imports are found from the registry (those not in
// fixtures/import-secrets/as-written.json), so a new text import is in this test the day it lands. Its files are that
// guard's fixtures: here a made-up key stands in the place of each word in
// turn, and an ordinary word stands there first, to see whether the doc shows that place at all.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { INPUT_FORMATS } from '../packages/cli/import-formats.js';
import { hideKeys } from '../packages/text/masked-doc.js';
import { KEY_SHAPES, KNOWN_SHAPES, importedKeySpans, knownKeySpans } from '../packages/text/plain-keys.js';
import { underBudget } from './lib/cpu-budget.mjs';

const dir = new URL('./fixtures/import-secrets/', import.meta.url);
const AS_WRITTEN = JSON.parse(fs.readFileSync(new URL('as-written.json', dir), 'utf8'));
const HIDING = INPUT_FORMATS.filter((row) => row.read && !Object.hasOwn(AS_WRITTEN, row.id));
const FIXTURES = fs.readdirSync(dir).filter((f) => !f.startsWith('.') && f !== 'planted.mjs' && f !== 'as-written.json');
const fixturesOf = ({ id }) => FIXTURES.filter((f) => f.startsWith(`${id}.`) || f.startsWith(`${id}-`));

// One made-up key of each shape, built from parts so that no scanner takes this file for a leak.
const run = (n) => 'MadeUp7Key'.repeat(20).slice(0, n);
const KEYS = [
  ['AKIA', 'MADEUP7KEYMADEUP'], ['gh', 'p_', run(36)], ['github', '_pat_', run(30)], ['xox', 'b-', run(24)], ['xox', 'e-', run(24)], ['sk', '_live_', run(24)], ['sk', '-', run(32)],
  ['AI', 'za', run(35)], ['gl', 'pat-', run(20)], ['gl', 'rt-', run(20)], ['https://hooks.', 'slack.com/services/T0MADEUP7/B0MADEUP7/', run(24)], ['https://discord', '.com/api/webhooks/123456789012345678/', run(68)],
  ['xa', 'pp-1-A0MADEUP777-1234567890123-', 'ab12'.repeat(16)], ['S', 'G.', run(22), '.', run(43)], ['1234567890', ':AA', run(33)], ['h', 'f_', run(34)], ['shp', 'at_', 'ab12'.repeat(8)], ['wh', 'sec_', run(32)],
  ['GOC', 'SPX-', run(28)], ['py', 'pi-AgE', run(60)], ['do', 'p_v1_', 'ab12'.repeat(16)], ['np', 'm_', run(36)], ['ey', 'J', run(12), '.ey', 'J', run(12), '.', run(20)], ['ey', 'J', run(12), '..', run(16), '.', run(30), '.', run(22)],
].map((parts) => parts.join(''));
const PRIVATE_KEY = ['-----BEGIN ', 'PRIVATE KEY-----'].join('');
const KNOWN = KEYS.filter((key) => KEY_SHAPES.slice(-KNOWN_SHAPES).some((shape) => new RegExp(`^(?:${shape})$`).test(key)));
const WORD = 'ordinaryword';

const strings = (node, found = []) => {
  if (typeof node === 'string') found.push(node);
  else if (node && typeof node === 'object') for (const key in node) strings(node[key], found);
  return found;
};

test('there is a made-up key for each shape, and an import for each promise to hide', () => {
  for (const shape of KEY_SHAPES) assert.ok([...KEYS, PRIVATE_KEY].some((key) => new RegExp(`^(?:${shape})$`).test(key)), `Fix: add a made-up key of the shape ${shape}`);
  assert.ok(HIDING.length >= 34, `${HIDING.length} imports`);
  for (const row of HIDING) assert.ok(fixturesOf(row).length, `${row.id} has no fixture`);
  // What shows the file itself beside the doc (the playground's source view) asks the import whether it hides.
  for (const row of INPUT_FORMATS.filter((r) => r.read)) assert.equal(!!row.read.hides, HIDING.includes(row), `Fix: give ${row.id}'s read through hidesKeys or hides (packages/text/hides-keys.js), or list it in as-written.json`);
});

for (const row of HIDING) {
  test(`${row.id}: a key is hidden in the place of any word the doc shows`, () => {
    // An import that has rules of its own goes by knownKeySpans.
    const [keys, spans] = row.read.ownRules ? [KNOWN, knownKeySpans] : [KEYS, importedKeySpans];
    let shows = 0;
    let turn = 0;
    for (const file of fixturesOf(row)) {
      const text = fs.readFileSync(new URL(file, dir), 'utf8').replace(/@@([a-z-]+)@@/g, 'Planted1');
      for (const { 0: word, index } of text.matchAll(/[A-Za-z][\w-]*/g)) {
        const read = (put) => row.read(text.slice(0, index) + put + text.slice(index + word.length), { name: file });
        const before = strings(read(WORD)).filter((s) => s.includes(WORD)).length;
        const key = keys[turn++ % keys.length];
        const out = read(key);
        for (const s of strings(out)) assert.deepEqual(spans(s), [], `Fix: give ${row.id}'s read through hidesKeys (packages/text/hides-keys.js)\n${file}, in the place of ${word}`);
        if (out.doc) assert.ok(validate(out.doc).ok, `${file}, in the place of ${word}`);
        if (before && strings(out).some((s) => s.includes('(hidden)'))) shows++;
      }
    }
    assert.ok(shows >= 3, `only ${shows} places show a word`);
  });
}

test('nothing but a key changes, and what is no string stays', () => {
  const doc = () => ({ doc: { title: 'commit 3f2b953d96c08da42919132beaf378a423ba7572', blocks: [{ type: 'table', n: 3, ok: true, none: null, rows: [['sk-learn-extra-classifiers', `a ${WORD}, b`], ['sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08', '(hidden)']] }] }, notices: [{ code: 'x', line: 2, fix: 'AKIA' }] });
  assert.deepEqual(hideKeys(doc()), doc());
  for (const key of KEYS) {
    const with_ = JSON.parse(JSON.stringify(doc()).replace(WORD, key));
    assert.deepEqual(hideKeys(with_), JSON.parse(JSON.stringify(doc()).replace(WORD, '(hidden)')), key);
  }
  assert.deepEqual(hideKeys({ doc: null, notices: [], failure: { kind: 'usage', message: `no ${KEYS[0]}` } }), { doc: null, notices: [], failure: { kind: 'usage', message: 'no (hidden)' } });
  assert.equal(hideKeys(`a ${PRIVATE_KEY} b c`), 'a (hidden)');
  // It is one key to its last line.
  const [rest, end] = [PRIVATE_KEY.slice(10), PRIVATE_KEY.replace('BEGIN', 'END')];
  assert.equal(hideKeys(`a (hidden)${rest} b ${end} c`), 'a (hidden) c');
  assert.equal(hideKeys(`https://h.example.test/x?k=(hidden)${`${rest} b ${end}`.replaceAll(' ', '%20')}&c=d`), 'https://h.example.test/x?k=(hidden)&c=d');
  for (const text of ['a (hidden) b', 'a (hidden) PRIVATE', `a${rest}`]) assert.equal(hideKeys(text), text);
});

test('1 MB of keys, or of what is almost one, is read in linear time', () => {
  for (const piece of [`${KEYS[1]} `, 'sk-', 'eyJaaaaaaaaaa.', '-----BEGIN ', 'AKIA', 'a ']) underBudget(300, () => hideKeys({ doc: { blocks: [piece.repeat(1_000_000 / piece.length)] } }));
  underBudget(500, () => hideKeys({ doc: { blocks: Array.from({ length: 60_000 }, (_, i) => ({ type: 'paragraph', content: [{ type: 'text', value: `row ${i} ${KEYS[i % KEYS.length]}` }] })) } }));
});
