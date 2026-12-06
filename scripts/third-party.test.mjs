// THIRD-PARTY.md and the SOURCE.json files agree on every upstream source: each source a SOURCE.json records
// (the root one's pack and editor, and each package's) has exactly one THIRD-PARTY.md row that links that
// SOURCE.json and names the same repo, path and license, and the same commit. The root SOURCE.json is the
// sync's: it moves the commit on every run and may write nothing outside the synced paths, so its rows say
// "at the commit in SOURCE.json" instead of naming one. Every row names a license, and a row naming an
// upstream path either links its SOURCE.json or says it was ported (nothing copied, so nothing to hash).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BARKPARK_EDITOR, EDITOR_DIR, editorHashes } from './lib/editor.mjs';
import { BARKPARK_PACK, BARKPARK_REPO, hashes } from './lib/pack.mjs';
import { editor, pack, write } from './lib/synthetic.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.dirname(scripts);
const read = (f) => fs.readFileSync(path.join(repoRoot, f), 'utf8');
const SYNCED = 'SOURCE.json';

/** Every SOURCE.json here but the editor copy's: the root one and each package's. */
function sourceFiles() {
  const pkgs = fs.readdirSync(path.join(repoRoot, 'packages')).filter((p) => p !== 'editor').sort();
  return [SYNCED, ...pkgs.map((p) => `packages/${p}/SOURCE.json`).filter((f) => fs.existsSync(path.join(repoRoot, f)))].map((file) => ({ file, json: JSON.parse(read(file)) }));
}

/** The upstream sources one SOURCE.json records: the root one holds the pack and the editor. */
function entries({ file, json }) {
  const base = { file, repo: json.repo, commit: json.commit, license: json.license };
  if (file !== SYNCED) return [{ ...base, path: json.path }];
  return [{ ...base, path: json.path }, { ...base, path: json.editor?.path }];
}

const ROW = /^\| (.+?) \| (.+?) \| (.*?) \| (.+?) \|$/;
const FROM = /^`([\w.-]+\/[\w.-]+)` `([^`]+)` at (?:`([0-9a-f]{40})`|the commit in \[`SOURCE\.json`\]\(SOURCE\.json\))/;
const LINK = /\[`SOURCE\.json`\]\(([^)\s]+)\)/;
const LICENSE = /^[A-Za-z0-9.+-]+(?: (?:OR|AND) [A-Za-z0-9.+-]+)*$/;

/** THIRD-PARTY.md's table rows, each with its upstream repo, path, commit and linked SOURCE.json when it names them. */
function rows(markdown) {
  return markdown.split('\n').filter((l) => ROW.test(l) && !/^\| Code \||^\|---/.test(l)).map((line) => {
    const [, code, from, license] = line.match(ROW);
    const m = from.match(FROM);
    return { line, code, license, repo: m?.[1], path: m?.[2], commit: m?.[3] ?? null, byRef: !!m && !m[3], source: line.match(LINK)?.[1] ?? null };
  });
}

/** What disagrees between THIRD-PARTY.md and the SOURCE.json files, each with a Fix line. */
export function thirdPartyErrors(markdown, sources) {
  const errors = [];
  const all = rows(markdown);
  for (const r of all) {
    if (!LICENSE.test(r.license)) errors.push(`THIRD-PARTY.md: the row for ${r.code} names no license.\nFix: put the code's SPDX license id in its License cell.`);
    if (r.repo && !r.source && !/\bported to\b/.test(r.line)) errors.push(`THIRD-PARTY.md: the row for ${r.code} names ${r.repo} ${r.path} but links no SOURCE.json.\nFix: link the SOURCE.json that records the copy, or say it was ported if nothing was copied.`);
  }
  for (const { file, json } of sources) {
    for (const e of entries({ file, json })) {
      const what = `${file} (${e.repo} ${e.path})`;
      for (const key of ['repo', 'path', 'commit', 'license']) {
        if (typeof e[key] !== 'string' || !e[key]) errors.push(`${file}: no ${key}.\nFix: write the upstream ${key} into ${file}.`);
      }
      const hits = all.filter((r) => r.source === file && r.path === e.path);
      if (hits.length !== 1) {
        errors.push(`THIRD-PARTY.md: ${hits.length} rows for ${what}, not 1.\nFix: give it one row whose From reads \`${e.repo}\` \`${e.path}\` at ..., linking [\`SOURCE.json\`](${file}).`);
        continue;
      }
      const [r] = hits;
      if (r.repo !== e.repo) errors.push(`THIRD-PARTY.md: the row for ${what} names repo ${r.repo}.\nFix: name ${e.repo}, as ${file} does.`);
      if (r.license !== e.license) errors.push(`THIRD-PARTY.md: the row for ${what} says license ${r.license}, ${file} says ${e.license}.\nFix: make the two the same.`);
      if (file === SYNCED) {
        if (!r.byRef) errors.push(`THIRD-PARTY.md: the row for ${what} names commit ${r.commit}, which the next sync makes stale.\nFix: write "at the commit in [\`SOURCE.json\`](SOURCE.json)" instead.`);
      } else if (r.commit !== e.commit) {
        errors.push(`THIRD-PARTY.md: the row for ${what} names commit ${r.commit}, ${file} names ${e.commit}.\nFix: write the full commit ${e.commit} in the row, or put the row's commit back in ${file}.`);
      }
    }
  }
  return errors;
}

