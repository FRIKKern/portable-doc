import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer, server } from './lsp-core.js';
import { linkHover, readDoc } from './lsp-hover-links.js';
import { tocActions } from './lsp-toc-actions.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'go', marks: [{ type: 'link', href }] }] });
const docText = (blocks) => `${JSON.stringify({ blocks }, null, 2)}\n`;
// The LSP position just inside the first "href" value that is `href`.
function at(text, href) {
  const before = text.slice(0, text.indexOf(`"href": "${href}"`) + '"href": "'.length + 1).split('\n');
  return { line: before.length - 1, character: before.at(-1).length };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pd-lsp-hover-'));

const guide = [
  { type: 'heading', level: 1, text: 'Guide' },
  link('#setup'),
  link('#nowhere'),
  link('./other.json#a'),
  { type: 'heading', level: 2, text: 'Setup' },
  { type: 'paragraph', text: 'Install the tool, then run it once to make its folder.' },
  { type: 'heading', level: 2, text: 'Now here' },
];

test('hover on "#setup" shows the Setup heading, its level and its first words', () => {
  const text = docText(guide);
  const out = [];
  const lsp = server((s) => framer((m) => out.push(m))(Buffer.from(s)), '0');
  const uri = 'file:///tmp/guide.json';
  lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, text } } })));
  lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', id: 7, method: 'textDocument/hover', params: { textDocument: { uri }, position: at(text, '#setup') } })));
  const hover = out.find((m) => m.id === 7).result;
  assert.equal(hover.contents.kind, 'markdown');
  assert.equal(hover.contents.value, '**Setup** · h2\n\nInstall the tool, then run it once to make its folder.');
  assert.equal(hover.range.start.line, at(text, '#setup').line);
});

test('hover on ./other.json#a reads other.json once and shows its heading', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'guide.json');
    const words = Array.from({ length: 40 }, (_, i) => `w${i + 1}`).join(' ');
    fs.writeFileSync(path.join(dir, 'other.json'), docText([{ type: 'heading', level: 3, id: 'a', text: 'Alpha' }, { type: 'paragraph', text: words }]));
    const reads = [];
    const read = (f) => (reads.push(f), readDoc(f));
    const text = docText(guide);
    const hover = linkHover(text, at(text, './other.json#a'), file, read);
    assert.deepEqual(reads, [path.join(dir, 'other.json')]);
    const first30 = words.split(' ').slice(0, 30).join(' ');
    assert.equal(hover.contents.value, `**Alpha** · h3 in \`./other.json\`\n\n${first30}…`);
    // A link to a doc that is not there reads nothing more than its one try.
    reads.length = 0;
    const gone = docText([link('./gone.json#a')]);
    assert.equal(linkHover(gone, at(gone, './gone.json#a'), file, read).contents.value, 'No such doc: `./gone.json`');
    assert.equal(reads.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hover on #nowhere says no such heading and names the closest anchor', () => {
  const text = docText(guide);
  const hover = linkHover(text, at(text, '#nowhere'), null);
  assert.equal(hover.contents.value, 'No such heading: `#nowhere`; the closest is `#now-here`');
});

test('a block id link shows the block it names; a value that is no link gets no hover', () => {
  const text = docText([link('#tip'), { type: 'paragraph', id: 'tip', text: 'Save often.' }]);
  assert.equal(linkHover(text, at(text, '#tip'), null).contents.value, 'The paragraph block at `/blocks/1`\n\nSave often.');
  assert.equal(linkHover(text, { line: 0, character: 0 }, null), null);
});

/** What `portable-doc toc --write` makes of `text`, run on a file of its own. */
function tocWrite(text) {
  const dir = tmp();
  try {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, text);
    const run = spawnSync(process.execPath, [BIN, 'toc', file, '--write'], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return fs.readFileSync(file, 'utf8');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const params = (uri, only) => ({ textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, context: { diagnostics: [], ...(only ? { only } : {}) } });

test('a doc with a stale toc offers Refresh contents whose edit equals toc --write', () => {
  const uri = pathToFileURL('/tmp/stale.json').href;
  const stale = docText([{ type: 'heading', level: 1, text: 'Guide' }, { type: 'toc', items: [{ text: 'Old', level: 2, anchor: 'old' }] }, { type: 'heading', level: 2, text: 'Setup' }]);
  const actions = tocActions(stale, params(uri));
  assert.deepEqual(actions.map((a) => [a.title, a.kind]), [['Refresh contents', 'source']]);
  const [edit] = actions[0].edit.changes[uri];
  assert.deepEqual(edit.range.start, { line: 0, character: 0 });
  assert.equal(edit.newText, tocWrite(stale));
  // Once refreshed, nothing is offered; nor when only quickfixes are asked for.
  assert.deepEqual(tocActions(edit.newText, params(uri)), []);
  assert.deepEqual(tocActions(stale, params(uri, ['quickfix'])), []);
});

test('a doc with headings and no toc offers Insert contents, after its first heading as toc --write puts it', () => {
  const uri = 'file:///tmp/plain.json';
  const plain = docText([{ type: 'paragraph', text: 'Intro' }, { type: 'heading', level: 1, text: 'Guide' }, { type: 'heading', level: 2, text: 'Setup' }]);
  const [action, more] = tocActions(plain, params(uri, ['source']));
  assert.equal(action.title, 'Insert contents');
  assert.equal(more, undefined);
  const newText = action.edit.changes[uri][0].newText;
  assert.equal(newText, tocWrite(plain));
  assert.equal(JSON.parse(newText).blocks[2].type, 'toc');
  // A doc with no headings gets no contents action.
  assert.deepEqual(tocActions(docText([{ type: 'paragraph', text: 'Only words' }]), params(uri)), []);
});
