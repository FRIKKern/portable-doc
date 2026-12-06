// SPDX-License-Identifier: Apache-2.0
// fromRobots reads a robots.txt (robots-import.js) as text only: the which-rule-wins line, a heading and rules
// table per group with each pattern in words, Crawl-delay, sitemaps as safe links, notices for a group with no
// rules, a rule before any User-agent and each unknown field; { } < > kept as text; and hostile files cut by the
// import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { fromRobots, ruleWords } from './robots-import.js';
import { format } from './formats/robots.js';

const ROBOTS = `Disallow: /early
# Keep every crawler out of the admin.
User-agent: *
Disallow: /admin/
# The help page is public.
Allow: /admin/help$
Disallow: /*.pdf$
Disallow: /search*q=
Crawl-delay: 5
Sitemap: https://example.com/sitemap.xml

User-agent: Googlebot
User-agent: Bingbot
Disallow:
Host: example.com
Host: example.org

User-agent: idle-bot
Sitemap: javascript:alert(1)
`;

const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content);
const WINS = 'A crawler follows the group that names it (else the group for all crawlers); within it the most specific (longest) matching rule wins, and Allow wins a tie. A path no rule matches is allowed.';

test('a robots.txt with a * group, two named bots, * and $ patterns, an empty Disallow, Crawl-delay, sitemaps and comments imports to its groups, rule words, links and notices', () => {
  const { doc, notices } = fromRobots(ROBOTS, undefined, { title: 'robots.txt' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'robots.txt');
  assert.deepEqual(doc.blocks.map(short), [
    WINS,
    '# For all crawlers',
    'Keep every crawler out of the admin.',
    [
      'Rule | Path | Matches | Note',
      'Disallow | /admin/ | paths starting /admin/ | ',
      'Allow | /admin/help$ | only the path /admin/help | The help page is public.',
      'Disallow | /*.pdf$ | paths ending .pdf | ',
      'Disallow | /search*q= | paths starting /search, then anything, then q= | ',
    ],
    'Crawl-delay: wait 5 seconds between requests.',
    '# For Googlebot and Bingbot',
    ['Rule | Path | Matches', 'Disallow |  | nothing'],
    '# For idle-bot',
    'No rules: every path is allowed.',
    '# Sitemaps',
    ['https://example.com/sitemap.xml', 'javascript:alert(1)'],
  ]);
  assert.equal(doc.blocks[3].rows[0][1][0].type, 'code');
  const [safe, unsafe] = doc.blocks.at(-1).items.map((i) => i.content[0]);
  assert.deepEqual([safe.type, safe.href], ['link', 'https://example.com/sitemap.xml']);
  assert.equal(unsafe.type, 'code');
  assert.deepEqual(
    notices.map((n) => [n.code, n.line]),
    [
      ['robots_no_rules', 18],
      ['robots_rule_outside_group', 1],
      ['robots_unknown_field', 15],
    ],
  );
});

test('rule words for everything, nothing, prefixes, endings and wildcards', () => {
  assert.deepEqual(['/', '*', '/*', '/*$', '', '/x', '/x*', '/x$', '*.php', '/a*b*c$'].map(ruleWords), [
    'everything',
    'everything',
    'everything',
    'everything',
    'nothing',
    'paths starting /x',
    'paths starting /x',
    'only the path /x',
    'paths containing .php',
    'paths starting /a, then anything, then b, then anything, then c, at the end',
  ]);
});

test('the format takes .robots files and a robots.txt through --from robots; its sample imports', () => {
  assert.equal(formatOf('site.robots', ROBOTS)?.id, 'robots');
  assert.notEqual(formatOf('robots.txt', ROBOTS)?.id, 'robots');
  assert.equal(fileRow('robots'), formatOf('x.robots', ROBOTS));
  assert.equal(format.read(ROBOTS, { name: 'public/robots.txt' }).doc.title, 'robots.txt');
  assert.equal(format.read(ROBOTS).doc.title, 'robots.txt');
  const sample = format.read(format.sample);
  assert.deepEqual(sample.notices, []);
  assert.ok(validate(sample.doc).ok);
  assert.deepEqual(sample.doc.blocks.filter((b) => b.type === 'heading').map(short), ['# For all crawlers', '# For Googlebot and Bingbot', '# Sitemaps']);
});

test('{ } < > in agents, patterns, notes and sitemaps stay text', () => {
  const { doc } = fromRobots('# Use <script>alert(1)</script> {{ here }}\nUser-agent: <b>{bot}</b>\nDisallow: /<i>{x}</i>\nSitemap: <s>{y}</s>\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    WINS,
    '# For <b>{bot}</b>',
    'Use <script>alert(1)</script> {{ here }}',
    ['Rule | Path | Matches', 'Disallow | /<i>{x}</i> | paths starting /<i>{x}</i>'],
    '# Sitemaps',
    ['<s>{y}</s>'],
  ]);
  const nodes = JSON.stringify(doc.blocks).match(/"type":"[a-z]+"/g);
  for (const n of new Set(nodes)) assert.ok(['"type":"paragraph"', '"type":"table"', '"type":"heading"', '"type":"text"', '"type":"code"', '"type":"list"', '"type":"link"'].includes(n), n);
});

test('100,000 rules, 50,000 user-agent lines in one group and a 5 MB path end with the budget notice, each under 1 s', () => {
  const CASES = {
    rules: `User-agent: *\n${Array.from({ length: 100_000 }, (_, i) => `Disallow: /p${i}/*.pdf$`).join('\n')}`,
    agents: `${Array.from({ length: 50_000 }, (_, i) => `User-agent: bot${i}`).join('\n')}\nDisallow: /\n`,
    path: `User-agent: *\nDisallow: /${'a*'.repeat(2_500_000)}\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromRobots(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  // Under the default budget each still ends in time.
  for (const text of Object.values(CASES)) assert.ok(validate(underBudget(1000, () => fromRobots(text)).doc).ok);
});
