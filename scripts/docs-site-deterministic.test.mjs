// The docs site builds the same bytes every time: two builds in this process, and one in a child under
// another time zone (UTC+14) and a Turkish locale, give the same file list and the same bytes in every file,
// or the test names the first file and line that differ. So a deploy changes only what changed.
// The playground's esbuild bundle is left out ({ bundle: false }) to keep the three builds fast; the
// child build runs while this process builds its two.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateDocsSite } from './generate-docs-site.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'portable-doc-site-same-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Every file under `dir`, as a / path relative to it, in code-unit order. */
function filesUnder(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort(byName);
}

const around = (line, at) => JSON.stringify(line.slice(Math.max(0, at - 40), at + 40));

/** null when the two folders hold the same files with the same bytes; else the first difference, naming its file and line. */
export function firstDifference(left, right) {
  const [a, b] = [filesUnder(left), filesUnder(right)];
  const onlyA = a.filter((file) => !b.includes(file));
  const onlyB = b.filter((file) => !a.includes(file));
  if (onlyA.length || onlyB.length) return `the file lists differ: only in the first ${JSON.stringify(onlyA)}, only in the second ${JSON.stringify(onlyB)}`;
  for (const file of a) {
    const [x, y] = [fs.readFileSync(path.join(left, file)), fs.readFileSync(path.join(right, file))];
    if (x.equals(y)) continue;
    const [xs, ys] = [x.toString('utf8').split('\n'), y.toString('utf8').split('\n')];
    let n = 0;
    while (n < xs.length && n < ys.length && xs[n] === ys[n]) n += 1;
    const [p, q] = [xs[n] ?? '', ys[n] ?? ''];
    let at = 0;
    while (at < p.length && p[at] === q[at]) at += 1;
    return `${file}: line ${n + 1} differs at column ${at + 1}: ${around(p, at)} then ${around(q, at)}`;
  }
  return null;
}

// The third build: a child under UTC+14 and tr_TR; it prints the zone and locale it ran under, so the test
// fails rather than passes empty when the machine cannot switch them.
function buildElsewhere(out) {
  const script = `import { generateDocsSite } from ${JSON.stringify(pathToFileURL(path.join(root, 'scripts', 'generate-docs-site.mjs')).href)};
const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();
generateDocsSite(process.env.SITE_OUT, { bundle: false });
console.log(\`ran-in \${timeZone} \${locale}\`);`;
  const env = { ...process.env, TZ: 'Pacific/Kiritimati', LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8', SITE_OUT: out };
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { cwd: root, env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('two builds and a build in another time zone and locale give the same bytes', { timeout: 120_000 }, async () => {
  const [one, two, three] = ['one', 'two', 'elsewhere'].map((name) => path.join(tmp, name));
  const elsewhere = buildElsewhere(three);
  generateDocsSite(one, { bundle: false });
  generateDocsSite(two, { bundle: false });
  const child = await elsewhere;
  assert.equal(child.code, 0, `the build under Pacific/Kiritimati and tr_TR failed: ${child.stderr.trim().split('\n').at(-1)}`);
  assert.match(child.stdout, /ran-in Pacific\/Kiritimati tr-TR/, `the child did not run under the other zone and locale: ${child.stdout}`);
  assert.ok(filesUnder(one).includes('index.html') && filesUnder(one).length > 50, 'the build wrote too few files to compare');
  assert.equal(firstDifference(one, two), null, 'a second build differs from the first');
  assert.equal(firstDifference(one, three), null, 'a build in another time zone and locale differs');
});

test('a difference names the file and its line', () => {
  const [a, b] = ['a', 'b'].map((name) => path.join(tmp, 'differ', name));
  for (const dir of [a, b]) {
    fs.mkdirSync(path.join(dir, 'blocks'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), '<p>same</p>\n');
  }
  fs.writeFileSync(path.join(a, 'blocks', 'note.html'), '<h1>Note</h1>\n<p>Built 2026-12-06T10:00:00.000Z</p>\n');
  fs.writeFileSync(path.join(b, 'blocks', 'note.html'), '<h1>Note</h1>\n<p>Built 2026-12-06T10:00:00.004Z</p>\n');
  assert.equal(firstDifference(a, a), null);
  assert.match(firstDifference(a, b), /^blocks\/note\.html: line 2 differs at column 32: /);
  fs.writeFileSync(path.join(b, 'extra.html'), '');
  assert.match(firstDifference(a, b), /only in the second \["extra\.html"\]/);
});
