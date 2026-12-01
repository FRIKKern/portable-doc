// The reason codes page's Find a code box: it narrows the codes to those whose name or 'Refused when'
// sentence holds the letters typed, name matches first, says how many match and says so when none do.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CODES } from '@portable-doc/validate';
import { codesBody } from './generate-docs-site.mjs';
import { filterCodes } from './lib/docs-codes-find.mjs';

const codesMd = fs.readFileSync(new URL('../packages/validate/CODES.md', import.meta.url), 'utf8');

test('filterCodes ranks a name match before a rule-text match and keeps every code for an empty query', () => {
  const entries = [
    { name: 'alpha', words: 'a block has an ID twice' },
    { name: 'bad_id', words: 'nothing here' },
    { name: 'gamma', words: 'something else' },
  ];
  assert.deepEqual(filterCodes(entries, 'Id'), [{ index: 1, by: 'name' }, { index: 0, by: 'rule' }]);
  assert.deepEqual(filterCodes(entries, '').map((match) => match.index), [0, 1, 2]);
  assert.deepEqual(filterCodes(entries, '  '), filterCodes(entries, ''));
  assert.deepEqual(filterCodes(entries, 'zzz'), []);
});

test("typing 'duplicate' keeps the codes holding it and counts them, no match says so, clearing shows all", () => {
  const dom = new JSDOM(`<!doctype html><main>${codesBody(codesMd, CODES)}</main>`, { runScripts: 'dangerously' });
  try {
    const { document, Event } = dom.window;
    const box = document.getElementById('find-code');
    const count = document.getElementById('find-code-count');
    const none = document.getElementById('find-code-none');
    const sections = [...document.querySelectorAll('section.code')];
    const shown = () => [...document.querySelectorAll('section.code')].filter((section) => !section.hidden).map((section) => section.querySelector('h2').textContent);
    const type = (text) => { box.value = text; box.dispatchEvent(new Event('input')); };

    assert.equal(box.closest('.find').hidden, false, 'the script shows the box');
    assert.equal(sections.length, CODES.length);
    assert.deepEqual(shown(), [...CODES]);
    assert.equal(count.textContent, `${CODES.length} codes`);

    const holds = (section) => section.querySelector('h2').textContent.includes('duplicate') || section.dataset.words.toLowerCase().includes('duplicate');
    const expected = sections.filter(holds).map((section) => section.querySelector('h2').textContent);
    assert.ok(expected.includes('duplicate_block_id'), `duplicate matches: ${expected.join(', ')}`);
    type('Duplicate');
    assert.deepEqual([...shown()].sort(), [...expected].sort());
    assert.equal(shown()[0], 'duplicate_block_id', 'a name match comes first');
    assert.equal(count.textContent, `${expected.length} of ${CODES.length} match`);
    assert.equal(none.hidden, true);

    type('no-such-letters');
    assert.deepEqual(shown(), []);
    assert.equal(count.textContent, `0 of ${CODES.length} match`);
    assert.equal(none.hidden, false, 'a line says nothing matches');

    type('');
    assert.deepEqual(shown(), [...CODES], 'cleared, every code shows in page order');
    assert.equal(none.hidden, true);
  } finally {
    dom.window.close();
  }
});

test('with scripts off the box stays hidden and every code shows', () => {
  const dom = new JSDOM(`<!doctype html><main>${codesBody(codesMd, CODES)}</main>`);
  try {
    const { document } = dom.window;
    assert.equal(document.querySelector('.find').hidden, true);
    assert.equal([...document.querySelectorAll('section.code')].filter((section) => !section.hidden).length, CODES.length);
  } finally {
    dom.window.close();
  }
});
