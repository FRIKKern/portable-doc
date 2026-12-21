// Root journey tests mount the synced editor with the root install. Compare
// direct TipTap devDependencies, not lockfile resolution or transitive packages.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function pins(path, name) {
  const manifest = JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  assert.equal(manifest.name, name, path);
  return Object.fromEntries(Object.entries(manifest.devDependencies)
    .filter(([key]) => key.startsWith('@tiptap/')));
}

function check(root, editor) {
  assert.ok(Object.keys(editor).length > 0, 'no editor TipTap pins');
  assert.deepEqual(root, editor, 'align root @tiptap/* devDependencies with packages/editor/package.json');
}

test('root TipTap names and versions match the synced editor', { timeout: 2000 }, () => {
  const root = pins('../package.json', 'portable-doc');
  const editor = pins('../packages/editor/package.json', '@portable-doc/editor');
  check(root, editor);
  for (const name of Object.keys(editor)) {
    assert.throws(() => check(root, { ...editor, [name]: '0.0.0-synthetic' }), /align root/);
    const { [name]: omitted, ...missing } = root;
    assert.throws(() => check(missing, editor), /align root/);
  }
  assert.throws(() => check({ ...root, '@tiptap/extra-synthetic': '1.0.0' }, editor), /align root/);
  assert.throws(() => check({}, {}), /no editor TipTap pins/);
});
