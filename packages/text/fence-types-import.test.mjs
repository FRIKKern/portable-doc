// A ```diff fence imports as a diff block and a prompt-led shell fence as a terminal block of its
// commands, and both Markdown modes write those blocks back as the fences that read back the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, toMarkdown } from './index.js';

const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};
const SOURCE = '--- a/x.js\n+++ b/x.js\n@@ -1 +1,2 @@\n-let a = 1;\n+let a = 2;\n+let b = 3;';
const DIFF = { type: 'diff', diff: SOURCE, file: 'x.js', lang: 'javascript' };
const SESSION = '$ npm test\n> tests run\nok 3\n$ ls\nREADME.md';
const TERMINAL = {
  type: 'terminal',
  children: [
    { type: 'code', value: '$ npm test', lang: 'console' },
    { type: 'code', value: '> tests run\nok 3', lang: 'console' },
    { type: 'code', value: '$ ls\nREADME.md', lang: 'console' },
  ],
};

test('a ```diff fence with --- a/ and +++ b/ headers is a diff block for that file, its language from the extension', () => {
  assert.deepEqual(read(`\`\`\`diff\n${SOURCE}\n\`\`\``), [DIFF]);
  assert.deepEqual(read(`\`\`\`patch\n${SOURCE}\n\`\`\``), [DIFF]);
  assert.deepEqual(read('```diff\n-a\n+b\n```'), [{ type: 'diff', diff: '-a\n+b' }]);
  // A title names the file instead of the headers.
  assert.deepEqual(read(`\`\`\`diff title="lib/y.ex"\n${SOURCE}\n\`\`\``), [{ ...DIFF, file: 'lib/y.ex', lang: 'elixir' }]);
  assert.deepEqual(read('```diff\n```'), [{ type: 'code', value: '', lang: 'diff' }]);
});

test('a ```console fence of two $ commands and their output is a terminal block of two commands', () => {
  const two = read('```console\n$ npm test\nok 3\n$ ls\nREADME.md\n```');
  assert.deepEqual(two, [{ type: 'terminal', children: [{ type: 'code', value: '$ npm test\nok 3', lang: 'console' }, { type: 'code', value: '$ ls\nREADME.md', lang: 'console' }] }]);
  assert.deepEqual(read(`\`\`\`console title="build"\n${SESSION}\n\`\`\``), [{ ...TERMINAL, title: 'build' }]);
  assert.deepEqual(read('```bash\n$ make\nbuilt\n```'), [{ type: 'terminal', children: [{ type: 'code', value: '$ make\nbuilt', lang: 'bash' }] }]);
});

test('a ```bash fence of plain script stays code', () => {
  const script = 'set -e\necho "$ not a prompt"\nmake';
  assert.deepEqual(read(`\`\`\`bash\n${script}\n\`\`\``), [{ type: 'code', value: script, lang: 'bash' }]);
  assert.deepEqual(read('```js\n$ x\n```'), [{ type: 'code', value: '$ x', lang: 'js' }]);
});

test('readable and round-trip Markdown write a diff and a terminal back as their fences, and fromMarkdown reads them back the same', () => {
  const blocks = [DIFF, { ...DIFF, file: 'lib/y.ex', lang: 'elixir' }, { ...TERMINAL, title: 'build' }, TERMINAL];
  for (const block of blocks) {
    const readable = toMarkdown([block]);
    assert.match(readable, /^```(diff|console)/, readable);
    assert.deepEqual(fromMarkdown(readable), [block], readable);
    const { markdown, lost } = toMarkdown([block], { mode: 'round-trip' });
    assert.deepEqual(lost, []);
    assert.equal(markdown, readable);
    assert.deepEqual(fromMarkdown(markdown), [block], markdown);
  }
  assert.equal(toMarkdown([DIFF]), `\`\`\`diff\n${SOURCE}\n\`\`\`\n`);
  assert.equal(toMarkdown([{ ...DIFF, file: 'lib/y.ex', lang: 'elixir' }]), `\`\`\`diff title="lib/y.ex"\n${SOURCE}\n\`\`\`\n`);
});

test('a diff or terminal its fence cannot hold is written readably, and round-trip mode does not pass it as its fence', () => {
  // A language the file's extension does not give: the head line, then the diff.
  assert.ok(toMarkdown([{ ...DIFF, lang: 'js' }]).startsWith('`x.js` · js · +2 −1\n'));
  const footed = { ...TERMINAL, footer: 'q to quit' };
  assert.ok(toMarkdown([footed]).includes('q to quit'));
  assert.notDeepEqual(fromMarkdown(toMarkdown([footed], { mode: 'round-trip' }).markdown), [TERMINAL]);
});
