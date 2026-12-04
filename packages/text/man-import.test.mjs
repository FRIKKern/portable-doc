// SPDX-License-Identifier: Apache-2.0
// fromMan: a man page's headings, option table, code and links; what toMan writes read back with its words;
// requests that run or read never acted on; hostile pages ended by the work meter, each under 1 s.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { fromMan } from './man-import.js';
import { toMan, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const PAGE = [
  '.\\" a comment', '.TH PACK 1 2026-12-04 "pack 2.0"', '.SH NAME', 'pack \\- fill a bag',
  '.SH SYNOPSIS', '.B pack', '[\\fIoptions\\fR] \\fIfile\\fR',
  '.SH OPTIONS', '.TP', '.BR \\-v ", " \\-\\-verbose', 'Say more \\(em much more.',
  '.TP', '.B \\-q', 'Say less.',
  '.SH EXAMPLES', '.EX', 'pack \\-v bag.txt', '.EE',
  'See', '.UR https://example.com/pack', 'the pack site', '.UE .',
  '.SH SEE ALSO', '.BR unpack (1),', '.BR tar (1)',
  '',
].join('\n');

test('a page with .TH, NAME, SYNOPSIS, .TP options, an .EX example and SEE ALSO imports to headings, an option table, code and links', () => {
  const { doc, notices } = fromMan(PAGE, undefined, { beside: (name) => name === 'unpack.1' });
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'PACK');
  assert.deepEqual(doc.meta, { date: '2026-12-04', version: 'pack 2.0' });
  const [name, desc, synopsis, usage, options, table, examples, code, see, seeAlso, links] = doc.blocks;
  assert.deepEqual([name, synopsis, options, examples, seeAlso].map((b) => [b.type, b.content[0].value]), ['NAME', 'SYNOPSIS', 'OPTIONS', 'EXAMPLES', 'SEE ALSO'].map((w) => ['heading', w]));
  assert.deepEqual(desc.content, [t('pack - fill a bag')]);
  assert.deepEqual(usage.content, [{ type: 'strong', children: [t('pack')] }, t(' ['), { type: 'em', children: [t('options')] }, t('] '), { type: 'em', children: [t('file')] }]);
  assert.deepEqual(table.rows, [
    [[{ type: 'strong', children: [t('-v')] }, t(', '), { type: 'strong', children: [t('--verbose')] }], [t('Say more — much more.')]],
    [[{ type: 'strong', children: [t('-q')] }], [t('Say less.')]],
  ]);
  assert.deepEqual(code, { type: 'code', value: 'pack -v bag.txt' });
  assert.deepEqual(see.content, [t('See '), { type: 'link', href: 'https://example.com/pack', children: [t('the pack site')] }, t('.')]);
  // unpack.1 sits beside the page, tar.1 does not.
  assert.deepEqual(links.content, [{ type: 'link', href: './unpack.1', children: [t('unpack(1)')] }, t(', tar(1)')]);
});

test('.so, .sy and kin are never acted on and give one notice each; a .de is not expanded; nothing is fetched or read', () => {
  const { doc, notices } = fromMan('.TH X 1\n.so /etc/passwd\n.sy rm -rf /\n.sy echo\n.de XX\n.XX\n..\n.XX Kept words\n.Nm\n');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('Kept words')] }]);
  assert.deepEqual(notices.map((n) => [n.code, n.kind]), [['man_request_not_run', 'so'], ['man_request_not_run', 'sy'], ['man_macro_not_expanded', 'de'], ['man_macro_kept', 'XX'], ['man_macro_kept', 'Nm']]);
  const source = fs.readFileSync(new URL('man-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from 'node:|\bfetch\(|\bimport\(|\brequire\(/);
});

const words = (s) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
test('what toMan writes of every shared case imports back valid, with every word it wrote', async () => {
  const lost = [];
  for (const { name, blocks } of await fixtureCases()) {
    const man = toMan({ blocks });
    const { doc } = fromMan(man);
    assert.ok(validate(doc).ok, name);
    const written = words(man.replace(/\\(?:f\[\w*\]|\[\w+\]|&)/g, ' '));
    const got = words(`${toPlainText(doc.blocks)} ${doc.title ?? ''}`);
    for (const w of words(toPlainText(blocks))) if (written.has(w) && !got.has(w)) lost.push(`${name}: ${w}`);
  }
  assert.deepEqual(lost, []);
});

test('60,000 nested .RS, a .de that calls itself and a 4 MB line of escapes end under 1 s, with the budget notice past it', () => {
  const hostile = {
    nested: `.TH X 1\n${'.IP \\(bu\nx\n.RS\n'.repeat(60_000)}`,
    calls: `.TH X 1\n.de X\n.X\n.X\n..\n${'.X\n'.repeat(100_000)}`,
    escapes: `.TH X 1\n${'\\(em\\[rs]\\fB\\[\\*(xx'.repeat(250_000)}\n`,
  };
  for (const [name, text] of Object.entries(hostile)) {
    for (const limits of [undefined, { budget: 200_000 }]) {
      const { doc, notices } = underBudget(1000, () => fromMan(text, limits));
      assert.ok(validate(doc).ok, name);
      if (limits) assert.equal(notices.at(-1).code, 'import_work_spent', name);
    }
  }
});
