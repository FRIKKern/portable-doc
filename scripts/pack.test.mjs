import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BARKPARK_PACK, BARKPARK_REPO, MIN_BLOCK_GOLDENS, VSCODE_SCHEMA, hashes, sha256 } from './lib/pack.mjs';
import { BARKPARK_EDITOR, EDITOR_DIR, copyEditor, editorHashes } from './lib/editor.mjs';
import { RENDERERS, editor, pack, report, stamp, syncScripts, write } from './lib/synthetic.mjs';

const scripts = path.dirname(fileURLToPath(import.meta.url));
// The sync refuses symlink ancestors, including macOS's /var alias in editor roots.
const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pack test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
fs.symlinkSync(path.join(scripts, '..', 'node_modules'), path.join(tmp, 'node_modules'), 'junction');
let n = 0;

const blocked = path.join(tmp, 'blocked');
const gitConfig = [
  ['protocol.allow', 'never'],
  ['protocol.file.allow', 'always'],
  ...['http', 'https', 'ssh', 'git'].map((p) => [`protocol.${p}.allow`, 'never']),
  [`url.${blocked}/.pushInsteadOf`, 'https://github.com/'],
  [`url.${blocked}/.pushInsteadOf`, 'git@github.com:'],
];
gitConfig.forEach(([key, value], i) => {
  process.env[`GIT_CONFIG_KEY_${i}`] = key;
  process.env[`GIT_CONFIG_VALUE_${i}`] = value;
});
fs.writeFileSync(path.join(tmp, 'gitconfig'), '');
Object.assign(process.env, {
  GIT_CONFIG_COUNT: String(gitConfig.length),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig'),
  GIT_CEILING_DIRECTORIES: path.dirname(tmp),
  GIT_TERMINAL_PROMPT: '0',
  GH_CONFIG_DIR: path.join(tmp, 'gh'),
});
for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) delete process.env[key];
process.chdir(tmp);

function source(root) {
  write(path.join(root, 'SOURCE.json'), JSON.stringify({ repo: BARKPARK_REPO, commit: 'a'.repeat(40), path: BARKPARK_PACK, files: hashes(root), editor: { path: BARKPARK_EDITOR, files: editorHashes(root) } }));
  return root;
}

function editSource(root, edit) {
  const file = path.join(root, 'SOURCE.json');
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  edit(value);
  write(file, JSON.stringify(value));
}

function editReport(root, renderer, edit) {
  const file = path.join(root, 'conformance', `${renderer}.json`);
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  edit(value);
  write(file, `${JSON.stringify(value, null, 2)}\n`);
}

const resynced = (edit) => (root) => { edit(root); source(root); };

function restampGoldens(root) {
  stamp(root);
  const packStamp = sha256(path.join(root, 'goldens/stamp.json'));
  for (const { renderer } of RENDERERS) editReport(root, renderer, (value) => { value.pack_stamp = packStamp; });
  source(root);
}

function repo(opts) {
  const root = pack(syncScripts(path.join(tmp, `repo-${n++}`)), opts);
  editor(path.join(root, EDITOR_DIR));
  return source(root);
}

function barkpark(opts) {
  const dir = path.join(tmp, `barkpark-${n++}`);
  pack(path.join(dir, BARKPARK_PACK), opts);
  editor(path.join(dir, BARKPARK_EDITOR), { tag: opts?.editorTag });
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', `synthetic ${n}`);
  return dir;
}

function node(file, args, env = process.env) {
  assert.ok(file.startsWith(tmp + path.sep), `refusing to run ${file}: outside the test dir`);
  const r = spawnSync(process.execPath, [file, ...args], { cwd: tmp, encoding: 'utf8', env });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: r.stdout + r.stderr };
}

const run = (root, script, ...args) => node(path.join(root, 'scripts', script), args);

const check = (root, ...args) => run(root, 'check-pack.mjs', ...args);

test('a whole pack written by the sync passes', () => {
  const r = check(repo());
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /pack ok: stamp [0-9a-f]{12}, 85 files, 2 conformance reports/);
});

