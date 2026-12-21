import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The README timeline rule in check-docs, on small git repos with an origin/main ref.
const scripts = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check docs test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
fs.symlinkSync(path.join(scripts, '..', 'node_modules'), path.join(tmp, 'node_modules'), 'junction');
fs.writeFileSync(path.join(tmp, 'gitconfig'), '[user]\n\tname = t\n\temail = t@example.invalid\n[init]\n\tdefaultBranch = main\n');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig'), GIT_CEILING_DIRECTORIES: path.dirname(tmp), GIT_TERMINAL_PROMPT: '0' };
// A pull request run in Actions sets these for its own head branch (routine/<date> on the day's batch); the
// tests name the branch themselves.
delete env.GITHUB_HEAD_REF;
delete env.GITHUB_EVENT_PATH;
let n = 0;

const readme = (timeline, intro = 'A doc format.') => `# synthetic\n\n${intro}\n\n<!-- timeline:start -->\n- **Today** · ${timeline}\n<!-- timeline:end -->\n`;
const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { env, encoding: 'utf8' });
const commit = (root, message) => git(root, 'commit', '-qam', message);
const setReadme = (root, text) => fs.writeFileSync(path.join(root, 'README.md'), text);
const checkDocs = (root, ...args) => {
  const extra = typeof args.at(-1) === 'object' ? args.pop() : {};
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'check-docs.mjs'), ...args], { cwd: root, env: { ...env, ...extra }, encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
};

/** A repo on main with origin/main at its one commit, and a branch "feat" checked out from it. */
function repo() {
  const root = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(scripts, 'check-docs.mjs'), path.join(root, 'scripts', 'check-docs.mjs'));
  setReadme(root, readme('1 change'));
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  commit(root, 'base');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'checkout', '-qb', 'feat');
  return root;
}

const RULE = /README\.md: the timeline block differs from origin\/main at [0-9a-f]{12}; the README timeline block is written only by the housekeeping job, on the day's routine\/<date> batch branch/;

test('Markdown links understand escaped destinations, titles, queries and fragments', () => {
  const root = repo();
  fs.writeFileSync(path.join(root, 'a (b)#c.md'), '# Target\n');
  setReadme(root, readme('1 change', '[guide](<a (b)%23c.md?raw=1#target> "Title")\n\n[again](a%20\\(b\\)%23c.md#target)'));
  const r = checkDocs(root);
  assert.equal(r.code, 0, r.out);
});

test('a quoted Git filename is checked for reference links and images, ignoring code and comments', () => {
  const root = repo();
  const file = 'guide æ.md';
  fs.writeFileSync(path.join(root, file), [
    'See [guide][where] and ![preview][image].', '',
    '[where]: missing.md#part', '[image]: missing.png', '',
    '`[code](ignored.md)`', '', '~~~md', '[example](ignored.md)', '~~~', '',
    '<!-- [comment](ignored.md) -->', '',
  ].join('\n'));
  git(root, 'add', file);
  const r = checkDocs(root);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes(`${file}: broken link missing.md#part`), r.out);
  assert.ok(r.out.includes(`${file}: broken link missing.png`), r.out);
  assert.doesNotMatch(r.out, /ignored\.md/);
});

test('relative links cannot resolve through a parent path or a symlink outside the checkout', () => {
  const root = repo();
  fs.writeFileSync(path.join(tmp, 'sibling.txt'), 'synthetic\n');
  fs.symlinkSync(tmp, path.join(root, 'alias'), 'junction');
  setReadme(root, readme('1 change', '[parent](../sibling.txt)\n\n[alias](alias/sibling.txt)'));
  const r = checkDocs(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /README\.md: broken link \.\.\/sibling\.txt/);
  assert.match(r.out, /README\.md: broken link alias\/sibling\.txt/);
});

test('check-docs refuses a branch whose README timeline block differs from main\'s, and names the rule; the rest of the README is checked as before', () => {
  const root = repo();
  setReadme(root, readme('2 changes'));
  let r = checkDocs(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, RULE);
  commit(root, 'edit the block');
  assert.match(checkDocs(root).out, RULE, 'committed or not');
  setReadme(root, readme('1 change', 'A doc format, [broken](gone.md).'));
  r = checkDocs(root);
  assert.equal(r.code, 1, r.out);
  assert.doesNotMatch(r.out, /timeline/);
  assert.match(r.out, /README\.md: broken link gone\.md/);
});

