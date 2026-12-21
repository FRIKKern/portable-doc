// Z6. A host missing the published files must fail the read-only sync check.
// Use this regular file as the root so no descendant can exist. No asset
// build, writes, HTTP serving or browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BROWSER_SINKS, runSync } from '../packages/editor/scripts/sync-barkpark.mjs';

test('Z6 the sync check reports every missing public asset by its old path', { timeout: 5000 }, async (t) => {
  const check = t.mock.fn(runSync);
  const warnings = [];
  const outputs = Object.fromEntries(Object.keys(BROWSER_SINKS).map((name) => [name, Buffer.from(name)]));
  const status = await check({
    repo: fileURLToPath(import.meta.url), write: false, hasToolchain: () => true,
    build: async () => ({ outputs, profile: Buffer.from('{}') }),
    warn: (line) => warnings.push(line), log() {},
  });
  assert.equal(check.mock.callCount(), 1);
  assert.equal(status, 1, 'missing public assets must fail the check');
  assert.deepEqual(warnings.filter((line) => line.startsWith('MISSING  ') && line.includes('/bp-paper-')).sort(), [
    'MISSING  api/priv/static/assets/bp-paper-code.js',
    'MISSING  api/priv/static/assets/bp-paper-editor-shell.css',
    'MISSING  api/priv/static/assets/bp-paper-editor.bundle.js',
    'MISSING  api/priv/static/assets/bp-paper-editor.css',
    'MISSING  api/priv/static/assets/bp-paper-mermaid.js',
    'MISSING  api/priv/static/assets/bp-paper-surface.css',
    'MISSING  web/public/assets/bp-paper-editor.css',
    'MISSING  web/public/bp-paper-editor.bundle.js',
  ]);
});
