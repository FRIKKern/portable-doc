// Z6, browser asset names. Run Barkpark's read-only sync check against an
// in-memory host. Distinct synthetic bytes catch swaps even if every filename
// survives. No build, disk writes, HTTP serving, embed route or element test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { runSync } from '../packages/editor/scripts/sync-barkpark.mjs';
import { assembleAsset, readPackageFile } from '../packages/editor/scripts/source-assets.mjs';

test('Z6 Barkpark checks each public asset against its own build output', { timeout: 5000 }, async (t) => {
  const outputs = {
    'bp-paper-editor.bundle.js': Buffer.from('editor'),
    'bp-paper-editor.css': Buffer.from('style'),
    'bp-paper-code.js': Buffer.from('code'),
    'bp-paper-surface.css': Buffer.from('surface'),
    'bp-paper-editor-shell.css': Buffer.from('shell'),
    'bp-paper-mermaid.js': Buffer.from('diagram'),
  };
  const assets = new Map([
    ['api/priv/static/assets/bp-paper-editor.bundle.js', Buffer.from('editor')],
    ['api/priv/static/assets/bp-paper-editor.css', Buffer.from('style')],
    ['api/priv/static/assets/bp-paper-code.js', Buffer.from('code')],
    ['api/priv/static/assets/bp-paper-surface.css', Buffer.from('surface')],
    ['api/priv/static/assets/bp-paper-editor-shell.css', Buffer.from('shell')],
    ['api/priv/static/assets/bp-paper-mermaid.js', Buffer.from('diagram')],
    ['web/public/bp-paper-editor.bundle.js', Buffer.from('editor')],
    ['web/public/assets/bp-paper-editor.css', Buffer.from('style')],
  ]);
  assert.equal(assets.size, 8);
  const host = new Map([
    ...assets,
    ['api/assets/paper-editor/host-profile/surface.json', Buffer.from('{}')],
    ['api/assets/paper-surface/paper-surface.css', assembleAsset('paper-surface')],
    ['api/assets/paper-surface/code-tokens.css', readPackageFile('src/code-tokens.css')],
  ]);

  const repo = path.resolve('synthetic-barkpark') + path.sep;
  const reads = [];
  function intercept(method, handle) {
    const original = fs[method];
    t.mock.method(fs, method, (file, ...args) => typeof file === 'string' && file.startsWith(repo)
      ? handle(file.slice(repo.length).split(path.sep).join('/'))
      : original(file, ...args));
  }
  intercept('existsSync', (name) => host.has(name));
  intercept('statSync', () => ({ isFile: () => true }));
  intercept('readFileSync', (name) => {
    reads.push(name);
    return host.get(name);
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });

  const check = t.mock.fn(runSync);
  const warnings = [];
  const options = {
    repo, write: false, hasToolchain: () => true,
    build: async () => ({ outputs, profile: Buffer.from('{}') }),
    log() {}, warn: (message) => warnings.push(message),
  };
  assert.equal(await check(options), 0, warnings.join('\n'));
  assert.deepEqual(reads.sort(), [...host.keys()].sort());
  assert.deepEqual(warnings, []);

  async function expectStale(name, bytes) {
    host.set(name, bytes);
    warnings.length = 0;
    reads.length = 0;
    const status = await check(options);
    host.set(name, assets.get(name));
    assert.deepEqual(reads.sort(), [...host.keys()].sort());
    if (status === 0) assert.fail(`missed corruption at ${name}`);
    assert.equal(status, 1);
    assert.deepEqual(warnings.filter((line) => line.startsWith('STALE')), [`STALE  ${name}`]);
    assert.equal(warnings.length, 2); // one path and the sync summary
  }

  for (const [name, original] of assets) {
    const changed = Buffer.from(original);
    changed[0] ^= 1;
    await expectStale(name, changed);

    // Red control at the comparison boundary. Read the corrupted file but
    // discard the comparison result for this destination alone.
    const ignored = Buffer.from(changed);
    ignored.equals = () => true;
    await assert.rejects(expectStale(name, ignored), { message: `missed corruption at ${name}` });
  }
  const code = 'api/priv/static/assets/bp-paper-code.js';
  const sameLength = Buffer.from('cOde');
  sameLength.equals = (other) => sameLength.length === other.length;
  await assert.rejects(expectStale(code, sameLength), { message: `missed corruption at ${code}` });
  // Keep the paired swap too. Both wrong destinations must be reported.
  const diagram = 'api/priv/static/assets/bp-paper-mermaid.js';
  host.set(code, assets.get(diagram));
  host.set(diagram, assets.get(code));
  warnings.length = 0;
  assert.equal(await check(options), 1);
  assert.deepEqual(warnings.filter((line) => line.startsWith('STALE')).sort(), [
    'STALE  api/priv/static/assets/bp-paper-code.js',
    'STALE  api/priv/static/assets/bp-paper-mermaid.js',
  ]);
  assert.equal(check.mock.callCount(), 19); // baseline, eight corruptions, nine controls and swap
});