test('the same branch with main\'s timeline block passes, also after main refreshes its own block and the branch merges it', () => {
  const root = repo();
  setReadme(root, readme('1 change', 'A doc format, changed on the branch.'));
  commit(root, 'branch work');
  assert.equal(checkDocs(root).code, 0);
  git(root, 'checkout', '-q', 'main');
  setReadme(root, readme('5 changes'));
  commit(root, 'refresh the timeline');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'checkout', '-q', 'feat');
  let r = checkDocs(root);
  assert.equal(r.code, 0, `the branch keeps the block at its merge-base: ${r.out}`);
  git(root, 'merge', '-q', '--no-edit', 'origin/main');
  r = checkDocs(root);
  assert.equal(r.code, 0, r.out);
  assert.match(fs.readFileSync(path.join(root, 'README.md'), 'utf8'), /changed on the branch[\s\S]*5 changes/);
});

test('the housekeeping job\'s --timeline-from-job lets a freshly regenerated block pass on main, and skips only that rule', () => {
  const root = repo();
  git(root, 'checkout', '-q', 'main');
  setReadme(root, readme('3 changes'));
  assert.match(checkDocs(root).out, RULE, 'without the flag');
  const r = checkDocs(root, '--timeline-from-job');
  assert.equal(r.code, 0, r.out);
  setReadme(root, readme('3 changes', '[broken](gone.md)'));
  assert.match(checkDocs(root, '--timeline-from-job').out, /broken link gone\.md/);
  assert.match(fs.readFileSync(path.join(scripts, '..', '.github', 'workflows', 'housekeeping.yml'), 'utf8'), /node scripts\/check-docs\.mjs --timeline-from-job\n/);
});

test('a folder copy with no .git of its own passes and says the timeline rule is skipped, also inside another git repo; its links are still checked', () => {
  const outer = path.join(tmp, `outer-${n++}`);
  fs.mkdirSync(outer);
  git(outer, 'init', '-q');
  for (const root of [path.join(tmp, `plain-${n++}`), path.join(outer, 'download')]) {
    fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
    fs.copyFileSync(path.join(scripts, 'check-docs.mjs'), path.join(root, 'scripts', 'check-docs.mjs'));
    setReadme(root, readme('9 changes'));
    fs.mkdirSync(path.join(root, 'node_modules', 'x'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', 'x', 'README.md'), '[gone](gone.md)\n');
    let r = checkDocs(root);
    assert.equal(r.code, 0, r.out);
    assert.equal(r.out, 'docs: not a git checkout of this repo, so the README timeline rule is skipped\ndocs ok: 1 files, README 7 lines\n');
    fs.mkdirSync(path.join(root, 'docs'));
    fs.writeFileSync(path.join(root, 'docs', 'x.md'), '[gone](gone.md)\n');
    r = checkDocs(root);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /docs\/x\.md: broken link gone\.md/);
  }
});

test('a git checkout fails and says why when origin/main does not resolve, with the fetch hint, or shares no commit with HEAD', () => {
  const root = repo();
  git(root, 'update-ref', '-d', 'refs/remotes/origin/main');
  let r = checkDocs(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /README\.md: cannot check the timeline block: origin\/main does not resolve here \(git fetch origin main\)/);
  git(root, 'checkout', '-q', '--orphan', 'other');
  commit(root, 'unrelated');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'checkout', '-q', 'feat');
  r = checkDocs(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /cannot check the timeline block: HEAD and origin\/main share no commit/);
});

test('the timeline refusal also says to fetch origin/main, in case main has moved since the last fetch', () => {
  const root = repo();
  setReadme(root, readme('2 changes'));
  assert.match(checkDocs(root).out, /so put it back as it is there, or `git fetch origin main` if main has moved/);
});

test('check-docs refuses a README without exactly one timeline start marker and one end marker, start first, so no decoy block is the one compared', () => {
  const block = '<!-- timeline:start -->\n- x\n<!-- timeline:end -->\n';
  const cases = {
    none: '# synthetic\n',
    'two blocks': `# synthetic\n\n${block}\n${block}`,
    'a lone end': `# synthetic\n\n${block}<!-- timeline:end -->\n`,
    'end before start': '# synthetic\n\n<!-- timeline:end -->\n- x\n<!-- timeline:start -->\n',
  };
  for (const [name, text] of Object.entries(cases)) {
    const root = repo();
    setReadme(root, text);
    commit(root, 'same README on main and the branch');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const r = checkDocs(root);
    assert.equal(r.code, 1, `${name}: ${r.out}`);
    assert.match(r.out, /README\.md: needs exactly one <!-- timeline:start --> and one <!-- timeline:end -->, start first/, name);
  }
});

