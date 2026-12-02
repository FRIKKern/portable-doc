// A ```diff fence imports as a diff block and a prompt-led shell fence as a terminal block of its
// commands; both Markdown writers write them back as those fences, which read back the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const sh = (value, lang = 'console') => ({ type: 'code', value, lang });

const PATCH = '--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-old()\n+grown()';
const diff = { type: 'diff', diff: PATCH, file: 'x.js', lang: 'javascript' };
const terminal = { type: 'terminal', children: [sh('$ npm test\nok 1\nok 2'), sh('$ ls\na.txt')] };

test('a diff fence with --- a/x.js and +++ b/x.js headers is a diff block for x.js', () => {
  assert.deepEqual(read(`\`\`\`diff\n${PATCH}\n\`\`\``), [diff]);
  assert.deepEqual(read(`\`\`\`patch\n${PATCH}\n\`\`\``), [diff]);
  // A new file names its +++ side; a deleted one its --- side.
  assert.deepEqual(read('```diff\n--- /dev/null\n+++ b/lib/a.ex\n+x\n```')[0].file, 'lib/a.ex');
  assert.deepEqual(read('```diff\n--- a/lib/a.py\n+++ /dev/null\n-x\n```')[0], { type: 'diff', diff: '--- a/lib/a.py\n+++ /dev/null\n-x', file: 'lib/a.py', lang: 'python' });
  // A title names the file; with no header and no title there is none.
  assert.deepEqual(read('```diff title="src/main.go"\n-a\n+b\n```'), [{ type: 'diff', diff: '-a\n+b', file: 'src/main.go', lang: 'go' }]);
  assert.deepEqual(read('```diff\n-a\n+b\n```'), [{ type: 'diff', diff: '-a\n+b' }]);
  assert.deepEqual(read('```diff\n```'), [{ type: 'code', lang: 'diff', value: '' }]);
});

test('a console fence of two $ commands and their output is a terminal block of two commands', () => {
  assert.deepEqual(read('```console\n$ npm test\nok 1\nok 2\n$ ls\na.txt\n```'), [terminal]);
  assert.deepEqual(read('```shell-session title="Build"\n$ make\n> echo hi\nhi\n```'), [
    { type: 'terminal', title: 'Build', children: [sh('$ make', 'shell-session'), sh('> echo hi\nhi', 'shell-session')] },
  ]);
  assert.deepEqual(read('```bash\n$ git status\nclean\n```'), [{ type: 'terminal', children: [sh('$ git status\nclean', 'bash')] }]);
});

test('a bash fence of plain script, and a console fence that starts with output, stay code', () => {
  assert.deepEqual(read('```bash\nset -e\necho "$ not a prompt"\n```'), [{ type: 'code', lang: 'bash', value: 'set -e\necho "$ not a prompt"' }]);
  assert.deepEqual(read('```sh\n> out\n```'), [{ type: 'code', lang: 'sh', value: '> out' }]);
  assert.deepEqual(read('```console\nhello\n$ ls\n```'), [{ type: 'code', lang: 'console', value: 'hello\n$ ls' }]);
  assert.deepEqual(read('```js\n$ x\n```'), [{ type: 'code', lang: 'js', value: '$ x' }]);
});

test('readable and round-trip Markdown write both back as their fences, and fromMarkdown reads them back the same', () => {
  const titled = { ...terminal, title: 'Tests' };
  const other = { type: 'diff', diff: '-a\n+b', file: 'lib/b.ex', lang: 'elixir' };
  for (const block of [diff, other, terminal, titled]) {
    const md = toMarkdown([block]);
    assert.match(md, /^```(diff|console)/, md);
    assert.deepEqual(read(md), [block], md);
    const rt = toMarkdown([block], { mode: 'round-trip' });
    assert.deepEqual(rt.lost, [], rt.markdown);
    assert.equal(rt.markdown, md);
    assert.deepEqual(read(rt.markdown), [block]);
  }
  assert.equal(toMarkdown([other]), '```diff title="lib/b.ex"\n-a\n+b\n```\n');
  assert.equal(toMarkdown([titled]), '```console title="Tests"\n$ npm test\nok 1\nok 2\n$ ls\na.txt\n```\n');
  // What a fence cannot hold keeps the readable form: a language not the file's, a footer.
  assert.match(toMarkdown([{ ...diff, lang: 'js' }]), /^`x\.js` · js · \+1 −1\n/);
  const footed = toMarkdown([{ ...terminal, footer: 'done' }]);
  assert.ok(!footed.includes('ok 2\n$ ls') && footed.trimEnd().endsWith('done'), footed);
});