const mutants = {
  'a golden whose bytes differ from the stamp': [(root) => write(path.join(root, 'goldens/blocks/b3.golden.json'), '{}\n'), /goldens\/blocks\/b3.golden.json: sha256 differs from the stamp/],
  'a golden listed in the stamp but gone': [(root) => fs.rmSync(path.join(root, 'goldens/locales/nb.golden.json')), /goldens\/locales\/nb.golden.json: in the stamp, missing on disk/],
  'a golden the stamp does not list': [(root) => write(path.join(root, 'goldens/blocks/extra.golden.json'), '{}\n'), /goldens\/blocks\/extra.golden.json: not in the stamp/],
  'no stamp': [(root) => fs.rmSync(path.join(root, 'goldens/stamp.json')), /goldens\/stamp.json: missing/],
  'no schema': [(root) => fs.rmSync(path.join(root, 'spec/blocks.schema.json')), /spec\/blocks.schema.json: missing/],
  'an empty pack': [(root) => fs.rmSync(path.join(root, 'goldens'), { recursive: true }), new RegExp(`goldens/blocks: 0 block goldens, need at least ${MIN_BLOCK_GOLDENS}$`, 'm')],
  'a spec edited by hand': [(root) => write(path.join(root, 'spec/blocks.schema.json'), '{}\n'), /spec\/blocks.schema.json: edited by hand/],
  'no SOURCE.json': [(root) => fs.rmSync(path.join(root, 'SOURCE.json')), /SOURCE.json: missing/],
  'a null stamp that SOURCE.json agrees with': [(root) => { write(path.join(root, 'goldens/stamp.json'), 'null\n'); source(root); }, /goldens\/stamp.json: not an object with a files object/],
  'a stamp whose files is not an object': [(root) => { write(path.join(root, 'goldens/stamp.json'), '{"files":[]}\n'); source(root); }, /goldens\/stamp.json: not an object with a files object/],
  'a stamp that is not JSON': [(root) => { write(path.join(root, 'goldens/stamp.json'), '{'); source(root); }, /goldens\/stamp.json: unreadable \(/],
  'a null SOURCE.json': [(root) => write(path.join(root, 'SOURCE.json'), 'null\n'), /SOURCE.json: not an object with a files object/],
  'a SOURCE.json whose files is not an object': [(root) => editSource(root, (s) => { s.files = 'all'; }), /SOURCE.json: not an object with a files object/],
  'a SOURCE.json with no repo': [(root) => editSource(root, (s) => { delete s.repo; }), /SOURCE.json: repo is undefined, not "FRIKKern\/barkpark"/],
  'a SOURCE.json naming another path': [(root) => editSource(root, (s) => { s.path = 'elsewhere'; }), /SOURCE.json: path is "elsewhere", not "api\/priv\/portable_doc"/],
  'a SOURCE.json commit that is not a full sha': [(root) => editSource(root, (s) => { s.commit = 'a'.repeat(12); }), /SOURCE.json: commit "aaaaaaaaaaaa" is not a full sha/],
  'a SOURCE.json commit with text before the sha': [(root) => editSource(root, (s) => { s.commit = `v${'a'.repeat(40)}`; }), /SOURCE.json: commit "va{40}" is not a full sha/],
  'a report whose pack_stamp is not the pack\'s, even when SOURCE.json agrees': [resynced((root) => editReport(root, 'text-b', (r) => { r.pack_stamp = 'c'.repeat(64); })), /conformance\/text-b.json: pack_stamp c{64} is not the sha256 of goldens\/stamp.json, [0-9a-f]{64}/],
  'a report whose pack_stamp shares only the first 12 characters with the pack\'s': [resynced((root) => editReport(root, 'text-b', (r) => { r.pack_stamp = r.pack_stamp.slice(0, 12) + (r.pack_stamp[12] === '0' ? '1' : '0') + r.pack_stamp.slice(13); })), /conformance\/text-b.json: pack_stamp [0-9a-f]{64} is not the sha256/],
  'a report whose compare is neither dom nor text': [resynced((root) => editReport(root, 'ref', (r) => { r.compare = 'pixels'; })), /conformance\/ref.json: compare is "pixels", not dom or text/],
  'a report with no row for a pack type, even when SOURCE.json agrees': [resynced((root) => editReport(root, 'ref', (r) => { r.rows = r.rows.filter((row) => row.type !== 'b7'); })), /conformance\/ref.json: no row for pack type b7/],
  'a report row that is not a pack type': [resynced((root) => editReport(root, 'ref', (r) => { r.rows.push({ type: 'gone', status: 'pass' }); })), /conformance\/ref.json: row "gone" is not a pack type/],
  'a report with two rows for one type': [resynced((root) => editReport(root, 'ref', (r) => { r.rows.push({ type: 'b3', status: 'pass' }); })), /conformance\/ref.json: b3 has more than one row/],
  'a report row with an unknown status': [resynced((root) => editReport(root, 'ref', (r) => { r.rows[4].status = 'green'; })), /conformance\/ref.json: b4 has status "green"/],
  'a report named for another renderer': [resynced((root) => editReport(root, 'text-b', (r) => { r.renderer = 'ref'; })), /conformance\/text-b.json: renderer is "ref", not "text-b"/],
  'a report that is not JSON': [resynced((root) => write(path.join(root, 'conformance/ref.json'), '{')), /conformance\/ref.json: unreadable \(/],
  'a report with no rows array': [resynced((root) => write(path.join(root, 'conformance/ref.json'), '{"rows":{}}\n')), /conformance\/ref.json: not an object with a rows array/],
  'no conformance reports at all, even when SOURCE.json agrees': [resynced((root) => fs.rmSync(path.join(root, 'conformance'), { recursive: true })), /conformance: no reports/],
  'a report edited by hand': [(root) => editReport(root, 'text-b', (r) => { r.rows[2].status = 'fail'; }), /conformance\/text-b.json: edited by hand/],
  'a conformance file the sync did not write': [(root) => write(path.join(root, 'conformance/extra.md'), 'x\n'), /conformance\/extra.md: not written by the sync/],
  'a SOURCE.json commit with text after the sha': [(root) => editSource(root, (s) => { s.commit = `${'a'.repeat(40)}v`; }), /SOURCE.json: commit "a{40}v" is not a full sha/],
};

for (const [name, [mutate, message]] of Object.entries(mutants)) {
  test(`check fails on ${name}`, () => {
    const root = repo();
    mutate(root);
    const r = check(root);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, message);
  });
}

test('only goldens/blocks/*.golden.json are pack types, and only conformance/*.json are reports', () => {
  const root = syncScripts(path.join(tmp, `extras-${n++}`));
  write(path.join(root, 'goldens/blocks/README.txt'), 'not a golden\n');
  write(path.join(root, 'goldens/blocks/b1.golden.json.orig'), '{}\n');
  write(path.join(root, 'conformance/CONFORMANCE.md'), '# notes\n');
  write(path.join(root, 'conformance/fixtures/sample.json'), '{"rows":[]}\n');
  write(path.join(root, 'conformance/ref.json.orig'), '{}\n');
  editor(path.join(pack(root), EDITOR_DIR));
  source(root);
  const r = check(root);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /, 2 conformance reports, editor 3 files\n$/);
});

for (const [name, renderers, message] of [
  ['a renderer name the heatmap cannot fit', [{ renderer: 'r'.repeat(33), compare: 'dom' }], /docs\/images\/conformance.svg: cannot be drawn: renderer names over 32 characters do not fit: r{33}/],
  ['more renderers than the heatmap can hold', Array.from({ length: 40 }, (_, i) => ({ renderer: `r${i}`, compare: 'dom' })), /docs\/images\/conformance.svg: cannot be drawn: 40 renderers need a \d+px panel/],
]) {
  test(`check fails on ${name}, even when SOURCE.json agrees`, () => {
    const r = check(repo({ renderers }));
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, message);
  });

  test(`sync refuses a Barkpark pack with ${name} and leaves the repo as it was`, () => {
    const root = repo();
    const before = hashes(root);
    const r = run(root, 'sync-from-barkpark.mjs', barkpark({ tag: 'b', renderers }));
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /nothing copied/);
    assert.match(r.out, message);
    assert.deepEqual(hashes(root), before);
  });
}

