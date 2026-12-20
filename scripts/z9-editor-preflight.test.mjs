// Z9. Exercise the real editor preflight and replacement against an in-memory
// Git index and filesystem. No checkout or writes to disk. This covers source
// failures, not destination I/O failures or the authority of the upstream commit.
import assert from 'node:assert/strict';
import child from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import test from 'node:test';
import { copyEditor, editorErrors } from './lib/editor.mjs';

function fixture(t, fault) {
  const source = '/bp/api/assets/paper-editor/';
  const stage = '/pd/.sync-test';
  const target = stage + '/packages/editor/';
  const staged = new Map();
  const files = new Map([['package.json', '{}'], ['second.js', 'new']]);
  const local = new Map([['old.js', 'keep']]);
  const writes = [];
  const lateReads = [];
  t.mock.method(child, 'execFileSync', (_, args) => {
    if (args.includes('--ignored') || args.includes('--others')) return '';
    const names = args[1] === '/bp' ? files.keys() : local.keys();
    return [...names].map((name) => args.at(-1) + '/' + name + '\0').join('');
  });
  t.mock.method(child, 'spawnSync', () => ({ stdout: '/pd' }));
  t.mock.method(fs, 'realpathSync', (p) => p);
  t.mock.method(fs, 'existsSync', () => true);
  t.mock.method(fs, 'lstatSync', (p) => {
    if (p === '/pd/packages/editor' || p === stage + '/packages/editor') {
      return { isDirectory: () => true, isSymbolicLink: () => false };
    }
    if (fault === 'missing' && p === source + 'package.json') return undefined;
    const second = p === source + 'second.js';
    return {
      isSymbolicLink: () => second && fault === 'symlink',
      isFile: () => !(second && fault === 'directory'),
      mode: 0o100644,
    };
  });
  t.mock.method(fs, 'readFileSync', (p) => {
    if (fault === 'unreadable' && p === source + 'second.js') {
      throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
    }
    if (p.startsWith(target)) return Buffer.from(staged.get(p.slice(target.length)));
    if (writes.length) lateReads.push(p);
    return Buffer.from(files.get(p.slice(source.length)));
  });
  t.mock.method(fs, 'mkdtempSync', () => { writes.push(stage); return stage; });
  t.mock.method(fs, 'rmSync', (p) => { assert.equal(p, stage); writes.push(p); });
  t.mock.method(fs, 'renameSync', (from, to) => {
    writes.push(to);
    if (from === '/pd/packages/editor') local.clear();
    else if (to === '/pd/packages/editor') for (const [name, bytes] of staged) local.set(name, bytes);
  });
  t.mock.method(fs, 'mkdirSync', (p) => writes.push(p));
  t.mock.method(fs, 'copyFileSync', () => assert.fail('source reopened during replacement'));
  t.mock.method(fs, 'writeFileSync', (p, bytes) => { writes.push(p); staged.set(p.slice(target.length), bytes.toString()); });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  return { local, writes, lateReads };
}

for (const [fault, reason] of [
  ['directory', 'api/assets/paper-editor/second.js: not a regular file'],
  ['symlink', 'api/assets/paper-editor/second.js: a symlink; the sync copies regular files only'],
  ['missing', 'api/assets/paper-editor/package.json: missing'],
  ['unreadable', 'api/assets/paper-editor/second.js: unreadable (EACCES)'],
]) {
  test(`Z9 refuses the tracked editor file before any write (${fault})`, { timeout: 5000 }, (t) => {
    const { local, writes } = fixture(t, fault);
    const check = t.mock.fn(editorErrors);
    const copy = t.mock.fn(copyEditor);
    assert.deepEqual(check('/bp'), [reason]);
    assert.throws(() => copy('/bp', '/pd'), { message: reason });
    assert.equal(check.mock.callCount(), 1);
    assert.equal(copy.mock.callCount(), 1);
    assert.deepEqual(writes, []);
    assert.deepEqual([...local], [['old.js', 'keep']]);
  });
}

test('Z9 replaces the local editor with the complete readable source', { timeout: 5000 }, (t) => {
  const { local, lateReads } = fixture(t);
  const copy = t.mock.fn(copyEditor);
  const result = copy('/bp', '/pd');
  assert.equal(copy.mock.callCount(), 1);
  assert.deepEqual(lateReads, []);
  assert.equal(result.path, 'api/assets/paper-editor');
  assert.deepEqual(Object.keys(result.files), ['package.json', 'second.js']);
  assert.deepEqual([...local], [['package.json', '{}'], ['second.js', 'new']]);
});
