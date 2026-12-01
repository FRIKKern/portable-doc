// Invisible characters in a doc's text (zero-width space, word joiner, byte order
// mark, soft hyphen, lone surrogates) print as \u escapes, so look-alike ids and
// anchors are told apart; zero-width joiner and non-joiner stay as they are.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { jsonText } from './shared.js';
import { shown } from './words.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('shown escapes zero-width spaces, word joiners, a byte order mark and lone surrogates', () => {
  assert.equal(shown('intro\u200b'), 'intro\\u200b');
  assert.equal(shown('\ufeffguide'), '\\ufeffguide');
  assert.equal(shown('a\u2060b\u00adc\u2064'), 'a\\u2060b\\u00adc\\u2064');
  assert.equal(shown('\ud800'), '\\ud800');
  assert.equal(shown('x\udc00y'), 'x\\udc00y');
  assert.equal(shown('\ud800\ud800\udc00'), '\\ud800\ud800\udc00');
});

test('shown keeps emoji pairs and the zero-width joiner and non-joiner', () => {
  assert.equal(shown('👨\u200d👩'), '👨\u200d👩');
  assert.equal(shown('می\u200cخواهم'), 'می\u200cخواهم');
});

test('links --check prints a zero-width space in a missing #name as an escape', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invisible-shown-'));
  const file = path.join(dir, 'doc.json');
  const heading = { type: 'heading', level: 2, content: [{ type: 'text', value: 'Install' }] };
  const link = { type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href: '#install\u200b' }] }] };
  fs.writeFileSync(file, JSON.stringify({ blocks: [heading, link] }));
  const r = await call(['links', '--check', file]);
  fs.rmSync(dir, { recursive: true });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout.split('\n')[0], /: missing #install\\u200b at \/blocks\/1/);
  assert.doesNotMatch(r.stdout, /\u200b/);
});

test('jsonText escapes the same characters and parses back to the same string', () => {
  const text = 'intro\u200b \ufeffguide \u2060\u00ad \ud800 👨\u200d👩';
  const out = jsonText({ text });
  assert.doesNotMatch(out, /[\u00ad\u200b\u2060-\u2064\ufeff]|[\ud800-\udbff](?![\udc00-\udfff])/);
  assert.match(out, /intro\\u200b \\ufeffguide \\u2060\\u00ad \\ud800/);
  assert.match(out, /\u200d/);
  assert.equal(JSON.parse(out).text, text);
});
