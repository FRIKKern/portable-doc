import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { standalonePage, stylesheet } from './shared.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-standalone-lang-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const built = stylesheet() !== null;
const blocks = [{ type: 'paragraph', text: 'The tide turns at noon.' }];

// The page's <html> tag, after rendering `doc` with --standalone from a file.
const htmlTag = (doc) => {
  const file = path.join(tmp, 'doc.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const r = spawnSync(process.execPath, [bin, 'render', file, '--format', 'html', '--standalone'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.match(/<html[^>]*>/)[0];
};

test('standalonePage writes the lang and dir it is given on <html>, lang en when none', () => {
  assert.match(standalonePage({ title: 't', css: '', body: '', lang: 'nb', dir: 'rtl' }), /<html lang="nb" dir="rtl">/);
  assert.match(standalonePage({ title: 't', css: '', body: '' }), /<html lang="en">/);
});

test('render --standalone takes lang and dir from the doc\'s meta', { skip: !built && '@portable-doc/react is not built' }, () => {
  assert.equal(htmlTag({ meta: { lang: 'ar', dir: 'rtl' }, blocks }), '<html lang="ar" dir="rtl">');
  assert.equal(htmlTag({ meta: { lang: 'nb' }, blocks }), '<html lang="nb">');
});

test('render --standalone ignores a lang that is not a tag and a dir that is not ltr, rtl or auto', { skip: !built && '@portable-doc/react is not built' }, () => {
  assert.equal(htmlTag({ meta: { lang: 'not a tag!', dir: 'sideways' }, blocks }), '<html lang="en">');
  assert.equal(htmlTag({ meta: { lang: '"><script>', dir: 'auto' }, blocks }), '<html lang="en" dir="auto">');
  assert.equal(htmlTag(blocks), '<html lang="en">');
});
