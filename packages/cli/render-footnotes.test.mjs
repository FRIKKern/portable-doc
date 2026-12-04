// render --footnotes end|section|inline and --footnotes-restart: where a doc's notes go. A doc with
// two sections and three notes, rendered through the bin as a user runs it, and MCP render's
// footnotes giving the same. Synthetic docs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { callTool } from '../mcp/tools.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = TEXT) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input, encoding: 'utf8' });
const ok = (args) => {
  const r = run(args);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

const words = (value) => [{ type: 'text', value }];
const DOC = {
  title: 'Harbour',
  blocks: [
    { type: 'heading', level: 1, text: 'Moorings' },
    { type: 'paragraph', content: words('Tie up at the north quay[1] and pay the office[2].') },
    { type: 'heading', level: 1, text: 'Fuel' },
    { type: 'paragraph', content: words('Diesel is sold at the dock[3].') },
    { type: 'footnote', notes: [{ text: 'Only in calm weather.' }, { text: 'Open until six.' }, { text: 'Cash only.' }] },
  ],
};
const TEXT = JSON.stringify(DOC);

/** Each of `parts` is in `out`, in that order. */
function inOrder(out, parts) {
  let from = -1;
  for (const part of parts) {
    const at = out.indexOf(part, from + 1);
    assert.ok(at > from, `"${part}" not after the part before it in:\n${out}`);
    from = at;
  }
}

test('the default is end: no flag and --footnotes end give the notes after the whole doc', () => {
  const plain = ok([]);
  assert.equal(ok(['--footnotes', 'end']), plain);
  inOrder(plain, ['# Moorings', '# Fuel', 'dock\\[3\\]', '1. Only in calm weather.', '2. Open until six.', '3. Cash only.']);
  assert.ok(!plain.includes('Notes'), plain);
});

test('--footnotes section puts each section\'s notes after it in Markdown, numbering going on', () => {
  inOrder(ok(['--footnotes', 'section']), ['# Moorings', 'quay\\[1\\]', 'Notes', '1. Only in calm weather.', '2. Open until six.', '# Fuel', 'dock\\[3\\]', 'Notes', '3. Cash only.']);
});

test('--footnotes section puts each section\'s notes after it in HTML', () => {
  const html = ok(['--footnotes', 'section', '--format', 'html']);
  inOrder(html, ['Moorings', 'Only in calm weather.', 'Open until six.', 'Fuel', 'Cash only.']);
  assert.match(html, /<ol start="3">/);
});

test('--footnotes-restart numbers each section\'s notes from 1', () => {
  inOrder(ok(['--footnotes', 'section', '--footnotes-restart']), ['quay\\[1\\]', 'office\\[2\\]', '1. Only in calm weather.', '# Fuel', 'dock\\[1\\]', '1. Cash only.']);
  inOrder(ok(['--footnotes', 'section', '--footnotes-restart', '--format', 'text']), ['quay[1]', '1. Only in calm weather.', 'Fuel', 'dock[1]', '1. Cash only.']);
});

test('--footnotes inline writes each note in brackets after its words, the marker dropped, in text and Markdown', () => {
  const text = ok(['--footnotes', 'inline', '--format', 'text']);
  assert.match(text, /north quay\[Only in calm weather\.\] and pay the office\[Open until six\.\]\./);
  assert.match(text, /at the dock\[Cash only\.\]\./);
  assert.ok(!/\[\d\]|Notes|^1\./m.test(text), text);
  const markdown = ok(['--footnotes', 'inline']);
  assert.ok(markdown.includes('north quay\\[Only in calm weather.\\]'), markdown);
  assert.ok(!/\[\d\\\]/.test(markdown), markdown);
});

test('LaTeX keeps its real footnotes: inline falls back to section, both the default\'s', () => {
  const end = ok(['--format', 'latex']);
  assert.match(end, /\\footnote\[1\]\{Only in calm weather\.\}/);
  assert.equal(ok(['--format', 'latex', '--footnotes', 'inline']), ok(['--format', 'latex', '--footnotes', 'section']));
  assert.equal(ok(['--format', 'latex', '--footnotes', 'section']), end);
});

test('a bad --footnotes, or --footnotes-restart without section, is a usage error', () => {
  for (const args of [['--footnotes', 'margin'], ['--footnotes-restart'], ['--footnotes', 'inline', '--footnotes-restart']]) {
    const r = run(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--footnotes/);
  }
});

test('MCP render takes footnotes as render --footnotes does', async () => {
  for (const [footnotes, format, key] of [['section', 'markdown', 'markdown'], ['inline', 'text', 'text'], ['end', 'markdown', 'markdown']]) {
    const reply = (await callTool({}, 'render', { doc: DOC, format, footnotes })).structuredContent;
    assert.equal(reply[key].trimEnd(), ok(['--footnotes', footnotes, '--format', format]).trimEnd(), `${footnotes} ${format}`);
  }
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', footnotes: 'margin' }), /footnotes/);
});
