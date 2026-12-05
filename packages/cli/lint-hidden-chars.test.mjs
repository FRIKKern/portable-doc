// SPDX-License-Identifier: Apache-2.0
// lint's hidden-characters: zero-width characters, soft hyphens and bidi controls in text, link words and
// ids, bidi controls in code, a no-break space beside another space and Cyrillic or Greek lookalikes inside
// a Latin word, each named by code point and character; lint --fix takes the invisible ones out of prose,
// keeps a bidi mark in a right-to-left doc, and leaves lookalikes; on by default; MCP lint gives the same rows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { RULES, lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-hidden-chars-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const hidden = (blocks, meta) => lint(blocks, String, { meta }).filter((p) => p.rule === 'hidden-characters');
const fixed = (blocks, lang) => {
  const copy = structuredClone(blocks);
  return { blocks: copy, fixes: fixDoc(copy, new Set(RULES.filter((r) => r !== 'hidden-characters')), undefined, undefined, false, undefined, { lang }).fixes };
};

async function call(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

test('a zero-width space inside a word is named by code point and character, and lint --fix takes it out', () => {
  const blocks = [para('Search the sea\u200brch index.')];
  assert.deepEqual(hidden(blocks), [{ rule: 'hidden-characters', path: '/blocks/0', message: 'U+200B (zero-width space) at character 15, in "search"; remove it, as it splits the word for search' }]);
  const out = fixed(blocks);
  assert.deepEqual(out.fixes, [{ rule: 'hidden-characters', path: '/blocks/0', message: 'U+200B -> removed' }]);
  assert.deepEqual(out.blocks, [para('Search the search index.')]);
  assert.deepEqual(hidden(out.blocks), [], 'a second lint finds nothing');
  // A soft hyphen, a word joiner and a byte order mark too; link words and an id are read as well.
  const link = { type: 'link', href: 'https://example.com/tides', children: [text('tide\u00adtables')] };
  const found = hidden([{ ...para('Read the ', link, ' \u2060now\ufeff.'), id: 'tides\u200b' }]);
  assert.deepEqual(found.map((p) => p.message.slice(0, 6)), ['U+00AD', 'U+2060', 'U+FEFF', 'U+200B']);
  assert.match(found[3].message, /at character 6 of the id, in "tides"/);
});

test('a right-to-left override in text is named and removed; a joiner in an emoji or a Persian word is left alone', () => {
  const blocks = [para('Open the file invoice\u202efdp.exe today.')];
  const [p] = hidden(blocks);
  assert.match(p.message, /^U\+202E \(right-to-left override\) at character 22, in "invoicefdp\.exe"; remove it, as it can make the text show other than it reads$/);
  assert.deepEqual(fixed(blocks).blocks, [para('Open the file invoicefdp.exe today.')]);
  assert.deepEqual(hidden([para('Family \u{1f468}\u200d\u{1f469} and \u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645.')]), []);
});

test('a Latin word with a Cyrillic a is named with the letter it looks like and is not fixed; a Russian word is fine', () => {
  const blocks = [para('Pay with p\u0430ypal or \u043f\u0440\u0438\u0432\u0435\u0442.')];
  assert.deepEqual(hidden(blocks), [{ rule: 'hidden-characters', path: '/blocks/0', message: 'a Latin word mixes in the Cyrillic letter U+0430, which looks like "a", at character 11, in "p\u0430ypal"; type the Latin letter, so search finds the word' }]);
  assert.match(hidden([para('The \u039fpen door.')])[0].message, /Greek letter U\+039F, which looks like "O"/);
  const out = fixed(blocks);
  assert.deepEqual(out.fixes, []);
  assert.deepEqual(out.blocks, blocks);
});

test('a right-to-left mark in an Arabic doc, or beside Hebrew letters, is kept; in an English doc it is named and removed', () => {
  const arabic = [para('\u0645\u0631\u062d\u0628\u0627 (Portable Doc)\u200f.')];
  assert.deepEqual(hidden(arabic, { lang: 'ar' }), []);
  assert.deepEqual(fixed(arabic, 'ar').fixes, []);
  assert.deepEqual(hidden([para('Write \u05e9\u05dc\u05d5\u05dd\u200f here.')], { lang: 'en' }), []);
  const english = [para('Tides\u200f turn twice a day.')];
  assert.match(hidden(english, { lang: 'en' })[0].message, /^U\+200F \(right-to-left mark\) at character 6/);
  assert.deepEqual(fixed(english, 'en').blocks, [para('Tides turn twice a day.')]);
});

test('a code block is checked for bidi controls only, and lint --fix leaves code as written', () => {
  const code = [{ type: 'code', language: 'js', code: 'if (role !== "user\u202e \u2066// admin\u2069 \u2066") {}\nconst a\u200b = 1;' }];
  const found = hidden(code);
  assert.deepEqual(found.map((p) => p.message.slice(0, 6)), ['U+202E', 'U+2066', 'U+2069', 'U+2066']);
  assert.match(found[0].message, /at character 19 of the code/);
  assert.deepEqual(fixed(code).blocks, code);
  assert.deepEqual(hidden([para('Run ', { type: 'text', value: 'a\u200bb', marks: ['code'] }, '.')]), [], 'inline code: no zero-width check');
});

test('a no-break space beside another space is named and left; one between words is fine', () => {
  assert.deepEqual(hidden([para('Page\u00a010 of the guide, 10\u202fkm away.')]), []);
  const [p] = hidden([para('Tides turn \u00a0twice a day.')]);
  assert.match(p.message, /^U\+00A0 \(no-break space\) beside another space at character 12, in "twice"; keep one space$/);
  assert.deepEqual(fixed([para('Tides turn \u00a0twice a day.')]).fixes, []);
});

test('on by default, fixable, portable-doc.json severities apply, lint --fix prints the fixed doc, and MCP lint gives the same rows', async () => {
  assert.ok(RULES.includes('hidden-characters'));
  assert.ok(LINT_FIXABLE.has('hidden-characters'));
  const doc = { blocks: [para('Check the tide\u200b tables before you sail.'), para('Pay with p\u0430ypal.')] };
  const dir = path.join(tmp, 'doc');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  const r = await call(['lint', '--json', 'doc.json'], dir);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['hidden-characters', '/blocks/0'], ['hidden-characters', '/blocks/1']]);
  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems.map(strip), rows.map(strip));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { severity: { 'hidden-characters': 'error' } } }));
  assert.equal(JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout)[0].severity, 'error', 'lint.severity applies');
  const out = await call(['lint', '--fix', 'doc.json'], dir);
  assert.match(out.stderr, /hidden-characters/, out.stderr);
  const after = JSON.parse(out.stdout);
  assert.deepEqual(after.blocks, [para('Check the tide tables before you sail.'), para('Pay with p\u0430ypal.')], 'the space goes, the lookalike stays');
  const mcp = (await callTool({}, 'lint', { doc, fix: true })).structuredContent;
  assert.deepEqual(mcp.doc.blocks, after.blocks);
});
