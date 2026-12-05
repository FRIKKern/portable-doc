import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { completionScript } from './commands/completion.js';
import { MAX_ANCHORS, completions, docPaths } from './completion-dynamic.js';
import { main } from './index.js';
import { loadCommands } from './registry.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-complete-')));
const put = (rel, value) => {
  fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
  fs.writeFileSync(path.join(tmp, rel), typeof value === 'string' ? value : JSON.stringify(value));
};
const heading = (text) => ({ type: 'heading', level: 2, content: [{ type: 'text', value: text }] });
put('guide.json', { blocks: [heading('Getting started'), heading('Install'), heading('Getting started')] });
put('docs/api.json', { blocks: [] });
put('drafts/wip.json', { blocks: [] });
put('node_modules/pkg/package.json', '{}');
put('.cache/old.json', '{}');
put('notes.md', '# notes');
put('portable-doc.json', { exclude: ['drafts'] });
const outside = `${tmp}-outside.json`;

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const was = process.cwd();
  process.chdir(tmp);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(was);
  }
  return r;
}

test('__complete section gu offers guide.json, one word a line, and exits 0', async () => {
  assert.deepEqual(await call(['__complete', 'section', 'gu']), { stdout: 'guide.json\n', stderr: '', status: 0 });
  assert.deepEqual(await call(['__complete', 'section', 'zz']), { stdout: '', stderr: '', status: 0 });
});

test('__complete section guide.json# offers its anchors, and # after the doc offers them too', async () => {
  assert.deepEqual(await completions(['section', 'guide.json#'], tmp), ['guide.json#getting-started', 'guide.json#install', 'guide.json#getting-started-2']);
  assert.deepEqual(await completions(['section', './guide.json#in'], tmp), ['./guide.json#install']);
  assert.deepEqual(await completions(['move-section', 'guide.json', '#get'], tmp), ['#getting-started', '#getting-started-2']);
});

test('a doc outside the folder, a broken doc or no doc gives no anchors', async () => {
  put('broken.json', '{"blocks": [');
  fs.writeFileSync(outside, JSON.stringify({ blocks: [heading('Secret')] }));
  assert.deepEqual(await completions(['section', `../${path.basename(outside)}#`], tmp), []);
  assert.deepEqual(await completions(['section', `${outside}#`], tmp), []);
  assert.deepEqual(await completions(['section', 'broken.json#'], tmp), []);
  assert.deepEqual(await completions(['section', 'missing.json#'], tmp), []);
  assert.deepEqual(await completions(['section', '../'], tmp), []);
});

test(`a doc's anchors stop at ${MAX_ANCHORS}`, async () => {
  put('many.json', { blocks: Array.from({ length: MAX_ANCHORS + 20 }, (_, i) => heading(`Part ${i}`)) });
  assert.equal((await completions(['get', 'many.json#'], tmp)).length, MAX_ANCHORS);
});

test('__complete check --rule lo offers long-paragraph and long-sentence; lint --ignore completes after a comma', async () => {
  const rule = await completions(['check', '--rule', 'lo'], tmp);
  assert.ok(rule.includes('long-paragraph') && rule.includes('long-sentence'), rule.join(' '));
  assert.ok(rule.every((w) => w.startsWith('lo')), rule.join(' '));
  assert.deepEqual(await completions(['check', '--only', 'li'], tmp), ['lint', 'links']);
  const listed = await completions(['lint', '--ignore', 'heading-jump,long-s'], tmp);
  assert.deepEqual(listed, ['heading-jump,long-sentence']);
});

test('__complete render --format ma offers markdown and man; import --from offers the import ids', async () => {
  const formats = await completions(['render', '--format', 'ma'], tmp);
  assert.ok(formats.includes('markdown') && formats.includes('man'), formats.join(' '));
  assert.ok((await completions(['import', '--from', 'doc'], tmp)).includes('docx'));
});

test("an excluded folder's docs, dot folders, node_modules and portable-doc.json are not offered", async () => {
  const all = await completions(['links', ''], tmp);
  assert.ok(all.includes('guide.json') && all.includes('docs/api.json'), all.join(' '));
  for (const left of ['drafts/wip.json', 'node_modules/pkg/package.json', '.cache/old.json', 'portable-doc.json', 'notes.md']) assert.ok(!all.includes(left), left);
  assert.deepEqual(await completions(['links', 'drafts/'], tmp), []);
  assert.deepEqual(await completions(['links', 'docs/'], tmp), ['docs/api.json']);
  assert.deepEqual(await completions(['validate', 'gu'], tmp), [], 'a command off the doc list completes files from the shell');
});

test('10,000 docs list within the time budget', async () => {
  const big = fs.mkdtempSync(path.join(tmp, 'big-'));
  for (let f = 0; f < 100; f++) {
    fs.mkdirSync(path.join(big, `f${f}`));
    for (let d = 0; d < 100; d++) fs.writeFileSync(path.join(big, `f${f}`, `d${d}.json`), '{"blocks":[]}');
  }
  const started = process.cpuUsage();
  const found = await docPaths('', big);
  const { user, system } = process.cpuUsage(started);
  assert.equal(found.length, 10000);
  withinBudget(300, user + system, '10,000 docs');
});

test('the bash, zsh and fish scripts call __complete for the doc commands and the ids they do not hold', async () => {
  const commands = await loadCommands();
  for (const shell of ['bash', 'zsh', 'fish']) {
    const script = completionScript(shell, commands);
    assert.match(script, /portable-doc __complete /, shell);
    assert.match(script, shell === 'fish' ? /__fish_seen_subcommand_from check' -l rule -x -a '\(portable-doc __complete/ : /"check --rule"/, shell);
    assert.match(script, shell === 'fish' ? /__fish_seen_subcommand_from section' -a '\(portable-doc __complete/ : /section\|get\|links\|anchors\|move-section\)/, shell);
  }
});

test.after(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.rmSync(outside, { force: true });
});
