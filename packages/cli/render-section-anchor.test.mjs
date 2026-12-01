import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });

test('render --section takes the anchor --heading-ids writes: #anchor, and -2 for a second heading of the same name', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-section-anchor-'));
  const guide = path.join(dir, 'guide.json');
  const para = (text) => ({ type: 'paragraph', text });
  const h2 = (text) => ({ type: 'heading', level: 2, text });
  fs.writeFileSync(guide, JSON.stringify({ blocks: [h2('Setup'), para('Plug it in.'), h2('Use'), para('Open the map.'), h2('Setup'), para('Tune the radio.')] }));
  const section = (name) => run(['render', guide, '--format', 'text', '--section', name]);

  const use = section('#use');
  assert.equal(use.status, 0, use.stderr);
  assert.ok(use.stdout.includes('Open the map.'));
  for (const cut of ['Setup', 'Plug it in.', 'Tune the radio.']) assert.ok(!use.stdout.includes(cut), `kept ${cut}`);

  const second = section('setup-2');
  assert.equal(second.status, 0, second.stderr);
  assert.ok(second.stdout.includes('Setup') && second.stdout.includes('Tune the radio.'));
  for (const cut of ['Plug it in.', 'Open the map.']) assert.ok(!second.stdout.includes(cut), `kept ${cut}`);

  const first = section('#setup');
  assert.equal(first.status, 0, first.stderr);
  assert.ok(first.stdout.includes('Plug it in.'));
  for (const cut of ['Open the map.', 'Tune the radio.']) assert.ok(!first.stdout.includes(cut), `kept ${cut}`);

  const miss = section('#nope');
  assert.equal(miss.status, 2);
  assert.equal(miss.stdout, '');
  assert.match(miss.stderr, /no section "nope".*; sections: "setup", "use", "setup-2"\n$/);
  fs.rmSync(dir, { recursive: true });
});