test('--timeline-from-job is an error anywhere but a checkout whose HEAD is origin/main: on a branch, ahead of origin/main, or outside a checkout', () => {
  const root = repo();
  setReadme(root, readme('1 change', 'Branch work.'));
  commit(root, 'branch work');
  let r = checkDocs(root, '--timeline-from-job');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /README\.md: --timeline-from-job is only for the housekeeping job, on main at origin\/main; here HEAD is [0-9a-f]{12} and origin\/main is [0-9a-f]{12}/);
  git(root, 'checkout', '-q', 'main');
  setReadme(root, readme('1 change', 'Ahead of origin.'));
  commit(root, 'not pushed');
  assert.equal(checkDocs(root, '--timeline-from-job').code, 1, 'main ahead of origin/main');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(checkDocs(root, '--timeline-from-job').code, 0, 'main at origin/main');
  const plain = path.join(tmp, `plain-${n++}`);
  fs.mkdirSync(path.join(plain, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(scripts, 'check-docs.mjs'), path.join(plain, 'scripts', 'check-docs.mjs'));
  setReadme(plain, readme('1 change'));
  r = checkDocs(plain, '--timeline-from-job');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /--timeline-from-job is only for the housekeeping job, on main at origin\/main; here this is not a git checkout of this repo/);
});

test('outside a checkout, the walk for Markdown skips what the root .gitignore names, as git would: a bare name at any depth, a leading / at the root', () => {
  const root = path.join(tmp, `plain-${n++}`);
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(scripts, 'check-docs.mjs'), path.join(root, 'scripts', 'check-docs.mjs'));
  setReadme(root, readme('1 change'));
  fs.writeFileSync(path.join(root, '.gitignore'), '# build output\nbuild/\n/coverage\nnotes.md\n*.log\n');
  for (const f of ['.sync-retained/old-0/broken.md', 'build/x.md', 'docs/build/z.md', 'coverage/y.md', 'notes.md', 'docs/notes.md', 'docs/coverage/kept.md', 'docs/kept.md']) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), '[gone](gone.md)\n');
  }
  const r = checkDocs(root);
  assert.equal(r.code, 1, r.out);
  assert.deepEqual(r.out.split('\n').filter((l) => l.includes('broken link')), ['docs/coverage/kept.md: broken link gone.md', 'docs/kept.md: broken link gone.md']);
});

test('a story whose title is the timeline end marker is written as text: the block keeps one start and one end, the job\'s check passes, and the README shows the title', async () => {
  const { render } = await import('./lib/timeline.mjs');
  const { replaceBlock } = await import('./lib/board.mjs');
  const { default: MarkdownIt } = await import('markdown-it');
  const root = repo();
  git(root, 'checkout', '-q', 'main');
  const now = new Date('2026-11-19T12:00:00Z');
  const title = '<!-- timeline:end --> & <!-- note';
  replaceBlock(path.join(root, 'README.md'), 'timeline', render([{ at: now, kind: 'task', text: `Delivered: [${title}](https://example.com/t)` }], now));
  const text = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.equal(text.split('<!-- timeline:start -->').length - 1, 1);
  assert.equal(text.split('<!-- timeline:end -->').length - 1, 1);
  const r = checkDocs(root, '--timeline-from-job');
  assert.equal(r.code, 0, r.out);
  assert.equal(replaceBlock(path.join(root, 'README.md'), 'timeline', '- **Today** · 1 change\n'), true, 'the next refresh still finds one block');
  const html = new MarkdownIt({ html: true }).render(text);
  assert.ok(html.includes('<a href="https://example.com/t">&lt;!-- timeline:end --&gt; &amp; &lt;!-- note</a>'), html);
});

test('--timeline-from-job in a repo with no commits says so in one plain line, with no stack trace', () => {
  const root = path.join(tmp, `empty-${n++}`);
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(scripts, 'check-docs.mjs'), path.join(root, 'scripts', 'check-docs.mjs'));
  setReadme(root, readme('1 change'));
  git(root, 'init', '-q');
  const r = checkDocs(root, '--timeline-from-job');
  assert.equal(r.code, 1, r.out);
  assert.equal(r.out, 'README.md: --timeline-from-job is only for the housekeeping job, on main at origin/main; here HEAD has no commit\n');
});

test('a routine/<date> batch branch may change the timeline block, as the housekeeping PR into it does; the rest of the README is checked as before', () => {
  const root = repo();
  git(root, 'checkout', '-qb', 'routine/2026-12-11');
  setReadme(root, readme('4 changes'));
  commit(root, 'chore: refresh README timeline, roadmap and heatmap');
  let r = checkDocs(root);
  assert.equal(r.code, 0, r.out);
  setReadme(root, readme('4 changes', 'A doc format, [broken](gone.md).'));
  r = checkDocs(root);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /README\.md: broken link gone\.md/);
  assert.doesNotMatch(r.out, /timeline/);
});