test(`check fails on fewer than ${MIN_BLOCK_GOLDENS} block goldens, even when the stamp agrees`, () => {
  const r = check(repo({ blocks: MIN_BLOCK_GOLDENS - 1 }));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, new RegExp(`goldens/blocks: ${MIN_BLOCK_GOLDENS - 1} block goldens, need at least ${MIN_BLOCK_GOLDENS}$`, 'm'));
});

test(`check passes on exactly ${MIN_BLOCK_GOLDENS} block goldens`, () => {
  const r = check(repo({ blocks: MIN_BLOCK_GOLDENS }));
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^pack ok: stamp [0-9a-f]{12}, /);
});

test('empty and malformed JSON do not count toward the block golden minimum', () => {
  const root = repo();
  for (let i = 1; i < 79; i++) write(path.join(root, `goldens/blocks/b${i}.golden.json`), '');
  write(path.join(root, 'goldens/blocks/b79.golden.json'), '{');
  restampGoldens(root);
  const r = check(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, new RegExp(`goldens/blocks: 1 block goldens, need at least ${MIN_BLOCK_GOLDENS}$`, 'm'));
  assert.match(r.out, /goldens\/blocks\/b1\.golden\.json: invalid JSON/);
  assert.match(r.out, /goldens\/blocks\/b79\.golden\.json: invalid JSON/);
});

for (const json of ['null', '{}', '[]', '""']) {
  test(`80 block goldens containing ${json} fail even when the pack records agree`, () => {
    const root = repo();
    for (let i = 0; i < 80; i++) write(path.join(root, `goldens/blocks/b${i}.golden.json`), `${json}\n`);
    restampGoldens(root);
    const r = check(root);
    assert.equal(r.code, 1, r.out);
    const lines = r.out.trim().split('\n');
    assert.equal(lines.pop(), `goldens/blocks: 0 block goldens, need at least ${MIN_BLOCK_GOLDENS}`);
    assert.equal(lines.length, 80, r.out);
    assert.ok(lines.every((line) => /^goldens\/blocks\/b\d+\.golden\.json: invalid block golden/.test(line)), r.out);
  });
}

test('each required block golden field must be present', () => {
  const root = repo({ blocks: MIN_BLOCK_GOLDENS });
  const fields = ['type', 'input', 'expectedHtml', 'shape'];
  for (const [i, field] of fields.entries()) {
    const file = path.join(root, `goldens/blocks/b${i}.golden.json`);
    const golden = JSON.parse(fs.readFileSync(file, 'utf8'));
    delete golden[field];
    write(file, `${JSON.stringify(golden)}\n`);
  }
  restampGoldens(root);
  const r = check(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, new RegExp(`goldens/blocks: ${MIN_BLOCK_GOLDENS - fields.length} block goldens, need at least ${MIN_BLOCK_GOLDENS}$`, 'm'));
  for (const i of fields.keys()) assert.match(r.out, new RegExp(`goldens/blocks/b${i}\\.golden\\.json: invalid block golden`));
});

test('--against passes when the pack matches Barkpark and fails when Barkpark moved', () => {
  const root = repo();
  assert.match(check(root, '--against', barkpark()).out, /^pack ok: stamp [0-9a-f]{12}, 85 files, 2 conformance reports, editor 3 files, same as Barkpark\n$/);
  const r = check(root, '--against', barkpark({ tag: 'b', blocks: 81 }));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /goldens\/blocks\/b3.golden.json: stale, changed in Barkpark/);
  assert.match(r.out, /goldens\/blocks\/b80.golden.json: stale, added in Barkpark/);
});

test('--against fails when the Barkpark path holds no pack', () => {
  const r = check(repo(), '--against', path.join(tmp, 'nowhere'));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /stale, removed in Barkpark/);
});

test('--against with an empty path fails instead of omitting the comparison', () => {
  const r = check(repo(), '--against=');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /--against needs a Barkpark directory/);
});

test('the stamp may name only files under goldens', () => {
  const root = repo();
  const file = path.join(root, 'goldens/stamp.json');
  const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
  entry.files['../spec/blocks.schema.json'] = sha256(path.join(root, 'spec/blocks.schema.json'));
  write(file, JSON.stringify(entry));
  for (const renderer of ['ref', 'text-b']) editReport(root, renderer, (value) => { value.pack_stamp = sha256(file); });
  source(root);
  const r = check(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /stamp.*invalid path.*\.\.\/spec\/blocks\.schema\.json/);
});

test('other files under blocks cannot stand in for block goldens', () => {
  const root = repo({ blocks: 1 });
  for (let i = 0; i < MIN_BLOCK_GOLDENS; i++) write(path.join(root, `goldens/blocks/note-${i}.txt`), 'synthetic\n');
  stamp(root);
  for (const renderer of RENDERERS) report(root, renderer, ['b0'], () => ({ status: 'pass' }));
  source(root);
  const r = check(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, new RegExp(`goldens/blocks: 1 block goldens, need at least ${MIN_BLOCK_GOLDENS}$`, 'm'));
});

test('a synced directory replaced with a symlink fails even when the bytes match', () => {
  const root = repo();
  const goldens = path.join(root, 'goldens');
  const elsewhere = path.join(tmp, `goldens-${n++}`);
  fs.renameSync(goldens, elsewhere);
  fs.symlinkSync(elsewhere, goldens, 'junction');
  const r = check(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /goldens: a symlink/);
});

