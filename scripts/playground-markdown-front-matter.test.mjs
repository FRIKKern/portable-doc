// The playground's Markdown tab and .md download open with the doc's title and meta as front matter.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { docFromMarkdown, downloadOf, outputsOf } from './playground/outputs.js';

const blocks = [{ type: 'heading', level: 2, text: 'High water' }, { type: 'paragraph', text: 'Twice a day.' }];
const doc = { title: 'Tides', meta: { lang: 'en' }, blocks };

test('the Markdown tab opens with the title and meta, and reads back as them', () => {
  const { markdown } = outputsOf(doc);
  assert.ok(markdown.startsWith('---\n'), markdown);
  assert.match(markdown, /^title: Tides$/m);
  assert.match(markdown, /^lang: en$/m);
  assert.ok(markdown.endsWith(outputsOf(blocks).markdown), markdown);
  const back = JSON.parse(docFromMarkdown(markdown).text);
  assert.equal(back.title, 'Tides');
  assert.deepEqual(back.meta, { lang: 'en' });
});

test('a doc with neither title nor meta shows the same Markdown as before', () => {
  assert.doesNotMatch(outputsOf(blocks).markdown, /^---/);
  assert.equal(outputsOf({ blocks }).markdown, outputsOf(blocks).markdown);
  assert.ok(outputsOf(blocks).markdown.startsWith('## High water'));
});

test('Download saves the front matter in the .md file', () => {
  const file = downloadOf('markdown', outputsOf(doc), JSON.stringify(doc), undefined, doc);
  assert.equal(file.name, 'tides.md');
  assert.ok(file.text.startsWith('---\ntitle: Tides\n'), file.text);
});

test('Round-trip Markdown is unchanged', () => {
  assert.ok(outputsOf(doc).roundTrip.markdown.startsWith('---\ntitle: Tides\n'));
});
