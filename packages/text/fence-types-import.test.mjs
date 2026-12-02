// A ```diff fence imports as a diff block and a shell session's fence as a terminal block of its
// commands (fence-types.js); readable and round-trip Markdown write both back as those fences.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const DIFF = '--- a/x.js\n+++ b/x.js\n@@ -1,2 +1,2 @@\n const a = 1;\n-old();\n+fresh();';
const SESSION = '$ npm run build\nbuilt 3 files\n$ ls dist\nindex.js  index.d.ts';
const cmd = (value, lang = 'console') => ({ type: 'code', value, lang });
const TERMINAL = { type: 'terminal', title: 'Build', children: [cmd('$ npm run build\nbuilt 3 files'), cmd('$ ls dist\nindex.js  index.d.ts')] };

test('a ```diff fence with --- a/ and +++ b/ headers is a diff block of that file, its language from the extension', () => {
  assert.deepEqual(fromMarkdown(`\`\`\`diff\n${DIFF}\n\`\`\`\n`), [{ type: 'diff', diff: DIFF, file: 'x.js', lang: 'javascript' }]);
  // A title names the file over the headers; a ```patch fence is a diff too; a blank one stays code.
  assert.deepEqual(fromMarkdown('```diff title="lib/y.ex"\n-a\n+b\n```\n'), [{ type: 'diff', diff: '-a\n+b', file: 'lib/y.ex', lang: 'elixir' }]);
  assert.deepEqual(fromMarkdown('```patch\n-a\n+b\n```\n'), [{ type: 'diff', diff: '-a\n+b' }]);
  assert.deepEqual(fromMarkdown('```diff\n\n```\n'), [{ type: 'code', value: '', lang: 'diff' }]);
});

test('a ```console fence of two $ commands is a terminal block of two commands, each with its output', () => {
  assert.deepEqual(fromMarkdown(`\`\`\`console title="Build"\n${SESSION}\n\`\`\`\n`), [TERMINAL]);
  assert.deepEqual(fromMarkdown('```shell-session\n> dir\na.txt\n```\n'), [{ type: 'terminal', children: [cmd('> dir\na.txt', 'shell-session')] }]);
  // A sh fence led by a $ prompt is a session; a console fence with no prompt first stays code.
  assert.deepEqual(fromMarkdown('```sh\n$ make\nok\n```\n'), [{ type: 'terminal', children: [cmd('$ make\nok', 'sh')] }]);
  assert.deepEqual(fromMarkdown('```console\nno prompt\n$ ls\n```\n'), [{ type: 'code', value: 'no prompt\n$ ls', lang: 'console' }]);
});

test('a ```bash fence of plain script stays code', () => {
  assert.deepEqual(fromMarkdown('```bash\nset -e\nnpm ci\n```\n'), [{ type: 'code', value: 'set -e\nnpm ci', lang: 'bash' }]);
});

test('readable and round-trip Markdown write diff and terminal blocks back as these fences, and they read back the same', () => {
  const titled = { type: 'diff', diff: '-a\n+b', file: 'lib/y.ex', lang: 'elixir' };
  const blocks = [{ type: 'diff', diff: DIFF, file: 'x.js', lang: 'javascript' }, TERMINAL, titled];
  assert.equal(toMarkdown([TERMINAL]), `\`\`\`console title="Build"\n${SESSION}\n\`\`\`\n`);
  assert.equal(toMarkdown([titled]), '```diff title="lib/y.ex"\n-a\n+b\n```\n');
  const readable = toMarkdown(blocks);
  assert.ok(readable.startsWith(`\`\`\`diff\n${DIFF}\n\`\`\`\n`), readable);
  assert.deepEqual(fromMarkdown(readable), blocks);
  const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.ok(!markdown.includes('portabledoc'), markdown);
  assert.deepEqual(fromMarkdown(markdown), blocks);
});

test('a terminal with a footer, or a diff whose language is not its file\'s, keeps its titled form', () => {
  assert.ok(toMarkdown([{ ...TERMINAL, footer: 'done' }]).startsWith('**Build**\n\n```console\n$ npm run build\n'));
  assert.ok(toMarkdown([{ type: 'diff', diff: DIFF, file: 'x.js', lang: 'js' }]).startsWith('`x.js` · js · +1 −1\n'));
});