test('sync copies Barkpark, records the commit, and names old and new stamp', () => {
  const root = repo();
  const bp = barkpark({ tag: 'b', blocks: 81, locale: false });
  const commit = execFileSync('git', ['-C', bp, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const oldStamp = sha256(path.join(root, 'goldens/stamp.json')).slice(0, 12);
  const r = run(root, 'sync-from-barkpark.mjs', bp, '--pr-body', '-');
  assert.equal(r.code, 0, r.out);
  const newStamp = sha256(path.join(root, 'goldens/stamp.json')).slice(0, 12);
  assert.notEqual(newStamp, oldStamp);
  assert.equal(r.stderr.trim(), `Sync from Barkpark ${commit.slice(0, 12)}: stamp ${oldStamp} → ${newStamp}`);
  assert.deepEqual(hashes(root), hashes(path.join(bp, BARKPARK_PACK)));
  assert.ok('conformance/ref.json' in JSON.parse(fs.readFileSync(path.join(root, 'SOURCE.json'), 'utf8')).files);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'SOURCE.json'), 'utf8')).commit, commit);
  const text = r.stdout;
  assert.ok(text.startsWith('| | |\n'));
  assert.match(text, new RegExp(`Old stamp \\| \`${oldStamp}\``));
  assert.match(text, new RegExp(`New stamp \\| \`${newStamp}\``));
  assert.match(text, /### Added\n- `goldens\/blocks\/b80.golden.json`\n- `examples\/vscode\/portable-doc.schema.json`\n\n### Changed/);
  assert.match(text, /### Changed\n(- .*\n)*- `spec\/blocks.schema.json`/);
  assert.match(text, /### Removed\n- `goldens\/locales\/nb.golden.json`\n/);
  assert.equal(fs.existsSync(path.join(root, 'goldens/locales/nb.golden.json')), false);
  assert.equal(check(root, '--against', bp).code, 0);
});

// Z9. Run the full sync CLI on different synthetic packs. A second read of
// the third editor file used to fail after all three pack directories changed.
// Count source reads and destination writes, then independently run check-pack.
// This covers source I/O, not a destination failure during replacement.
for (const [file, failAt] of [
  ['api/assets/paper-editor/src/index.js', 2],
  ['api/assets/paper-editor/src/index.js', 1],
  ['api/priv/portable_doc/spec/extra.txt', 1],
  ['api/priv/portable_doc/goldens/locales/nb.golden.json', 1],
  ['api/priv/portable_doc/conformance/extra.txt', 1],
]) {
  test(`Z9 full sync with a read fault at ${file} on pass ${failAt}`, { timeout: 10000 }, () => {
    const root = repo();
    const bp = barkpark({ tag: 'b', editorTag: 'b' });
    if (file.endsWith('.txt')) write(path.join(bp, file), 'extra');
    const state = () => ({
      pack: hashes(root), editor: editorHashes(root), source: sha256(path.join(root, 'SOURCE.json')),
      schema: fs.existsSync(path.join(root, VSCODE_SCHEMA)),
    });
    const before = state();
    const hook = `
      import fs from 'node:fs';
      let reads = 0, writes = 0;
      const read = fs.readFileSync;
      fs.readFileSync = (name, ...args) => {
        if (name === ${JSON.stringify(path.join(bp, file))} && ++reads === ${failAt}) {
          throw Object.assign(new Error('injected read error ' + name), { code: 'EIO' });
        }
        return read(name, ...args);
      };
      for (const method of ['rmSync', 'mkdirSync', 'cpSync', 'copyFileSync', 'writeFileSync']) {
        const original = fs[method];
        fs[method] = (...args) => { writes++; return original(...args); };
      }
      process.on('exit', () => console.error('reads', reads, 'writes', writes));
    `;
    const r = node(path.join(root, 'scripts/sync-from-barkpark.mjs'), [bp], {
      ...process.env, NODE_OPTIONS: '--import=data:text/javascript,' + encodeURIComponent(hook),
    });
    if (failAt === 1) {
      assert.equal(r.code, 1, r.out);
      assert.ok(r.out.includes(file), r.out);
      assert.match(r.out, /reads 1 writes 0/);
      assert.deepEqual(state(), before);
    } else {
      // Pass two must never happen. The first read supplies the complete sync.
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /reads 1 writes [1-9]/);
      assert.deepEqual(hashes(root), hashes(path.join(bp, BARKPARK_PACK)));
      assert.equal(fs.readFileSync(path.join(root, 'packages/editor/src/index.js'), 'utf8'), "export const tag = 'b';\n");
    }
    const checked = check(root);
    assert.equal(checked.code, 0, checked.out);
  });
}

// Z9. A failed parent lookup must never turn packages/ into an install target.
for (const fault of ['false exists', 'lstat error', 'symlink']) {
  test(`Z9 refuses an unsafe packages parent before staging (${fault})`, { timeout: 5000 }, () => {
    const root = repo();
    const bp = barkpark({ tag: 'b', editorTag: 'b' });
    const parent = path.join(fs.realpathSync(root), 'packages');
    write(path.join(parent, 'react', 'keep.js'), 'unrelated');
    if (fault === 'symlink') {
      const other = path.join(tmp, `outside-${n++}`);
      fs.renameSync(parent, other);
      fs.symlinkSync(other, parent, 'dir');
    }
    const state = () => ({
      pack: hashes(root), source: sha256(path.join(root, 'SOURCE.json')),
      files: fs.readdirSync(parent, { recursive: true }).sort().map((name) => {
        const file = path.join(parent, name);
        return [name, fs.statSync(file).isFile() ? sha256(file) : null];
      }),
    });
    const before = state();
    const hook = `
      import fs from 'node:fs';
      const parent = ${JSON.stringify(parent)}, fault = ${JSON.stringify(fault)};
      let writes = 0;
      for (const method of ['mkdtempSync', 'mkdirSync', 'renameSync', 'writeFileSync', 'rmSync']) {
        const original = fs[method];
        fs[method] = (...args) => { writes++; return original(...args); };
      }
      const exists = fs.existsSync, stat = fs.lstatSync;
      fs.existsSync = p => p === parent && fault === 'false exists' ? false : exists(p);
      fs.lstatSync = (p, ...args) => {
        if (p === parent && fault === 'lstat error') throw Object.assign(new Error('EIO ' + p), { code: 'EIO' });
        return stat(p, ...args);
      };
      process.on('exit', () => console.error('writes', writes));
    `;
    const r = node(path.join(root, 'scripts/sync-from-barkpark.mjs'), [bp], {
      ...process.env, NODE_OPTIONS: '--import=data:text/javascript,' + encodeURIComponent(hook),
    });
    assert.deepEqual(state(), before);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /packages/);
    assert.match(r.out, /writes 0\b/);
  });
}

