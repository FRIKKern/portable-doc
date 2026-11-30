// The playground's Download button: what it saves for each output tab.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downloadOf } from './playground/outputs.js';

const view = { html: '<p>Hi</p>', markdown: '# Hi\n', text: 'Hi\n' };

test('Download saves the open tab: doc.md, doc.txt, doc.json and a whole doc.html page', () => {
  assert.deepEqual(downloadOf('markdown', view, '{}'), { name: 'doc.md', type: 'text/markdown;charset=utf-8', text: '# Hi\n' });
  assert.deepEqual(downloadOf('text', view, '{}'), { name: 'doc.txt', type: 'text/plain;charset=utf-8', text: 'Hi\n' });
  const json = downloadOf('render', view, '{"blocks":[]}');
  assert.equal(json.name, 'doc.json');
  assert.equal(json.text, '{"blocks":[]}\n');
  const page = downloadOf('html', view, '{}', 'https://docs.example/playground/paper-surface.css');
  assert.equal(page.name, 'doc.html');
  assert.ok(page.text.startsWith('<!doctype html>'), page.text);
  assert.ok(page.text.includes('<link rel="stylesheet" href="https://docs.example/playground/paper-surface.css">'));
  assert.ok(page.text.includes('<p>Hi</p>'));
});

test('nothing to save gives null, not an empty file', () => {
  const empty = { html: '', markdown: '', text: '' };
  assert.equal(downloadOf('html', empty, '{}'), null);
  assert.equal(downloadOf('markdown', empty, '{}'), null);
  assert.equal(downloadOf('text', empty, '{}'), null);
  assert.equal(downloadOf('render', empty, '  '), null);
  assert.equal(downloadOf('other', view, '{}'), null);
});
