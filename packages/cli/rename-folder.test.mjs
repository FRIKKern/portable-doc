// portable-doc rename <folder> <new folder>: every file in the folder moves to the same place under the new one
// (git mv when tracked), and links into, out of and within the folder are rewritten in one pass.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const hrefs = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks.map((b) => b.src ?? b.content?.[0]?.marks?.[0]?.href ?? b.content?.[0]?.target);
const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });

// guides/ holds three docs and an image; index.json links in, guides/start.json links out to api.json.
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rename-folder-'));
  const at = (name) => path.join(dir, name);
  const put = (name, blocks) => (fs.mkdirSync(path.dirname(at(name)), { recursive: true }), fs.writeFileSync(at(name), JSON.stringify({ title: name, blocks })));
  put('index.json', [link('./guides/start.json#intro'), link('guides/deep/more.json')]);
  put('api.json', [link('./guides/install.json')]);
  put('guides/start.json', [{ type: 'heading', level: 1, id: 'intro', text: 'Start' }, link('../api.json'), link('./install.json'), { type: 'image', src: './shot.png', alt: 'A shot' }, wiki('api')]);
  put('guides/install.json', [link('./start.json#intro'), link('./deep/more.json')]);
  put('guides/deep/more.json', [link('../start.json'), link('../../index.json')]);
  fs.writeFileSync(at('guides/shot.png'), 'png');
  const ok = git(dir, 'init', '-q').status === 0 && git(dir, 'add', '.').status === 0;
  return { dir, at, ok };
}

test('rename guides/ handbook/guides/ moves every file and rewrites links in, out and within, with no dead links', async () => {
  const { dir, at, ok } = repo();
  try {
    const r = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.deepEqual(out.files.map((f) => path.relative(dir, path.resolve(f.to))).sort(), ['handbook/guides/deep/more.json', 'handbook/guides/install.json', 'handbook/guides/shot.png', 'handbook/guides/start.json']);
    assert.equal(fs.existsSync(at('guides')), false, 'the emptied folder is gone');
    for (const f of ['start.json', 'install.json', 'deep/more.json', 'shot.png']) assert.ok(fs.existsSync(at(`handbook/guides/${f}`)), f);

    // In: from outside docs, the #fragment kept and a bare path kept bare.
    assert.deepEqual(hrefs(at('index.json')), ['./handbook/guides/start.json#intro', 'handbook/guides/deep/more.json']);
    assert.deepEqual(hrefs(at('api.json')), ['./handbook/guides/install.json']);
    // Out: the moved docs' links to files outside now climb two folders; within: unchanged, the wikilink by title too.
    assert.deepEqual(hrefs(at('handbook/guides/start.json')), [undefined, '../../api.json', './install.json', './shot.png', 'api']);
    assert.deepEqual(hrefs(at('handbook/guides/install.json')), ['./start.json#intro', './deep/more.json']);
    assert.deepEqual(hrefs(at('handbook/guides/deep/more.json')), ['../start.json', '../../../index.json']);
    const files = new Set(out.changed.map((c) => path.relative(dir, path.resolve(c.file))));
    assert.deepEqual([...files].sort(), ['api.json', 'handbook/guides/deep/more.json', 'handbook/guides/start.json', 'index.json']);

    if (ok) {
      // git mv: the moves are staged as renames, nothing left untracked.
      const status = git(dir, 'status', '--porcelain').stdout;
      assert.doesNotMatch(status, /^\?\?/m, status);
      assert.match(git(dir, 'ls-files').stdout, /^handbook\/guides\/shot\.png$/m);
    }

    const docs = ['index.json', 'api.json', 'handbook/guides/start.json', 'handbook/guides/install.json', 'handbook/guides/deep/more.json'].map(at);
    const check = await call(['links', ...docs, '--check']);
    assert.equal(check.status, 0, check.stdout + check.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename of a folder: --dry-run writes nothing, into itself and onto a file there are refused, --force overwrites', async () => {
  const { dir, at } = repo();
  try {
    const all = () => ['index.json', 'api.json', 'guides/start.json', 'guides/install.json', 'guides/deep/more.json', 'guides/shot.png'].map((f) => fs.readFileSync(at(f), 'utf8'));
    const was = all();

    const dry = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /shot\.png -> .*handbook\/guides\/shot\.png \(dry run\)\n/);
    assert.match(dry.stdout, /index\.json: \/blocks\/0: \.\/guides\/start\.json#intro -> \.\/handbook\/guides\/start\.json#intro\n/);
    assert.equal(fs.existsSync(at('handbook')), false);
    assert.deepEqual(all(), was);

    const inside = await call(['rename', at('guides'), at('guides/deep/guides'), '--root', dir]);
    assert.equal(inside.status, 2);
    assert.match(inside.stderr, /a folder cannot move into itself/);
    assert.deepEqual(all(), was);

    fs.mkdirSync(at('handbook/guides'), { recursive: true });
    fs.writeFileSync(at('handbook/guides/shot.png'), 'old');
    const onto = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir]);
    assert.equal(onto.status, 2);
    assert.match(onto.stderr, /shot\.png is there already; rename does not overwrite it without --force/);
    assert.deepEqual(all(), was);

    const forced = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.equal(fs.readFileSync(at('handbook/guides/shot.png'), 'utf8'), 'png');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