for (const committed of [false, true]) {
  test(`Z9 reports cleanup failure separately (committed=${committed})`, { timeout: 5000 }, () => {
    const root = repo();
    const bp = barkpark({ tag: 'b', editorTag: 'b' });
    const original = sha256(path.join(root, 'SOURCE.json'));
    const hook = `
      import fs from 'node:fs';
      const write = fs.writeFileSync;
      fs.writeFileSync = (file, ...args) => {
        if (!${committed} && file.endsWith('/SOURCE.json')) throw new Error('original ENOSPC');
        return write(file, ...args);
      };
      fs.rmSync = () => { throw new Error('cleanup EACCES'); };
    `;
    const r = node(path.join(root, 'scripts/sync-from-barkpark.mjs'), [bp], {
      ...process.env, NODE_OPTIONS: '--import=data:text/javascript,' + encodeURIComponent(hook),
    });
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`cleanup failed (installation ${committed ? 'committed' : 'not committed'})`), r.out);
    assert.match(r.out, /cleanup EACCES/);
    if (!committed) assert.match(r.out, /Error: original ENOSPC/);
    assert.equal(sha256(path.join(root, 'SOURCE.json')) !== original, committed);
    assert.equal(fs.readdirSync(root).filter((name) => name.startsWith('.sync-')).length, 1);
    const verified = check(root);
    assert.equal(verified.code, 0, verified.out);
  });
}

test('Z9 workflow invocation without --pr-body prints only the title', { timeout: 5000 }, () => {
  const root = repo();
  const bp = barkpark({ tag: 'b' });
  const before = sha256(path.join(root, 'SOURCE.json'));
  const repeated = run(root, 'sync-from-barkpark.mjs', bp, '--pr-body', 'other.md', '--pr-body', '-');
  assert.equal(repeated.code, 2);
  assert.equal(sha256(path.join(root, 'SOURCE.json')), before);
  const result = run(root, 'sync-from-barkpark.mjs', bp);
  assert.equal(result.code, 0, result.out);
  assert.match(result.stdout, /^Sync from Barkpark [0-9a-f]{12}: stamp [0-9a-f]{12} → [0-9a-f]{12}\n$/);
  assert.equal(result.stderr, '');
  assert.equal(check(root, '--against', bp).code, 0);
});

// A report path must be refused before staging, independent of filesystem
// case folding, Git pathspec settings, or a parent changing after preflight.
for (const [file, kind] of [
  ['ſPEC.md', 'Unicode alias'], ['README.md', 'literal Git pathspecs'],
  ['reports/body.md', 'parent swap'], ['packages/cli/out/../keep.js', 'traversal'],
  ['.git/report', 'Git metadata'], [VSCODE_SCHEMA, 'schema'], ['new.md', 'new file'],
]) {
  test('Z9 refuses report paths before staging: ' + kind, { timeout: 5000 }, () => {
    const root = repo();
    const bp = barkpark({ tag: 'b', editorTag: 'b' });
    const parent = path.join(root, 'reports');
    const outside = path.join(tmp, `outside-${n++}`);
    fs.mkdirSync(parent);
    fs.mkdirSync(outside);
    for (const file of ['SPEC.md', 'README.md']) write(path.join(root, file), 'tracked');
    execFileSync('git', ['init', '-q', root]);
    execFileSync('git', ['-C', root, 'add', 'SPEC.md', 'README.md']);
    const before = sha256(path.join(root, 'SOURCE.json'));
    const hook = `
      import fs from 'node:fs';
      const start = fs.mkdtempSync;
      fs.mkdtempSync = (...args) => {
        const parent = ${JSON.stringify(parent)};
        fs.renameSync(parent, parent + '-old');
        fs.symlinkSync(${JSON.stringify(outside)}, parent, 'dir');
        return start(...args);
      };
    `;
    const body = root + '/' + file;
    const result = node(path.join(root, 'scripts/sync-from-barkpark.mjs'), [bp, '--pr-body', body], {
      ...process.env,
      ...(kind === 'literal Git pathspecs' ? { GIT_LITERAL_PATHSPECS: '1' } : {}),
      ...(kind === 'parent swap' ? { NODE_OPTIONS: '--import=data:text/javascript,' + encodeURIComponent(hook) } : {}),
    });
    assert.equal(result.code, 2, body + ': ' + result.out);
    assert.match(result.stderr, /--pr-body -/);
    assert.equal(result.stdout, '');
    assert.equal(sha256(path.join(root, 'SOURCE.json')), before);
    assert.ok(fs.lstatSync(parent).isDirectory(), 'refused before the parent swap');
    assert.deepEqual(fs.readdirSync(outside), []);
    for (const name of ['SPEC.md', 'README.md']) assert.equal(fs.readFileSync(path.join(root, name), 'utf8'), 'tracked');
    assert.equal(check(root).code, 0);
  });
}

test('Z9 copyEditor refuses a symlinked destination root', { timeout: 5000 }, () => {
  const root = repo();
  const alias = path.join(tmp, `alias-${n++}`);
  fs.symlinkSync(root, alias, 'dir');
  const before = editorHashes(root);
  const bp = barkpark({ editorTag: 'b' });
  assert.throws(() => copyEditor(bp, alias), /unsafe sync path/);
  const sourceAlias = path.join(tmp, `bp-alias-${n++}`);
  fs.symlinkSync(bp, sourceAlias, 'dir');
  assert.throws(() => copyEditor(sourceAlias, root), /unsafe sync path/);
  assert.deepEqual(editorHashes(root), before);
});

