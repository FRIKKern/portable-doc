// SPDX-License-Identifier: Apache-2.0
// The docs site builds the same bytes every time: twice in this process, and once in a child on the
// far side of the date line in a Turkish locale (where 'I' lowercases to 'ı' and 1234.5 reads 1.234,5).
// Every build must write the same files with the same bytes, so a deploy only rewrites the pages that
// changed. A page that stamps the time, a listing in disk order or a locale-formatted number fails here,
// naming the first file and line that differ. The builds leave out the playground bundle
// (generateDocsSite's `playground: false`) to save time; it is esbuild output of the checked-in sources.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateDocsSite } from './generate-docs-site.mjs';

const generator = new URL('./generate-docs-site.mjs', import.meta.url).href;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-site-same-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Every file under `dir` as { relative path with / separators: bytes }, in path order. */
function files(dir) {
  const out = {};
  const names = fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
  for (const name of names) out[name] = fs.readFileSync(path.join(dir, name));
  return out;
}

const clip = (line) => JSON.stringify(line.length > 160 ? `${line.slice(0, 160)}…` : line);

/** The first difference between two builds' files, in words, or null when they are the same. */
function firstDifference(a, b, [nameA, nameB] = ['first build', 'second build']) {
  for (const name of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!(name in b)) return `${name}: only in the ${nameA}`;
    if (!(name in a)) return `${name}: only in the ${nameB}`;
    if (a[name].equals(b[name])) continue;
    const linesA = a[name].toString('utf8').split('\n');
    const linesB = b[name].toString('utf8').split('\n');
    const at = linesA.findIndex((line, i) => line !== linesB[i]);
    const line = at === -1 ? linesA.length : at;
    return `${name}:${line + 1} differs\n  ${nameA}:  ${clip(linesA[line] ?? '(end of file)')}\n  ${nameB}: ${clip(linesB[line] ?? '(end of file)')}`;
  }
  return null;
}

test('a page that stamps the time is named, with its line', () => {
  const page = (time) => Buffer.from(`<!doctype html>\n<p>Built ${time}</p>\n`);
  const same = { 'index.html': page('once'), 'hosts/a.png': Buffer.from([0, 1, 2]) };
  assert.equal(firstDifference(same, { ...same }), null);
  const said = firstDifference({ ...same, 'cli.html': page(new Date(0).toISOString()) }, { ...same, 'cli.html': page(new Date(1).toISOString()) });
  assert.match(said, /^cli\.html:2 differs\n/);
  assert.match(said, /1970-01-01T00:00:00\.000Z/);
  assert.equal(firstDifference(same, { ...same, 'new.html': page('') }), 'new.html: only in the second build');
});

test('two builds, and a build in another time zone and locale, write the same bytes', async () => {
  const first = path.join(tmp, 'first');
  const second = path.join(tmp, 'second');
  const elsewhere = path.join(tmp, 'elsewhere');
  // The far build runs in a child, started first so it builds while this process builds twice.
  const env = { ...process.env, TZ: 'Pacific/Kiritimati', LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8' };
  const code = `const { generateDocsSite } = await import(${JSON.stringify(generator)}); generateDocsSite(${JSON.stringify(elsewhere)}, { playground: false });`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: path.dirname(fileURLToPath(import.meta.url)), env, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const exited = new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
  generateDocsSite(first, { playground: false });
  generateDocsSite(second, { playground: false });
  assert.equal(await exited, 0, `the build in Pacific/Kiritimati and tr_TR failed: ${stderr.trim().split('\n').at(-1)}`);

  const a = files(first);
  // A build that writes nothing would pass the comparison: it must hold the site.
  for (const page of ['index.html', 'spec.html', 'cli.html', 'mcp.html', 'recipes.html', 'search.json', 'build-manifest.json']) assert.ok(page in a, `the build wrote no ${page}`);
  assert.ok(Object.keys(a).length > 100, `the build wrote only ${Object.keys(a).length} files`);
  assert.ok(!('playground.html' in a), 'the build without the playground still wrote playground.html');
  const twice = firstDifference(a, files(second));
  assert.equal(twice, null, twice);
  const moved = firstDifference(a, files(elsewhere), ['build here', 'build in Pacific/Kiritimati, tr_TR']);
  assert.equal(moved, null, moved);
});
