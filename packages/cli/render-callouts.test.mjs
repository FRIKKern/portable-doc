// render --callouts github|mkdocs|docusaurus: toMarkdown's callouts option, for --format markdown only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { toMarkdown } from '@portable-doc/text';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });

const t = (value) => ({ type: 'text', value });
const DOC = {
  blocks: [
    { type: 'callout', tone: 'success', title: 'Fast', content: [t('Use the cache.')] },
    { type: 'tabs', tabs: [{ label: 'npm', blocks: [{ type: 'code', value: 'npm i x', lang: 'sh' }] }] },
  ],
};
const doc = JSON.stringify(DOC);

test('render --callouts docusaurus prints :::tip[Fast] and <Tabs>, as toMarkdown writes them', () => {
  const r = run(['render', '--format', 'markdown', '--callouts', 'docusaurus'], doc);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, toMarkdown(DOC, { callouts: 'docusaurus' }));
  assert.match(r.stdout, /^:::tip\[Fast\]\n\nUse the cache\.\n\n:::$/m);
  assert.match(r.stdout, /^<Tabs>\n<TabItem value="npm" label="npm">$/m);
});

test('render --callouts mkdocs prints !!! tip "Fast" and === "npm"', () => {
  const r = run(['render', '--callouts', 'mkdocs'], doc);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, toMarkdown(DOC, { callouts: 'mkdocs' }));
  assert.match(r.stdout, /^!!! tip "Fast"\n\n {4}Use the cache\.$/m);
  assert.match(r.stdout, /^=== "npm"$/m);
});

test('an unknown --callouts is a usage error naming the three; another format or --round-trip is one too', () => {
  const r = run(['render', '--callouts', 'hugo'], doc);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--callouts must be github, mkdocs or docusaurus, not "hugo"/);
  for (const args of [['--format', 'text', '--callouts', 'mkdocs'], ['--round-trip', '--callouts', 'docusaurus']]) {
    const bad = run(['render', ...args], doc);
    assert.equal(bad.status, 2, args.join(' '));
    assert.match(bad.stderr, /--callouts is for --format markdown/, args.join(' '));
  }
});