// Z9. Fail a real sync with different old and incoming bytes. A write may
// leave a partial file, and a rename may fail after earlier swaps. Compare
// the whole synthetic tree, including empty directories and unrelated files.
test('Z9 ENOSPC leaves all original sync outputs and no staging debris', { timeout: 20000 }, () => {
  const root = repo();
  const bp = barkpark({ tag: 'b', editorTag: 'b' });
  write(path.join(root, 'body.md'), 'previous report');
  write(path.join(root, VSCODE_SCHEMA), '{}');
  write(path.join(root, '.sync-keep', 'mine'), 'unrelated');
  const state = (root) => fs.readdirSync(root, { recursive: true }).sort().map((file) => {
    const at = path.join(root, file);
    return [file, fs.statSync(at).isFile() ? sha256(at) : null];
  });
  const before = state(root);
  for (const [method, suffix] of [
    ['writeFileSync', 'blocks.schema.json'], ['writeFileSync', 'b40.golden.json'],
    ['writeFileSync', 'ref.json'], ['writeFileSync', 'index.js'],
    ['writeFileSync', 'portable-doc.schema.json'],
    ['writeFileSync', 'SOURCE.json'], ['renameSync', 'spec'], ['renameSync', 'packages/editor'],
    ['renameSync', 'examples/vscode/portable-doc.schema.json'], ['renameSync', 'SOURCE.json'],
  ]) {
    const hook = `
      import fs from 'node:fs';
      const method = ${JSON.stringify(method)}, original = fs[method];
      let hit = false;
      fs[method] = (...args) => {
        const target = method === 'renameSync' ? args[1] : args[0];
        if (!hit && (method === 'renameSync' ? target === ${JSON.stringify(path.join(fs.realpathSync(root), suffix))}
            : target.endsWith(${JSON.stringify('/' + suffix)}))) {
          hit = true;
          if (method === 'writeFileSync') original(target, 'partial');
          throw Object.assign(new Error('injected ENOSPC at ' + target), { code: 'ENOSPC' });
        }
        return original(...args);
      };
    `;
    const r = node(path.join(root, 'scripts/sync-from-barkpark.mjs'), [bp, '--pr-body', '-'], {
      ...process.env, NODE_OPTIONS: '--import=data:text/javascript,' + encodeURIComponent(hook),
    });
    assert.equal(r.code, 1, method + ' ' + suffix + ': ' + r.out);
    assert.match(r.out, /injected ENOSPC at/);
    assert.equal(r.stdout, '', 'no report before commit');
    assert.deepEqual(state(root), before, method + ' ' + suffix);
    const verified = check(root);
    assert.equal(verified.code, 0, verified.out);
  }

  // A first sync has no backups. Unwind new trees too, including examples/.
  const empty = syncScripts(path.join(tmp, `first-${n++}`));
  const initial = state(empty);
  const hook = `
    import fs from 'node:fs';
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (to.endsWith('/SOURCE.json')) throw new Error('ENOSPC installing first stamp');
      return rename(from, to);
    };
  `;
  const r = node(path.join(empty, 'scripts/sync-from-barkpark.mjs'), [bp], {
    ...process.env, NODE_OPTIONS: '--import=data:text/javascript,' + encodeURIComponent(hook),
  });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /ENOSPC installing first stamp/);
  assert.deepEqual(state(empty), initial);
});

test('sync refuses a broken Barkpark pack and leaves the repo as it was', () => {
  const root = repo();
  const bp = barkpark({ tag: 'b' });
  fs.rmSync(path.join(bp, BARKPARK_PACK, 'spec/blocks.schema.json'));
  const before = hashes(root);
  const r = run(root, 'sync-from-barkpark.mjs', bp);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /nothing copied/);
  assert.deepEqual(hashes(root), before);
});

test('sync refreshes the VS Code schema from the incoming block schema and leaves it alone on repeat', () => {
  const root = repo();
  const bp = barkpark({ spec: { $comment: 'source', definitions: { inline: { type: 'string' } }, items: { $ref: '#' } } });
  const file = path.join(root, VSCODE_SCHEMA);
  write(file, '{}\n');
  const runSync = () => run(root, 'sync-from-barkpark.mjs', bp, '--pr-body', '-');
  const first = runSync();
  assert.equal(first.code, 0, first.out);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).definitions, {
    inline: { type: 'string' },
    block: { items: { $ref: '#/definitions/block' } },
  });
  assert.ok(first.stdout.includes(`- \`${VSCODE_SCHEMA}\`\n`));
  const oldTime = new Date('2020-01-01T00:00:00Z');
  fs.utimesSync(file, oldTime, oldTime);
  const second = runSync();
  assert.equal(second.code, 0, second.out);
  assert.equal(fs.statSync(file).mtimeMs, oldTime.getTime());
  assert.match(second.stdout, /### Changed\n- none/);
});

test('sync refuses a Barkpark pack whose reports are stale or short, and leaves the repo as it was', () => {
  const root = repo();
  const bp = barkpark({ tag: 'b' });
  const packRoot = path.join(bp, BARKPARK_PACK);
  editReport(packRoot, 'text-b', (r) => { r.pack_stamp = 'c'.repeat(64); r.rows.pop(); });
  const before = hashes(root);
  const r = run(root, 'sync-from-barkpark.mjs', bp);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /nothing copied/);
  assert.match(r.out, /conformance\/text-b.json: pack_stamp c{64} is not/);
  assert.match(r.out, /conformance\/text-b.json: no row for pack type b79/);
  assert.deepEqual(hashes(root), before);
});

test('a first sync into an empty repo says none for what did not change', () => {
  const root = syncScripts(path.join(tmp, `empty-${n++}`));
  const r = run(root, 'sync-from-barkpark.mjs', barkpark(), '--pr-body', '-');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /: stamp none → [0-9a-f]{12}\n$/);
  assert.match(r.stdout, /### Added\n(- `.+`\n){89}\n### Changed\n- none\n\n### Removed\n- none\n$/);
  assert.equal(check(root).code, 0);
});

