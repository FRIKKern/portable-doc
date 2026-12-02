// A ```diff fence imports as a diff block, a ```console fence (or a shell fence opening on a $
// prompt) as a terminal block of its commands, and both Markdown writers write them back as those
// fences, so they read back the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const code = (value, lang) => ({ type: 'code', value, lang });

const DIFF = 'diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1,2 +1,2 @@\n const a = 1;\n-const b = 2;\n+const b = 3;';
const SESSION = '$ npm test\n> ok 1 - parses\n> ok 2 - writes\n$ git status\nnothing to commit';

test('a ```diff fence with --- a/ and +++ b/ headers is a diff block for that file, its lang from the extension', () => {
  assert.deepEqual(read(`\`\`\`diff\n${DIFF}\n\`\`\``), [{ type: 'diff', diff: DIFF, file: 'x.js', lang: 'javascript' }]);
  // A ```patch fence too; with no header there is no file, and a title names one.
  assert.deepEqual(read('```patch\n-a\n+b\n```'), [{ type: 'diff', diff: '-a\n+b' }]);
  assert.deepEqual(read('```diff title="lib/a.py"\n-a\n+b\n```'), [{ type: 'diff', diff: '-a\n+b', file: 'lib/a.py', lang: 'python' }]);
  // A deleted file has only its --- a/ header.
  assert.deepEqual(read('```diff\n--- a/old.rb\n+++ /dev/null\n-gone\n```')[0].file, 'old.rb');
  // A blank one stays an empty code block.
  assert.deepEqual(read('```diff\n```'), [{ type: 'code', value: '', lang: 'diff' }]);
});

test('a ```console fence with two $ commands and their output is a terminal of two commands', () => {
  assert.deepEqual(read(`\`\`\`console\n${SESSION}\n\`\`\``), [
    { type: 'terminal', children: [code('$ npm test\n> ok 1 - parses\n> ok 2 - writes', 'console'), code('$ git status\nnothing to commit', 'console')] },
  ]);
  assert.deepEqual(read('```shell-session title="build"\n$ make\n```'), [{ type: 'terminal', title: 'build', children: [code('$ make', 'shell-session')] }]);
  // With no $ line, each > line starts a command.
  assert.equal(read('```console\n> dir\na.txt\n> cd ..\n```')[0].children.length, 2);
});

test('a sh, bash or zsh fence is a terminal only when it opens on a $ prompt; a plain script stays code', () => {
  assert.deepEqual(read('```bash\n\n$ ls\na.txt\n```'), [{ type: 'terminal', children: [code('\n$ ls\na.txt', 'bash')] }]);
  const script = 'set -e\nnpm ci\necho "$ done"';
  assert.deepEqual(read(`\`\`\`bash\n${script}\n\`\`\``), [code(script, 'bash')]);
  assert.deepEqual(read('```zsh\nls $HOME\n```'), [code('ls $HOME', 'zsh')]);
  assert.deepEqual(read('```js\n$ x\n```'), [code('$ x', 'js')]);
});

test('readable and round-trip Markdown write both back as those fences, and fromMarkdown reads them back the same', () => {
  const blocks = [
    { type: 'diff', diff: DIFF, file: 'x.js', lang: 'javascript' },
    { type: 'diff', diff: '-a\n+b', file: 'notes/a.py', lang: 'python' },
    { type: 'terminal', children: [code('$ npm test\n> ok 1 - parses\n> ok 2 - writes', 'console'), code('$ git status\nnothing to commit', 'console')] },
    { type: 'terminal', title: 'build', children: [code('$ make\nbuilt', 'bash')] },
  ];
  const readable = toMarkdown(blocks);
  assert.match(readable, /^```diff\ndiff --git/);
  assert.ok(readable.includes('```diff title="notes/a.py"\n-a\n+b\n```'), readable);
  assert.ok(readable.includes(`\`\`\`console\n${SESSION}\n\`\`\``), readable);
  assert.ok(readable.includes('```bash title="build"\n$ make\nbuilt\n```'), readable);
  assert.deepEqual(read(readable), blocks);
  const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.equal(markdown, readable);
  assert.deepEqual(read(markdown), blocks);
  // In a callout's body too.
  const note = [{ type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Note' }], slots: { body: blocks } }];
  assert.deepEqual(read(toMarkdown(note, { mode: 'round-trip' }).markdown), note);
});

test('a diff or terminal no fence can carry keeps its readable form', () => {
  // A lang its file's extension does not name keeps the file · lang · tally line.
  assert.ok(toMarkdown([{ type: 'diff', diff: '-a\n+b', file: 'a.js', lang: 'js' }]).startsWith('`a.js` · js · +1 −1\n'));
  // A terminal of prose, or with a footer, keeps its bold title and its blocks.
  const prose = { type: 'terminal', title: 'T', children: [{ type: 'paragraph', content: [{ type: 'text', value: 'kid' }] }] };
  assert.equal(toMarkdown([prose]), '**T**\n\nkid\n');
  assert.ok(toMarkdown([{ type: 'terminal', footer: 'q to quit', children: [code('$ top', 'console')] }]).includes('q to quit'));
});
