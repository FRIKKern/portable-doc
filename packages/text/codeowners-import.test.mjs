// SPDX-License-Identifier: Apache-2.0
// fromCodeowners reads a CODEOWNERS file (codeowners-import.js) as text only: the last-match rule, a table of
// patterns, owners and notes per section in file order, unowned patterns named, GitLab sections with optional
// and approvals marks, an owners index; { } < > kept as text; and hostile files cut by the import's one work
// meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { fromCodeowners } from './codeowners-import.js';
import { format } from './formats/codeowners.js';

const GITHUB = `# This is a comment.
# Each line is a file pattern followed by one or more owners.

# The default owners.
*       @global-owner1 @global-owner2

# JavaScript belongs to the web team.
*.js    @octo-org/web docs@example.com # and the docs list
/build/logs/ @doctocat
/docs/my\\ notes/ @octocat
/apps/github
`;

const GITLAB = `* @lead

[Docs] @writers
docs/
# The guide has its own owner.
docs/guide.md @ana

^[Design][2] @design @lead
*.svg

[Database][1]
db/ @dba
`;

const words = (nodes) => nodes.map((n) => n.value).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const HEAD = 'Pattern | Owners | Note';

test('a GitHub CODEOWNERS with comments, team, user and email owners, an escaped space and an unowned pattern imports to its rule line, table and owners index', () => {
  const { doc, notices } = fromCodeowners(GITHUB, undefined, { title: 'CODEOWNERS' });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'CODEOWNERS');
  assert.deepEqual(doc.blocks.map(short), [
    'The last matching pattern wins: a path belongs to the owners of the last pattern below that matches it.',
    [
      HEAD,
      '* | @global-owner1, @global-owner2 | The default owners.',
      '*.js | @octo-org/web, docs@example.com | JavaScript belongs to the web team. and the docs list',
      '/build/logs/ | @doctocat | ',
      '/docs/my notes/ | @octocat | ',
      '/apps/github | no owner (unowned) | ',
    ],
    '# Owners',
    ['Owner | Patterns', '@doctocat | /build/logs/', '@global-owner1 | *', '@global-owner2 | *', '@octo-org/web | *.js', '@octocat | /docs/my notes/', 'docs@example.com | *.js'],
  ]);
  // Patterns are code, in the rules table and the index.
  assert.equal(doc.blocks[1].rows[0][0][0].type, 'code');
  assert.equal(doc.blocks[3].rows[0][1][0].type, 'code');
});

test('a GitLab CODEOWNERS with default owners, an optional section and approvals counts imports to a heading and table per section', () => {
  const { doc, notices } = fromCodeowners(GITLAB);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    'The last matching pattern wins within each section, and every section with a match applies.',
    [HEAD, '* | @lead | '],
    '# Docs',
    [HEAD, 'docs/ | @writers | ', 'docs/guide.md | @ana | The guide has its own owner.'],
    '# Design (optional, 2 approvals)',
    [HEAD, '*.svg | @design, @lead | '],
    '# Database (1 approval)',
    [HEAD, 'db/ | @dba | '],
    '# Owners',
    ['Owner | Patterns', '@ana | docs/guide.md', '@dba | db/', '@design | *.svg', '@lead | *, *.svg', '@writers | docs/'],
  ]);
});

test('the format takes .codeowners files and a file named CODEOWNERS through its reader; its sample imports', () => {
  assert.equal(formatOf('team.codeowners', GITHUB)?.id, 'codeowners');
  assert.equal(fileRow('codeowners'), formatOf('x.codeowners', GITHUB));
  assert.equal(format.read(GITHUB, { name: '.github/CODEOWNERS' }).doc.title, 'CODEOWNERS');
  assert.equal(format.read(GITHUB).doc.title, 'CODEOWNERS');
  const sample = format.read(format.sample);
  assert.deepEqual(sample.notices, []);
  assert.ok(validate(sample.doc).ok);
  assert.deepEqual(sample.doc.blocks.filter((b) => b.type === 'heading').map(short), ['# Design (optional, 2 approvals)', '# Owners']);
});

test('{ } < > in patterns, owners and notes stay text', () => {
  const { doc } = fromCodeowners('# Use <script>alert(1)</script> {{ here }}\n<b>{x}</b> @<i>{o}</i>\n[<s>{y}</s>]\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    'The last matching pattern wins within each section, and every section with a match applies.',
    [HEAD, '<b>{x}</b> | @<i>{o}</i> | Use <script>alert(1)</script> {{ here }}'],
    '# <s>{y}</s>',
    'No patterns in this section.',
    '# Owners',
    ['Owner | Patterns', '@<i>{o}</i> | <b>{x}</b>'],
  ]);
  const nodes = JSON.stringify(doc.blocks).match(/"type":"[a-z]+"/g);
  for (const n of new Set(nodes)) assert.ok(['"type":"paragraph"', '"type":"table"', '"type":"heading"', '"type":"text"', '"type":"code"'].includes(n), n);
});

test('100,000 rules, a rule with 50,000 owners and a 5 MB pattern end with the budget notice, each under 1 s', () => {
  const CASES = {
    rules: Array.from({ length: 100_000 }, (_, i) => `/src/p${i}/ @team${i}`).join('\n'),
    owners: `* ${Array.from({ length: 50_000 }, (_, i) => `@o${i}`).join(' ')}\n`,
    pattern: `${'a\\ '.repeat(1_700_000)} @x\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromCodeowners(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  // Under the default budget each still ends in time.
  for (const text of Object.values(CASES)) assert.ok(validate(underBudget(1000, () => fromCodeowners(text)).doc).ok);
});