// check-docs compares the README timeline with origin/main's, so its repo needs a commit and that ref.
function asMain(root) {
  for (const args of [['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'docs'], ['update-ref', 'refs/remotes/origin/main', 'HEAD']]) execFileSync('git', ['-C', root, ...args]);
}

test('every test runs its scripts from a path with a space, and check-docs finds its repo root there too', () => {
  assert.match(tmp, / /);
  const root = repo();
  write(path.join(root, 'README.md'), '# synthetic\n<!-- timeline:start -->\n<!-- timeline:end -->\n');
  execFileSync('git', ['init', '-q', root]);
  fs.copyFileSync(path.join(scripts, 'check-docs.mjs'), path.join(root, 'scripts/check-docs.mjs'));
  asMain(root);
  const r = run(root, 'check-docs.mjs');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /docs ok: 1 files, README 3 lines/);
});

function ghStub() {
  const dir = path.join(tmp, `gh-${n++}`);
  const gh = path.join(dir, 'bin', 'gh');
  write(gh, `#!/bin/sh
echo "$*" >> "${dir}/log"
case "$1 $2" in
  "pr list") cat "${dir}/open" 2>/dev/null || true ;;
  "pr create") echo 7 > "${dir}/open"; echo https://example.test/pull/7 ;;
  "pr edit") echo "https://example.test/pull/$3" ;;
  "pr merge")
    left=$(cat "${dir}/merge-failures" 2>/dev/null || echo 0)
    if [ "$left" -gt 0 ]; then
      echo $((left - 1)) > "${dir}/merge-failures"
      [ -f "${dir}/cleanup-only" ] && touch "${dir}/merged"
      exit 1
    fi
    [ -f "${dir}/never-merged" ] || touch "${dir}/merged" ;;
  "pr view") if [ -f "${dir}/merged" ]; then echo MERGED; else echo OPEN; fi ;;
esac
`);
  fs.chmodSync(gh, 0o755);
  return {
    env: { ...process.env, SYNC_PR_WAIT_MS: '1', PATH: `${path.dirname(gh)}${path.delimiter}${process.env.PATH}` },
    log: () => (fs.existsSync(`${dir}/log`) ? fs.readFileSync(`${dir}/log`, 'utf8') : ''),
    close: () => fs.rmSync(`${dir}/open`),
    neverMerge: () => fs.writeFileSync(`${dir}/never-merged`, ''),
    failMerge: (times, { cleanupOnly = false } = {}) => {
      fs.writeFileSync(`${dir}/merge-failures`, `${times}\n`);
      if (cleanupOnly) fs.writeFileSync(`${dir}/cleanup-only`, '');
    },
  };
}

function clone() {
  const remote = path.join(tmp, `remote-${n++}.git`);
  execFileSync('git', ['init', '-q', '--bare', remote]);
  const work = repo();
  const git = (...args) => execFileSync('git', ['-C', work, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 't');
  git('config', 'user.email', 't@example.com');
  git('add', '.');
  git('commit', '-qm', 'main');
  git('remote', 'add', 'origin', remote);
  git('push', '-q', 'origin', 'main');
  const head = () => execFileSync('git', ['-C', remote, 'rev-parse', 'refs/heads/sync/barkpark'], { encoding: 'utf8' }).trim();
  return { work, git, head };
}

function workflowRun(c, bp, gh, flags = []) {
  c.git('switch', '-q', '-f', 'main');
  c.git('clean', '-fdq');
  const title = path.join(tmp, `title-${n++}`);
  const body = path.join(tmp, `body-${n++}.md`);
  const sync = run(c.work, 'sync-from-barkpark.mjs', bp, '--pr-body', '-');
  assert.equal(sync.code, 0, sync.out);
  fs.writeFileSync(title, sync.stderr);
  fs.writeFileSync(body, sync.stdout);
  return { title: sync.stderr.trim(), ...node(path.join(c.work, 'scripts/sync-pr.mjs'), [...flags, title, body], gh.env) };
}

test('sync-pr opens one PR on main, and pushes and updates it on every run, so the merged commit is the one just checked', () => {
  const c = clone();
  const gh = ghStub();
  const first = workflowRun(c, barkpark({ tag: 'b' }), gh);
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /opened https:\/\/example.test\/pull\/7: Sync from Barkpark/);
  assert.match(gh.log(), /^pr create --head sync\/barkpark --base main --title Sync from Barkpark /m);
  const pushed = c.head();
  assert.equal(c.git('show', `${pushed}:${VSCODE_SCHEMA}`), fs.readFileSync(path.join(c.work, VSCODE_SCHEMA), 'utf8').trim());

  const same = workflowRun(c, barkpark({ tag: 'b' }), gh);
  assert.equal(same.code, 0, same.out);
  assert.notEqual(same.title, first.title);
  assert.match(same.out, /updated https:\/\/example.test\/pull\/7/);
  assert.notEqual(c.head(), pushed);
  assert.equal(gh.log().match(/^pr edit 7 /gm).length, 1);

  const moved = workflowRun(c, barkpark({ tag: 'c' }), gh);
  assert.equal(moved.code, 0, moved.out);
  assert.match(moved.out, /updated https:\/\/example.test\/pull\/7: Sync from Barkpark/);
  assert.notEqual(c.head(), pushed);
  assert.match(gh.log(), /^pr edit 7 --title Sync from Barkpark /m);
  assert.equal(gh.log().match(/^pr create/gm).length, 1);
  assert.doesNotMatch(gh.log(), /^pr merge/m);
});

test('sync-pr asks gh for open PRs from this repo only, so a fork branch named sync/barkpark is never taken for the sync PR', () => {
  const c = clone();
  const gh = ghStub();
  assert.equal(workflowRun(c, barkpark({ tag: 'b' }), gh).code, 0);
  assert.ok(gh.log().includes('pr list --head sync/barkpark --base main --state open --json number,isCrossRepository --jq .[] | select(.isCrossRepository | not) | .number\n'), gh.log());
});

test('sync-pr --merge merges by number at the head it pushed, then confirms the PR is merged', () => {
  const c = clone();
  const gh = ghStub();
  const r = workflowRun(c, barkpark({ tag: 'b' }), gh, ['--merge']);
  assert.equal(r.code, 0, r.out);
  assert.match(gh.log(), new RegExp(`^pr merge 7 --squash --delete-branch --match-head-commit ${c.head()}$`, 'm'));
  assert.match(gh.log(), /^pr view 7 --json state --jq \.state$/m);
  assert.match(r.out, new RegExp(`merged #7 at ${c.head()}`));
});

test('sync-pr --merge tries again when GitHub refuses, and counts a merge whose cleanup failed as merged', () => {
  for (const [times, opts, calls] of [[2, {}, 3], [1, { cleanupOnly: true }, 1]]) {
    const c = clone();
    const gh = ghStub();
    gh.failMerge(times, opts);
    const r = workflowRun(c, barkpark({ tag: 'b' }), gh, ['--merge']);
    assert.equal(r.code, 0, r.out);
    assert.equal(gh.log().match(/^pr merge/gm).length, calls);
  }
});

test('sync-pr --merge fails the run when the PR never merges, even though gh ran', () => {
  const c = clone();
  const gh = ghStub();
  gh.failMerge(99);
  const r = workflowRun(c, barkpark({ tag: 'b' }), gh, ['--merge']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /sync-pr: #7 is not merged after 5 tries/);
  assert.equal(gh.log().match(/^pr merge/gm).length, 5);
});

test('sync-pr --merge fails the run when gh exits 0 on a PR that stayed open', () => {
  const c = clone();
  const gh = ghStub();
  gh.neverMerge();
  const r = workflowRun(c, barkpark({ tag: 'b' }), gh, ['--merge']);
  assert.equal(r.code, 1, r.out);
  assert.equal(gh.log().match(/^pr merge/gm).length, 5);
});

test('the tests run with no credentials, no gh token, git confined to the test dir, and GitHub push URLs sent to a blocked dir', () => {
  assert.equal(process.cwd(), fs.realpathSync(tmp));
  assert.equal(process.env.GH_TOKEN, undefined);
  assert.equal(process.env.GITHUB_TOKEN, undefined);
  const c = clone();
  assert.equal(spawnSync('git', ['-C', c.work, 'config', '--get', 'credential.helper']).status, 1);
  for (const [url, pushUrl] of [['https://github.com/FRIKKern/portable-doc', `${blocked}/FRIKKern/portable-doc`], ['git@github.com:FRIKKern/portable-doc.git', `${blocked}/FRIKKern/portable-doc.git`]]) {
    c.git('remote', 'set-url', 'origin', url);
    assert.equal(c.git('remote', 'get-url', '--push', 'origin'), pushUrl);
  }
  const loose = path.join(tmp, `loose-${n++}`);
  fs.mkdirSync(loose);
  assert.notEqual(spawnSync('git', ['-C', loose, 'rev-parse', '--show-toplevel']).status, 0);
});

test('nothing the tests run can push to a network remote: git refuses https and ssh before it connects', () => {
  const c = clone();
  for (const [url, transport] of [['https://example.invalid/portable-doc.git', 'https'], ['git@example.invalid:portable-doc.git', 'ssh']]) {
    c.git('remote', 'set-url', 'origin', url);
    const r = spawnSync('git', ['-C', c.work, 'push', 'origin', 'HEAD:refs/heads/sync/barkpark'], { encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, new RegExp(`transport '${transport}' not allowed`));
  }
});

test('the test harness refuses to run a script that lives outside the test dir', () => {
  assert.throws(() => node(path.join(scripts, 'check-pack.mjs'), []), /refusing to run .*: outside the test dir/);
});

function prFiles(c) {
  const title = path.join(tmp, `title-${n++}`);
  const body = path.join(tmp, `body-${n++}.md`);
  fs.writeFileSync(title, 'Sync from Barkpark test\n');
  fs.writeFileSync(body, 'body\n');
  return [title, body];
}

test('sync-pr refuses to run, and touches nothing, when its root is not the top of a git repo', () => {
  const c = clone();
  const nested = syncScripts(path.join(c.work, 'nested'));
  const inside = node(path.join(nested, 'scripts/sync-pr.mjs'), prFiles(c), ghStub().env);
  assert.equal(inside.code, 1, inside.out);
  assert.match(inside.out, /nested\/ is not the top of a git repo \(git says .*repo-\d+\); nothing done/);
  assert.equal(c.git('branch', '--show-current'), 'main');
  assert.equal(c.git('rev-list', '--count', 'HEAD'), '1');
  const loose = node(path.join(repo(), 'scripts/sync-pr.mjs'), prFiles(c), ghStub().env);
  assert.equal(loose.code, 1, loose.out);
  assert.match(loose.out, /is not the top of a git repo \(git says no repo\); nothing done/);
});

for (const [name, opts] of [['a spec-only', { tag: 'b', specTag: 's' }], ['a goldens-only', { tag: 'g', specTag: 'b' }], ['a conformance-only', { tag: 'b', status: (renderer, type) => ({ status: type === 'b5' ? 'fail' : 'pass' }) }], ['an editor-only', { tag: 'b', editorTag: 'e' }]]) {
  test(`sync-pr pushes and edits the open PR on ${name} change`, () => {
    const c = clone();
    const gh = ghStub();
    assert.equal(workflowRun(c, barkpark({ tag: 'b' }), gh).code, 0);
    const pushed = c.head();
    const r = workflowRun(c, barkpark(opts), gh);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /updated https:\/\/example.test\/pull\/7/);
    assert.notEqual(c.head(), pushed);
    assert.match(gh.log(), /^pr edit 7 /m);
    assert.equal(c.git('status', '--porcelain'), '', 'the sync commit holds everything the sync wrote');
  });
}

test('sync-pr opens a new PR when the old one was closed, even if its branch carries the pack', () => {
  const c = clone();
  const gh = ghStub();
  assert.equal(workflowRun(c, barkpark({ tag: 'b' }), gh).code, 0);
  gh.close();
  const r = workflowRun(c, barkpark({ tag: 'b' }), gh);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /opened https:\/\/example.test\/pull\/7/);
  assert.equal(gh.log().match(/^pr create/gm).length, 2);
});
