// SPDX-License-Identifier: Apache-2.0
// fromBrewfile reads a Homebrew Brewfile (brewfile-import.js): a table per kind with options and notes, a tap
// address's user and password hidden, other Ruby listed as runtime code and never run; { } < > kept as text;
// and hostile files cut by the import's work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { RUNTIME, fromBrewfile, scanRubyEscape, tokens } from './brewfile-import.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `## ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content);

const FILE = `# My laptop.

tap "homebrew/cask-fonts"
# Private formulae.
tap "me/private", "https://me:ghp_s3cretToken@github.com/me/homebrew-private.git"
brew "git"
brew "postgresql@16", restart_service: :changed, link: true # the database
brew "vim", args: ["with-lua", "HEAD"], conflicts_with: ["macvim"],
  start_service: true
cask_args appdir: "~/Applications", require_sha: true
cask "firefox", args: { appdir: "/Applications" }
mas "Xcode", id: 497799835
vscode "ms-python.python"
whalebrew "whalebrew/wget"
if OS.mac?
  brew "trash"
end
brew "jq" if ENV["WORK"]
name = \`whoami\`
`;

test('a Brewfile imports to a table per kind with options and notes; the token is hidden and other Ruby is listed, never run', () => {
  const { doc, notices } = fromBrewfile(FILE, undefined, { title: 'Brewfile' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Brewfile');
  assert.deepEqual(doc.blocks.map(short), [
    '## Taps',
    ['Tap | Address | Options | Note', '`homebrew/cask-fonts` |  |  | ', '`me/private` | [https://github.com/me/homebrew-private.git](https://github.com/me/homebrew-private.git) (user and password hidden) |  | Private formulae.'],
    '## Formulae',
    ['Formula | Options | Note', '`git` |  | ', '`postgresql@16` | restart_service: changed; link: true | the database', '`vim` | args: with-lua, HEAD; conflicts_with: macvim; start_service: true | '],
    '## Casks',
    'Cask options for every cask: appdir: ~/Applications; require_sha: true',
    ['Cask | Options | Note', '`firefox` | args: appdir: /Applications | '],
    '## App Store',
    ['App | ID | Options | Note', '`Xcode` | 497799835 |  | '],
    '## VS Code extensions',
    ['Extension | Options | Note', '`ms-python.python` |  | '],
    '## Whalebrew',
    ['Image | Options | Note', '`whalebrew/wget` |  | '],
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Brewfile words. They were not run, so what they would install is not in the tables above.',
    ['`if OS.mac?`', '`brew "trash"`', '`end`', '`brew "jq" if ENV["WORK"]`', '`name = `whoami``'],
  ]);
  assert.ok(!JSON.stringify(doc).includes('s3cretToken'));
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[RUNTIME, 15]]);
  // *.brewfile is taken by its ending; a file named Brewfile by --from brewfile, titled by its name.
  assert.equal(formatOf('setup/work.brewfile', '')?.id, 'brewfile');
  assert.equal(fileRow('brewfile').read('brew "git"', { name: 'dotfiles/Brewfile' }).doc.title, 'Brewfile');
});

test('{ } < > in names, options and notes stay text, and "#{…}" is runtime code', () => {
  const { doc } = fromBrewfile('# Use <script>alert(1)</script> {{ x }}\nbrew "<b>{v}</b>", args: ["<i>"]\nbrew "a#{b}"\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short).slice(0, 2), ['## Formulae', ['Formula | Options | Note', '`<b>{v}</b>` | args: <i> | Use <script>alert(1)</script> {{ x }}']]);
  assert.deepEqual(short(doc.blocks.at(-1)), ['`brew "a#{b}"`']);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', '"type":"code"', `"type":"${b.type}"`].includes(n), n);
});

test('a tap with user and password in its address inside an if block is listed as runtime code with them left out', () => {
  const { doc } = fromBrewfile('if OS.mac?\n  tap "acme/private", "https://bot:s3cret@git.example.com/acme/homebrew-private.git"\nend\n');
  assert.ok(validate(doc).ok);
  assert.ok(!JSON.stringify(doc).includes('s3cret'));
  assert.ok(!JSON.stringify(doc).includes('bot:'));
  assert.deepEqual(short(doc.blocks.at(-1)), ['`if OS.mac?`', '`tap "acme/private", "https://git.example.com/acme/homebrew-private.git"`', '`end`']);
});

test('100,000 entries, a 5 MB string and an args array of 50,000 items end with the budget notice, each under 1 s', () => {
  const CASES = {
    entries: Array.from({ length: 100_000 }, (_, i) => `brew "f${i}"`).join('\n'),
    string: `brew "${'x'.repeat(5_000_000)}"\n`,
    args: `brew "x", args: [${Array.from({ length: 50_000 }, (_, i) => `"a${i}"`).join(', ')}]\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromBrewfile(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this Brewfile was not read: the import's work budget ran out.", name);
    // Under the default budget each is read to its end, still under 1 s.
    underBudget(1000, () => fromBrewfile(text));
  }
});

test('Ruby control, bell, backspace, escape, octal and spaced unicode escapes decode linearly in double-quoted strings', () => {
  const cases = [
    [String.raw`"\cI"`, '\t'],
    [String.raw`"\C-i"`, '\t'],
    [String.raw`"\c\\"`, '\x1c'],
    [String.raw`"\C-\\"`, '\x1c'],
    [String.raw`"\c?"`, '\x7f'],
    [String.raw`"\a\b\e\f\n\r\s\t\v"`, '\x07\b\x1b\f\n\r \t\v'],
    [String.raw`"\411\400\440"`, '\t\x00 '],
    [String.raw`"\u{ 9 20 }"`, '\t '],
  ];
  for (const [literal, expected] of cases) {
    assert.deepEqual(tokens(literal), [['s', expected]], literal);
  }
});

test('Ruby meta, control-meta, escaped control-? and scanRubyEscape match Ruby escape boundaries', () => {
  const cases = [
    [String.raw`"\M-a"`, '\xe1'],
    [String.raw`"\M-\""`, '\xa2'],
    [String.raw`"\M-""`, '\xa2'],
    [String.raw`"\c\M-a"`, '\x81'],
    [String.raw`"\C-\M-a"`, '\x81'],
    [String.raw`"\M-\ca"`, '\x81'],
    [String.raw`"\M-\C-a"`, '\x81'],
    [String.raw`"\c\?"`, '\x1f'],
    [String.raw`"\C-\?"`, '\x1f'],
    [String.raw`"\c?"`, '\x7f'],
    [String.raw`"\C-?"`, '\x7f'],
    [String.raw`"\M-\c?"`, '\xff'],
    [String.raw`"\M-\c\?"`, '\x9f'],
    [String.raw`"\C-\M-?"`, '\x9f'],
    [String.raw`"\c\x49"`, '\t'],
    [String.raw`"\C-\x49"`, '\t'],
    [String.raw`"\c\111"`, '\t'],
  ];
  for (const [literal, expected] of cases) {
    assert.deepEqual(tokens(literal), [['s', expected]], literal);
    assert.equal(scanRubyEscape(literal, 1, literal.length), literal.length - 1, literal);
  }
  assert.deepEqual(tokens(String.raw`"\M-\"", :api_key => "val"`), [
    ['s', '\xa2'],
    ['p', ','],
    ['y', 'api_key'],
    ['p', '=>'],
    ['s', 'val'],
  ]);
});
