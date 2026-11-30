import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./differential.mjs', import.meta.url));
const usage = 'usage: node packages/mcp/differential.mjs <barkpark checkout> [cases] [seed] [record.json] [--intents | --normalize | --batch]\n';

test('differential.mjs refuses a bad case count, a zero seed, an unknown flag and two mode flags with exit 2 and its usage, before any Elixir runs', () => {
  // An empty PATH and a checkout that is not there: a run that reached Elixir would fail some other way.
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-differential-args-'));
  try {
    const barkpark = path.join(empty, 'no-checkout');
    for (const args of [[barkpark, 'abc'], [barkpark, '10', '0'], [barkpark, '10', '1', '--batc'], [barkpark, '10', '1', '--batch', '--intents']]) {
      const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { PATH: empty }, timeout: 30_000 });
      assert.equal(r.status, 2, args.join(' '));
      assert.equal(r.stderr, usage, args.join(' '));
      assert.equal(r.stdout, '', args.join(' '));
    }
  } finally {
    fs.rmSync(empty, { recursive: true });
  }
});

test('vectors.mjs refuses a flag and a third argument with exit 2 and its usage, before any Elixir runs', () => {
  const vectors = fileURLToPath(new URL('./vectors.mjs', import.meta.url));
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-vectors-args-'));
  try {
    for (const args of [['--help'], ['-h'], [path.join(empty, 'no-checkout'), 'out.json', 'extra']]) {
      const r = spawnSync(process.execPath, [vectors, ...args], { encoding: 'utf8', env: { PATH: empty }, timeout: 30_000 });
      assert.equal(r.status, 2, args.join(' '));
      assert.equal(r.stderr, 'usage: node packages/mcp/vectors.mjs <barkpark checkout> [out.json]\n', args.join(' '));
      assert.equal(r.stdout, '', args.join(' '));
    }
  } finally {
    fs.rmSync(empty, { recursive: true });
  }
});

test('differential.mjs and vectors.mjs given a folder that is not a Barkpark checkout exit 2 with one line naming it and patch.ex, before any Elixir runs', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-checkout-args-'));
  try {
    const barkpark = path.join(empty, 'nope');
    for (const name of ['differential.mjs', 'vectors.mjs']) {
      const r = spawnSync(process.execPath, [fileURLToPath(new URL(`./${name}`, import.meta.url)), barkpark], { encoding: 'utf8', env: { PATH: empty }, timeout: 30_000 });
      assert.equal(r.status, 2, name);
      assert.equal(r.stderr, `${barkpark} is not a Barkpark checkout: api/lib/barkpark/portable_doc/patch.ex is missing\n`, name);
      assert.equal(r.stdout, '', name);
    }
  } finally {
    fs.rmSync(empty, { recursive: true });
  }
});