const markdown = read('THIRD-PARTY.md');
const swap = (file, edit) => sourceFiles().map((s) => (s.file === file ? { file, json: edit(structuredClone(s.json)) } : s));

test('every SOURCE.json has its THIRD-PARTY.md row, with the same repo, path, commit and license', () => {
  const sources = sourceFiles();
  for (const f of ['SOURCE.json', 'packages/code/SOURCE.json', 'packages/react/SOURCE.json']) assert.ok(sources.some((s) => s.file === f), f);
  assert.deepEqual(thirdPartyErrors(markdown, sources), []);
});

test('a commit changed in one SOURCE.json alone fails, with a Fix line', () => {
  const errors = thirdPartyErrors(markdown, swap('packages/react/SOURCE.json', (j) => ({ ...j, commit: 'f'.repeat(40) })));
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], /^THIRD-PARTY\.md: the row for packages\/react\/SOURCE\.json \(FRIKKern\/barkpark js\/packages\/react\) names commit cbd5282b\w+, packages\/react\/SOURCE\.json names f{40}\.\nFix: /);
});

test('a missing license, a SOURCE.json with no row, and a row with no license each fail, with a Fix line', () => {
  const noLicense = thirdPartyErrors(markdown, swap('packages/code/SOURCE.json', (j) => { delete j.license; return j; }));
  assert.ok(noLicense.some((e) => /^packages\/code\/SOURCE\.json: no license\.\nFix: /.test(e)), noLicense.join('\n'));
  const noRow = thirdPartyErrors(markdown, [...sourceFiles(), { file: 'packages/new/SOURCE.json', json: { repo: 'FRIKKern/barkpark', path: 'x', commit: 'a'.repeat(40), license: 'MIT' } }]);
  assert.match(noRow.join('\n'), /^THIRD-PARTY\.md: 0 rows for packages\/new\/SOURCE\.json \(FRIKKern\/barkpark x\), not 1\.\nFix: /m);
  const blank = thirdPartyErrors(markdown.replace('| npm | MIT |', '| npm |  |'), sourceFiles());
  assert.match(blank.join('\n'), /names no license\.\nFix: /);
});

// The sync writes the root SOURCE.json; run it on stand-in repos and check what it wrote against THIRD-PARTY.md.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'third party test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
fs.writeFileSync(path.join(tmp, 'gitconfig'), '');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig'), GIT_CEILING_DIRECTORIES: path.dirname(tmp), GIT_TERMINAL_PROMPT: '0' };

test("the sync's own SOURCE.json passes", () => {
  const root = pack(path.join(tmp, 'repo'));
  fs.cpSync(scripts, path.join(root, 'scripts'), { recursive: true, filter: (f) => !f.endsWith('.test.mjs') });
  editor(path.join(root, EDITOR_DIR));
  write(path.join(root, 'SOURCE.json'), JSON.stringify({ repo: BARKPARK_REPO, commit: 'a'.repeat(40), path: BARKPARK_PACK, files: hashes(root), editor: { path: BARKPARK_EDITOR, files: editorHashes(root) } }));
  const bp = path.join(tmp, 'barkpark');
  pack(path.join(bp, BARKPARK_PACK), { tag: 'b' });
  editor(path.join(bp, BARKPARK_EDITOR), { tag: 'b' });
  const git = (...args) => execFileSync('git', ['-C', bp, ...args], { stdio: 'pipe', env });
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'synthetic');
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'sync-from-barkpark.mjs'), bp], { cwd: tmp, encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const json = JSON.parse(fs.readFileSync(path.join(root, 'SOURCE.json'), 'utf8'));
  assert.equal(json.commit, git('rev-parse', 'HEAD').toString().trim());
  assert.deepEqual(Object.keys(json).sort(), ['commit', 'editor', 'files', 'license', 'path', 'repo']);
  assert.deepEqual(thirdPartyErrors(markdown, sourceFiles().map((s) => (s.file === SYNCED ? { file: SYNCED, json } : s))), []);
});
