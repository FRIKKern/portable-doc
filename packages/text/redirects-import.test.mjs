// SPDX-License-Identifier: Apache-2.0
// fromRedirects reads a Netlify or Cloudflare Pages _redirects file (redirects-import.js): each rule in file order
// with its status in words, forced flag, conditions and splat and placeholder use; external destinations as safe
// links; secrets, cookie values and URL credentials hidden; a shadowed rule and an unaccepted status flagged;
// { } < > kept as text; and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { SHADOWED, STATUS, SYNTAX, fromRedirects } from './redirects-import.js';

const REDIRECTS = `# Old home.
/home  /  301
/blog/*  /news/:splat  302!
/app/*  /index.html  200
/news/:year/:month/:slug  /posts/:year/:slug
/store id=:id  /products/:id  301
/  /fr  302  Country=fr Language=fr
/docs/*  https://docs.example.com/:splat  200
/partner  https://user:pa55word@partner.example.com/in?api_key=abc123secret&from=us  301
/beta  /beta-app  302  Cookie=ab_test,session=xyz789cookie
/home  /start  301
/gone  /  999
/lonely
`;

const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.value)).join('');
const short = (b) => (b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));

test('a _redirects file imports to its rules in file order, statuses in words, links, hidden secrets and notices', () => {
  const { doc, notices } = fromRedirects(REDIRECTS, undefined, { title: '_redirects' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '_redirects');
  assert.deepEqual(doc.blocks.map(short), [
    'Rules apply top to bottom: the first rule that matches a request wins.',
    [
      'Source | Destination | Status | Forced | Conditions | Note',
      '`/home` | `/` | 301 permanent redirect |  |  | Old home.',
      '`/blog/*` | `/news/:splat` | 302 temporary redirect | yes |  | the * splat goes on as :splat',
      '`/app/*` | `/index.html` | 200 rewrite (URL stays) |  |  | the * splat is not passed on',
      '`/news/:year/:month/:slug` | `/posts/:year/:slug` | 301 permanent redirect (default) |  |  | :year, :slug passed on; :month not used',
      '`/store id=:id` | `/products/:id` | 301 permanent redirect |  |  | :id passed on',
      '`/` | `/fr` | 302 temporary redirect |  | `Country=fr Language=fr` | ',
      '`/docs/*` | `https://docs.example.com/:splat` | 200 proxy (URL stays) |  |  | the * splat goes on as :splat',
      '`/partner` | [https://(hidden)@partner.example.com/in?api_key=(hidden)&from=us](https://partner.example.com/in?api_key=(hidden)&from=us) | 301 permanent redirect |  |  | ',
      '`/beta` | `/beta-app` | 302 temporary redirect |  | `Cookie=ab_test,session=(hidden)` | ',
      '`/home` | `/start` | 301 permanent redirect |  |  | never matches: line 2 comes first',
      '`/gone` | `/` | 999 not accepted |  |  | status 999 is not accepted',
    ],
  ]);
  for (const secret of ['pa55word', 'abc123secret', 'xyz789cookie']) assert.equal(JSON.stringify(doc).includes(secret), false, secret);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[SHADOWED, 11], [STATUS, 12], [SYNTAX, 13]]);
  assert.equal(formatOf('site.redirects', REDIRECTS)?.id, 'redirects');
  assert.equal(formatOf('site.redirects', REDIRECTS).read(REDIRECTS, { name: 'public/_redirects' }).doc.title, '_redirects');
});

test('a rule with conditions shadows nothing, and a query match is part of the source', () => {
  const { notices } = fromRedirects('/ /en 302 Language=en\n/ /home 301\n/store id=:id /a\n/store /b\n/store id=:id /c\n');
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[SHADOWED, 5]]);
  // An unsafe external address stays code, never a link.
  const { doc } = fromRedirects('/x  javascript://alert(1)  301\n');
  assert.deepEqual(doc.blocks[1].rows[0][1], [{ type: 'code', value: 'javascript://alert(1)' }]);
});

test('{ } < > in sources, destinations, conditions and comments stay text', () => {
  const text = '# Says <script>alert(1)</script> {x}\n/<b>{{a}}</b>  /<img/src=x>  301  Role=<admin>,{b}\n';
  const { doc } = fromRedirects(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks[1].rows.map((r) => r.map(words).join(' | ')), ['`/<b>{{a}}</b>` | `/<img/src=x>` | 301 permanent redirect |  | `Role=<admin>,{b}` | Says <script>alert(1)</script> {x}']);
  for (const row of doc.blocks[1].rows) for (const c of row) assert.ok(c.every((n) => n.type === 'text' || n.type === 'code'));
});

test('100,000 rules, a 5 MB source and 50,000 conditions on one line end with the budget notice, each under 1 s', () => {
  const CASES = {
    rules: Array.from({ length: 100_000 }, (_, i) => `/old/${i}/* /new/${i}/:splat 301\n`).join(''),
    source: `/${'a'.repeat(5_000_000)} /b 301\n`,
    conditions: `/ /x 302 ${Array.from({ length: 50_000 }, (_, i) => `Country=c${i}`).join(' ')}\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromRedirects(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  // What was read before the cut is kept.
  assert.ok(fromRedirects(CASES.rules, { budget: 100_000 }).doc.blocks[1].rows.length > 100);
  // Under the default budget each ends in time.
  for (const text of Object.values(CASES)) assert.ok(validate(underBudget(1000, () => fromRedirects(text)).doc).ok);
});
