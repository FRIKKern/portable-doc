// A ```diff fence imports as a diff block and a shell session fence as a terminal block of its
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
const fenced = (info, body) => `\`\`\`${info}\n${body}\n\`\`\`\n`;
const code = (value, lang) => ({ type: 'code', value, lang });

const PATCH = '--- a/x.js\n+++ b/x.js\n@@ -1 +1,2 @@\n-const a = 1;\n+const a = 2;\n+const b = 3;';
const SESSION = '$ npm test\n> pass 3\n\n$ npm run build\nbuilt in 2s';

test('a diff fence with --- a/ and +++ b/ headers is a diff block for that file, in its language', () => {
  const diff = { type: 'diff', diff: PATCH, file: 'x.js', lang: 'javascript' };
  assert.deepEqual(read(fenced('diff', PATCH)), [diff]);
  assert.deepEqual(read(fenced('patch', PATCH)), [diff]);
  // A title names the file; with no header and no title there is none.
  assert.deepEqual(read(fenced('diff title="lib/a.ex"', PATCH)), [{ ...diff, file: 'lib/a.ex', lang: 'elixir' }]);
  assert.deepEqual(read(fenced('diff', '-old\n+new')), [{ type: 'diff', diff: '-old\n+new' }]);
  // A new file's --- is /dev/null: the +++ line names it.
  assert.deepEqual(read(fenced('diff', '--- /dev/null\n+++ b/new.py\n+x = 1')), [{ type: 'diff', diff: '--- /dev/null\n+++ b/new.py\n+x = 1', file: 'new.py', lang: 'python' }]);
  assert.deepEqual(read(fenced('diff', '')), [{ type: 'code', value: '', lang: 'diff' }]);
});

test('a console fence with two $ commands and their output is a terminal block of two commands', () => {
  const two = [code('$ npm test\n> pass 3\n', 'console'), code('$ npm run build\nbuilt in 2s', 'console')];
  assert.deepEqual(read(fenced('console', SESSION)), [{ type: 'terminal', children: two }]);
  assert.deepEqual(read(fenced('console title="build"', SESSION)), [{ type: 'terminal', title: 'build', children: two }]);
  assert.deepEqual(read(fenced('shell-session', '> dir\na.txt')), [{ type: 'terminal', children: [code('> dir\na.txt', 'shell-session')] }]);
});

test('a sh, bash or zsh fence is a terminal only when its first line is a $ prompt; a plain script stays code', () => {
  assert.deepEqual(read(fenced('sh', '$ ls\na.txt\n$ pwd')), [{ type: 'terminal', children: [code('$ ls\na.txt', 'sh'), code('$ pwd', 'sh')] }]);
  const script = 'set -e\nnpm ci\nnpm test';
  assert.deepEqual(read(fenced('bash', script)), [code(script, 'bash')]);
  assert.deepEqual(read(fenced('zsh', '> out.txt\necho hi')), [code('> out.txt\necho hi', 'zsh')]);
});

test('readable and round-trip Markdown write both back as those fences, and fromMarkdown reads them back the same', () => {
  const blocks = [
    { type: 'diff', diff: PATCH, file: 'x.js', lang: 'javascript' },
    { type: 'diff', diff: '-old\n+new', file: 'notes/a.md', lang: 'markdown' },
    { type: 'terminal', title: 'build', children: [code('$ npm test\n> pass 3\n', 'console'), code('$ npm run build\nbuilt in 2s', 'console')] },
    { type: 'terminal', children: [code('$ ls\na.txt', 'bash')] },
  ];
  const readable = toMarkdown(blocks);
  assert.ok(readable.startsWith(fenced('diff', PATCH)), readable);
  assert.ok(readable.includes(fenced('diff title="notes/a.md"', '-old\n+new')), readable);
  assert.ok(readable.includes(fenced('console title="build"', SESSION)), readable);
  assert.deepEqual(fromMarkdown(readable), blocks);
  const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.equal(markdown, readable);
  assert.deepEqual(fromMarkdown(markdown), blocks);
});

test('a diff in another language than its file, or a terminal of other blocks, keeps its readable form', () => {
  const diff = { type: 'diff', diff: PATCH, file: 'x.js', lang: 'js' };
  assert.ok(toMarkdown([diff]).startsWith('`x.js` · js · +2 −1\n'), toMarkdown([diff]));
  const frame = { type: 'terminal', title: 'T', children: [{ type: 'paragraph', content: [{ type: 'text', value: 'kid' }] }] };
  assert.equal(toMarkdown([frame]), '**T**\n\nkid\n');
});
