// SPDX-License-Identifier: Apache-2.0
// A codelist block (a value from a controlled list) is written as its stored label and code, "Norway (NO)",
// in Markdown, text, email and every other text writer; with no label, the code alone. Synthetic blocks.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as text from './index.js';

const norway = { type: 'codelist', label: 'Country', codelistId: 'countries', value: 'NO', _code_label: 'Norway' };
const doc = { blocks: [norway, { type: 'codelist', label: 'Language', codelistId: 'languages', value: 'nob' }] };

test('Markdown and text write a codelist value as its label and code, and the code alone with no label', () => {
  assert.equal(text.toMarkdown(doc), '**Country:** Norway (NO)\n\n**Language:** nob\n');
  assert.equal(text.toPlainText(doc), 'Country: Norway (NO)\n\nLanguage: nob\n');
});

test('email writes the codelist row it used to drop', () => {
  const html = text.toEmailHtml(doc);
  assert.match(html, /<p [^>]*>Country: Norway \(NO\)<\/p>/);
  assert.match(html, /<p [^>]*>Language: nob<\/p>/);
});

test('a label that is the code, a blank label or no value writes no doubled code', () => {
  const one = (b) => text.toPlainText({ blocks: [b] });
  assert.equal(one({ type: 'codelist', value: 'SE', _code_label: 'SE' }), 'SE\n');
  assert.equal(one({ type: 'codelist', value: 'SE', _code_label: '  ' }), 'SE\n');
  assert.equal(one({ type: 'codelist', label: 'Country', _code_label: 'Norway' }), 'Country: —\n');
  assert.equal(one({ type: 'codelist', value: 47, _code_label: 'Norway' }), 'Norway (47)\n');
});

// Writers that need an option of their own to run at all are left out; each other one keeps label and code.
const NEEDS_OPTIONS = ['toChatMessages', 'toExcerpt'];
test('every text writer writes "Norway (NO)" for the codelist value', () => {
  const writers = Object.keys(text).filter((k) => /^to[A-Z]/.test(k) && typeof text[k] === 'function' && !NEEDS_OPTIONS.includes(k));
  assert.ok(writers.length > 20, writers.join(', '));
  for (const name of writers) {
    const out = text[name](structuredClone(doc));
    assert.match(typeof out === 'string' ? out : JSON.stringify(out), /Norway \(NO\)/, name);
  }
});
