// lint --fix gives a "click here" or "read more" link the words of what it opens: the heading its #anchor
// reaches, else the linked doc's title; an external one is left with why. The lsp offers the same fix.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { codeActions } from './lsp-actions.js';
import { lintOptions } from './lsp-core.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, value, id) => ({ type: 'heading', level, content: [t(value)], ...(id ? { id } : {}) });
const p = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? t(c) : c)) });
const a = (href, value, marks) => ({ type: 'link', href, children: [t(value, marks)] });

// Each run is from a temp folder with a .git in it, so the config search stops there.
async function fix(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-link-vague-fix-'));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['lint', '--fix', 'doc.json'], io);
  } finally {
    process.chdir(back);
  }
  return { ...r, doc: JSON.parse(r.stdout) };
}

test('"click here" linking #setup becomes the heading\'s words, its address, id and bold kept', async () => {
  const link = { ...a('#setup', 'click here', ['bold']), id: 'go' };
  const r = await fix({ 'doc.json': { blocks: [h(1, 'Pier'), p('Before you sail ', link, ' to read about the moorings'), h(2, 'Setup', 'setup')] } });
  assert.deepEqual(r.doc.blocks[1].content[1], { ...a('#setup', 'Setup', ['bold']), id: 'go' });
  assert.equal(r.doc.blocks[1].content[0].value, 'Before you sail ');
  assert.match(r.stderr, /doc\.json: fixed link-vague at \/blocks\/1: click here -> Setup/);
  assert.doesNotMatch(r.stderr, /link-vague at \/blocks\/1: the link/);
});

test('"read more" linking ./guide.json becomes the guide\'s title, and a bold link mark keeps its bold', async () => {
  const marked = t('read more', ['bold', { type: 'link', href: './guide.json' }]);
  const r = await fix({ 'doc.json': { blocks: [h(1, 'Pier'), p('Fees are due in May; ', marked, ' about them')] }, 'guide.json': { meta: { title: 'Harbour guide' }, blocks: [h(1, 'Guide')] } });
  assert.deepEqual(r.doc.blocks[1].content[1], t('Harbour guide', ['bold', { type: 'link', href: './guide.json' }]));
  assert.match(r.stderr, /fixed link-vague at \/blocks\/1: read more -> Harbour guide/);
});

test('"For setup, click here." becomes "For setup, see Setup." and a lone "Click here." becomes "See Setup."', async () => {
  const r = await fix({ 'doc.json': { blocks: [h(1, 'Pier'), p('For ', t('setup', ['italic']), ', ', a('#setup', 'click here'), '.'), p(a('#setup', 'Click here'), '.'), h(2, 'Setup')] } });
  assert.deepEqual(r.doc.blocks[1].content, [t('For '), t('setup', ['italic']), t(', see '), a('#setup', 'Setup'), t('.')]);
  assert.deepEqual(r.doc.blocks[2].content, [t('See '), a('#setup', 'Setup'), t('.')]);
});

test('an external "click here" is left as it is, with why', async () => {
  const r = await fix({ 'doc.json': { blocks: [h(1, 'Pier'), p('For rates, ', a('https://example.com/rates', 'click here'), '.')] } });
  assert.deepEqual(r.doc.blocks[1], p('For rates, ', a('https://example.com/rates', 'click here'), '.'));
  assert.match(r.stderr, /doc\.json: left link-vague at \/blocks\/1: https:\/\/example\.com\/rates is not in the folder, and its page's title is not fetched/);
  assert.match(r.stderr, /link-vague at \/blocks\/1: the link to https:\/\/example\.com\/rates says only "click here"/);
  assert.equal(r.status, 1);
});

test('the lsp offers the same fix as Fix: link-vague', () => {
  const doc = { blocks: [h(1, 'Pier'), p('For setup, ', a('#setup', 'click here'), '.'), h(2, 'Setup')] };
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  const params = { textDocument: { uri: 'file:///tmp/doc.json' }, range: { start: { line: 0, character: 0 }, end: { line: 999, character: 0 } }, context: { diagnostics: [], only: ['quickfix'] } };
  const actions = codeActions(text, params, lintOptions(undefined)).filter((x) => x.title === 'Fix: link-vague');
  assert.equal(actions.length, 1);
  const [{ range, newText }] = actions[0].edit.changes['file:///tmp/doc.json'];
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (q) => starts[q.line] + q.character;
  const fixed = JSON.parse(text.slice(0, at(range.start)) + newText + text.slice(at(range.end)));
  assert.deepEqual(fixed.blocks[1], p('For setup, see ', a('#setup', 'Setup'), '.'));
});

test('a vague link out of the doc\'s folder, through a symlink, or to a file that is not a .json doc is left with why; nothing outside is read', async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-link-vague-out-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'docs'));
  fs.mkdirSync(path.join(root, 'private'));
  fs.writeFileSync(path.join(root, 'outside.json'), JSON.stringify({ blocks: [h(1, 'Outside secret title')] }));
  fs.writeFileSync(path.join(root, 'private', 'deep.json'), JSON.stringify({ blocks: [h(1, 'Deep secret title')] }));
  fs.writeFileSync(path.join(root, 'docs', 'notes.txt'), '{"blocks":[{"type":"heading","level":1,"content":[{"type":"text","value":"Text secret title"}]}]}');
  const links = ['../outside.json', './side.json', './priv/deep.json', './notes.txt'];
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.join(root, 'outside.json'), path.join(root, 'docs', 'side.json'));
    fs.symlinkSync(path.join(root, 'private'), path.join(root, 'docs', 'priv'), 'dir');
    fs.symlinkSync('/dev/zero', path.join(root, 'docs', 'zero.json'));
    links.push('./zero.json');
  }
  const doc = { blocks: [h(1, 'Pier'), ...links.map((href) => p('For more, ', a(href, 'click here'), '.'))] };
  fs.writeFileSync(path.join(root, 'docs', 'doc.json'), JSON.stringify(doc));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', '--fix', 'docs/doc.json'], io);
  } finally {
    process.chdir(back);
  }
  const fixed = JSON.parse(r.stdout);
  for (const [i, href] of links.entries()) {
    assert.deepEqual(fixed.blocks[i + 1], doc.blocks[i + 1], href);
    assert.match(r.stderr, new RegExp(`left link-vague at /blocks/${i + 1}: .*is not a \\.json doc inside this doc's folder`), href);
  }
  assert.doesNotMatch(r.stdout + r.stderr, /secret title/);
});
