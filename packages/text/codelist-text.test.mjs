// SPDX-License-Identifier: Apache-2.0
// A codelist block (a value from a controlled list) in the text writers: its stored label with the
// code after it, "Norway (NO)", the code alone with no label, a dash with no code. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toEmailHtml, toMarkdown, toPlainText } from './index.js';

const codelist = (extra) => [{ type: 'codelist', label: 'Country', codelistId: 'countries', value: 'NO', ...extra }];

test('a codelist value with its label writes "Norway (NO)" in Markdown, plain text and email', () => {
  const doc = codelist({ _code_label: 'Norway' });
  assert.equal(toMarkdown(doc).trim(), '**Country:** Norway (NO)');
  assert.equal(toPlainText(doc).trim(), 'Country: Norway (NO)');
  assert.match(toEmailHtml(doc), /<strong>Country:<\/strong> Norway \(NO\)<\/p>/);
});

test('with no label, or one that is the code, the code is written alone; with no code, a dash', () => {
  for (const extra of [{}, { _code_label: '' }, { _code_label: 'NO' }]) {
    assert.equal(toMarkdown(codelist(extra)).trim(), '**Country:** NO', JSON.stringify(extra));
    assert.equal(toPlainText(codelist(extra)).trim(), 'Country: NO', JSON.stringify(extra));
  }
  assert.equal(toPlainText(codelist({ value: 47, _code_label: 'Norway' })).trim(), 'Country: Norway (47)');
  assert.equal(toPlainText(codelist({ value: '', _code_label: 'Norway' })).trim(), 'Country: —');
  assert.match(toEmailHtml(codelist({})), /<strong>Country:<\/strong> NO<\/p>/);
});

test('email escapes a codelist block\'s words', () => {
  const html = toEmailHtml(codelist({ label: '<b>', value: '<i>', _code_label: 'A & B' }));
  assert.match(html, /<strong>&lt;b&gt;:<\/strong> A &amp; B \(&lt;i&gt;\)/);
  assert.doesNotMatch(html, /<i>/);
});
