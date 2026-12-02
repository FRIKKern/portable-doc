// The playground's Download button: what it saves for each output tab.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toLatex } from '@portable-doc/text';
import { copyOf, downloadOf, latexOf } from './playground/outputs.js';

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

test('a titled doc downloads under its slug', () => {
  const doc = { title: 'Release <Notes> & "More"', blocks: [{ type: 'heading', level: 1, text: 'Other' }] };
  assert.equal(downloadOf('render', view, '{}', undefined, doc).name, 'release-notes-more.json');
  assert.equal(downloadOf('markdown', view, '{}', undefined, doc).name, 'release-notes-more.md');
  assert.equal(downloadOf('text', view, '{}', undefined, doc).name, 'release-notes-more.txt');
  const page = downloadOf('html', view, '{}', 'paper-surface.css', doc);
  assert.equal(page.name, 'release-notes-more.html');
  assert.ok(page.text.includes('<title>Release &lt;Notes&gt; &amp; &quot;More&quot;</title>'), page.text);
  // No title: the first heading's plain text names it; a long one stops at 60 characters.
  const long = 'Ünïcode heading '.repeat(8);
  const headed = { blocks: [{ type: 'paragraph', text: 'Intro' }, { type: 'heading', level: 2, text: long }] };
  const named = downloadOf('html', view, '{}', 'paper-surface.css', headed);
  assert.match(named.name, /^unicode-heading-[a-z0-9-]*\.html$/);
  assert.ok(named.name.length <= 60 + '.html'.length, named.name);
  assert.ok(!named.name.includes('-.'), named.name);
  assert.ok(named.text.includes(`<title>${long.trim()}</title>`), named.text);
});

test('a doc with no title or heading keeps doc.*', () => {
  for (const doc of [undefined, { blocks: [] }, { title: '  !?  ', blocks: [{ type: 'paragraph', text: 'Hi' }] }, [{ type: 'heading', level: 1, text: '***' }]]) {
    assert.equal(downloadOf('render', view, '{}', undefined, doc).name, 'doc.json');
    assert.equal(downloadOf('markdown', view, '{}', undefined, doc).name, 'doc.md');
    assert.equal(downloadOf('text', view, '{}', undefined, doc).name, 'doc.txt');
    const page = downloadOf('html', view, '{}', undefined, doc);
    assert.equal(page.name, 'doc.html');
    assert.ok(page.text.includes('<title>doc</title>'));
  }
});

test('the LaTeX tab shows the whole article, copies it as LaTeX and downloads it as a .tex file', () => {
  const doc = { title: 'Costs & rates', blocks: [{ type: 'paragraph', text: '50% of #3' }] };
  const latex = latexOf(doc);
  assert.equal(latex, toLatex(doc));
  assert.ok(latex.startsWith('\\documentclass{article}\n') && latex.includes('50\\% of \\#3'), latex);
  assert.deepEqual(downloadOf('latex', { latex }, '{}', undefined, doc), { name: 'costs-rates.tex', type: 'text/x-tex;charset=utf-8', text: latex });
  assert.deepEqual(copyOf('latex', { latex }, '{}'), { label: 'LaTeX', text: latex });
  assert.equal(downloadOf('latex', { latex: '' }, '{}'), null);
});