test('every other branch keeps the rule: the bot branch, near-miss names, a detached HEAD on the batch', () => {
  for (const name of ['bot/housekeeping-2026-12-11', 'routine', 'routine-2026-12-11', 'routines/2026-12-11', 'routine/2026/12', 'x/routine/2026-12-11', 'main']) {
    const root = repo();
    git(root, 'checkout', '-qB', name);
    setReadme(root, readme('4 changes'));
    commit(root, 'edit the block');
    const r = checkDocs(root);
    assert.equal(r.code, 1, `${name}: ${r.out}`);
    assert.match(r.out, RULE, name);
  }
  const root = repo();
  git(root, 'checkout', '-qb', 'routine/2026-12-11');
  setReadme(root, readme('4 changes'));
  commit(root, 'edit the block');
  git(root, 'checkout', '-q', '--detach');
  assert.match(checkDocs(root).out, RULE, 'detached HEAD');
});

test('in a pull request run, the head branch from the event counts, and only when the head lives in this repo', () => {
  const event = (head) => {
    const file = path.join(tmp, `event-${n++}.json`);
    fs.writeFileSync(file, JSON.stringify({ repository: { full_name: 'o/portable-doc' }, pull_request: { head: { repo: { full_name: head } } } }));
    return file;
  };
  const root = repo();
  git(root, 'checkout', '-q', '--detach');
  setReadme(root, readme('4 changes'));
  commit(root, 'edit the block');
  const own = event('o/portable-doc');
  let r = checkDocs(root, { GITHUB_HEAD_REF: 'routine/2026-12-11', GITHUB_EVENT_PATH: own });
  assert.equal(r.code, 0, r.out);
  r = checkDocs(root, { GITHUB_HEAD_REF: 'routine/2026-12-11', GITHUB_EVENT_PATH: event('fork/portable-doc') });
  assert.match(r.out, RULE, 'a fork\'s routine/ branch');
  for (const [what, extra] of [
    ['no event file', { GITHUB_HEAD_REF: 'routine/2026-12-11' }],
    ['an unreadable event file', { GITHUB_HEAD_REF: 'routine/2026-12-11', GITHUB_EVENT_PATH: path.join(tmp, 'missing.json') }],
    ['another head branch', { GITHUB_HEAD_REF: 'feat', GITHUB_EVENT_PATH: own }],
  ]) assert.match(checkDocs(root, extra).out, RULE, what);
  // The pull request's head wins over the branch checked out.
  git(root, 'checkout', '-qb', 'routine/2026-12-12');
  assert.equal(checkDocs(root).code, 0, 'checked out on a batch branch');
  assert.match(checkDocs(root, { GITHUB_HEAD_REF: 'feat', GITHUB_EVENT_PATH: own }).out, RULE, 'a PR from feat');
});

for (const target of ['#missing', 'guide.md#synthetic']) {
  test(`rejects a missing Markdown anchor in ${target} on main`, () => {
    const root = repo();
    git(root, 'checkout', '-q', 'main');
    fs.writeFileSync(path.join(root, 'guide.md'), '# Guide\n\n~~~\n# Synthetic\n~~~\n\n<!-- <a id="synthetic"> -->\n');
    setReadme(root, readme('1 change', `[broken](${target})`));
    const r = checkDocs(root);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`README.md: broken link ${target}`), r.out);
  });
}

test('accepts heading slugs, duplicates and explicit anchors, ignoring non-Markdown fragments', () => {
  const root = repo();
  fs.writeFileSync(path.join(root, 'guide.md'), [
    '# **Quick** Start!', '## Quick Start', '### Quick Start', '',
    '<a id="Custom"></a>', '', "<a name='legacy'></a>", '', 'Café', '====',
  ].join('\n'));
  fs.writeFileSync(path.join(root, 'icon.svg'), '<svg/>');
  setReadme(root, readme('1 change', [
    '[here](#synthetic)', '[start](guide.md#quick-start)', '[again](guide.md#quick-start-1)',
    '[third](guide.md#quick-start-2)', '[id](guide.md#Custom)', '[name](guide.md#legacy)',
    '[encoded](guide.md#caf%C3%A9)', '[icon](icon.svg#part)',
  ].join('\n')));
  const r = checkDocs(root);
  assert.equal(r.code, 0, r.out);
});
