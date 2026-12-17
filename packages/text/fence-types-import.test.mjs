// A ```diff fence imports as a diff block and a shell session's fence as a terminal block of one
// console code block per command; readable and round-trip Markdown write both back as those
// fences, and they read back the same (fence-types-import.js, blocks-layout.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const DIFF = '--- a/x.js\n+++ b/x.js\n@@ -1,2 +1,2 @@\n-const a = 1;\n+const a = 2;\n console.log(a);';
const SESSION = '$ npm test\n> pkg@1.0.0 test\n> node --test\n\nok 3\n$ ls\nREADME.md  index.js';

const fenced = (lang, body) => `\`\`\`${lang}\n${body}\n\`\`\`\n`;

test('a ```diff fence with --- a/ and +++ b/ headers imports as a diff block of that file, its language by its extension', () => {
  assert.deepEqual(fromMarkdown(fenced('diff', DIFF)), [{ type: 'diff', diff: DIFF, file: 'x.js', lang: 'javascript' }]);
  assert.deepEqual(fromMarkdown(fenced('patch', '-a\n+b')), [{ type: 'diff', diff: '-a\n+b' }]);
  // A title names the file over the headers.
  assert.deepEqual(fromMarkdown(fenced('diff title="lib/y.ex"', DIFF)), [{ type: 'diff', diff: DIFF, file: 'lib/y.ex', lang: 'elixir' }]);
  // A new file's --- is /dev/null: the +++ line names it.
  assert.equal(fromMarkdown(fenced('diff', '--- /dev/null\n+++ b/new.py\n+x'))[0].file, 'new.py');
});

test('a ```console fence of two $ commands imports as a terminal of two console code blocks, each command with its output', () => {
  assert.deepEqual(fromMarkdown(fenced('console', SESSION)), [
    {
      type: 'terminal',
      children: [
        { type: 'code', value: '$ npm test\n> pkg@1.0.0 test\n> node --test\n\nok 3', lang: 'console' },
        { type: 'code', value: '$ ls\nREADME.md  index.js', lang: 'console' },
      ],
    },
  ]);
  // A title is the terminal's; a shell-session fence and a bash one opening on a $ prompt read the same.
  assert.equal(fromMarkdown(fenced('shell-session title="build"', '$ make'))[0].title, 'build');
  assert.equal(fromMarkdown(fenced('bash', '$ make\nok'))[0].type, 'terminal');
  // > prompts split when the first prompt is one.
  assert.equal(fromMarkdown(fenced('console', '> dir\na\n> cd a'))[0].children.length, 2);
});

test('a ```bash fence of plain script stays code', () => {
  const script = 'set -e\nnpm ci\nnpm test';
  assert.deepEqual(fromMarkdown(fenced('bash', script)), [{ type: 'code', value: script, lang: 'bash' }]);
  assert.deepEqual(fromMarkdown(fenced('sh', 'echo "$ not a prompt"')), [{ type: 'code', value: 'echo "$ not a prompt"', lang: 'sh' }]);
});

test('readable and round-trip Markdown write a diff and a terminal back as these fences, and fromMarkdown reads them back the same', () => {
  const docs = [
    [{ type: 'diff', diff: DIFF, file: 'x.js', lang: 'javascript' }],
    [{ type: 'diff', diff: '-a\n+b', file: 'notes.md', lang: 'markdown' }],
    fromMarkdown(fenced('console', SESSION)),
    [{ type: 'terminal', title: 'build', children: [{ type: 'code', value: '$ make\nok', lang: 'console' }] }],
  ];
  for (const blocks of docs) {
    const readable = toMarkdown(blocks);
    assert.match(readable, /^```(diff|console)\b/, readable);
    assert.deepEqual(fromMarkdown(readable), blocks, readable);
    const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
    assert.deepEqual(lost, []);
    assert.equal(markdown, readable, 'round-trip mode keeps them in their own fences');
    assert.deepEqual(fromMarkdown(markdown), blocks, markdown);
  }
  // The file goes in the title only when the headers do not name it.
  assert.ok(toMarkdown([{ type: 'diff', diff: DIFF, file: 'x.js' }]).startsWith('```diff\n---'));
  assert.ok(toMarkdown([{ type: 'diff', diff: '-a\n+b', file: 'notes.md' }]).startsWith('```diff title="notes.md"\n'));
  assert.ok(toMarkdown(docs[3]).startsWith('```console title="build"\n$ make\nok\n```'));
});

test('a terminal of other blocks, or with a footer, keeps its readable form', () => {
  const para = { type: 'paragraph', content: [{ type: 'text', value: 'Inside' }] };
  assert.equal(toMarkdown([{ type: 'terminal', title: 'T', children: [para] }]), '**T**\n\nInside\n');
  const withFooter = toMarkdown([{ type: 'terminal', footer: 'q to quit', children: [{ type: 'code', value: '$ top', lang: 'console' }] }]);
  assert.ok(withFooter.includes('q to quit'), withFooter);
});

test('a terminal keeps its visible title and separate entries when a single console fence would merge them', () => {
  const code = (value) => ({ type: 'code', lang: 'console', value });
  const render = (...children) => toMarkdown([{ type: 'terminal', title: 'Build log', children }]);
  assert.equal(render(code('All done.')), `**Build log**\n\n${fenced('console', 'All done.')}`);
  assert.equal(render(code('$ make'), code('All done.')), `**Build log**\n\n${fenced('console', '$ make')}\n${fenced('console', 'All done.')}`);
});
