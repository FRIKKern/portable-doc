// SPDX-License-Identifier: Apache-2.0
// fromMan reads a roff man page (man-import.js) without running it: a page's title, sections, option table,
// example and SEE ALSO links; requests that read, write or run noticed and never acted on; what toMan writes
// of every shared case read back with its words; and hostile inputs cut by the work meter in well under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { importText } from '../cli/commands/import.js';
import { main } from '../cli/index.js';
import { fromMan } from './man-import.js';
import { toMan, toPlainText } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-man-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const t = (value) => ({ type: 'text', value });
const strong = (value) => ({ type: 'strong', children: [t(value)] });
const em = (value) => ({ type: 'em', children: [t(value)] });
const h = (value) => ({ type: 'heading', level: 1, content: [t(value)] });
const PAGE = [
  '.\\" A page for a tool',
  '.TH PACK 1 2026-12-04 "pack 1.0" "User Commands"',
  '.SH NAME',
  'pack \\- put things in a bag',
  '.SH SYNOPSIS',
  '.B pack',
  '[\\fIOPTION\\fR]... \\fIFILE\\fR...',
  '.SH OPTIONS',
  '.TP',
  '.BR \\-n ", " \\-\\-dry\\-run',
  'show what would be packed',
  '.TP',
  '\\fB\\-o\\fR \\fIbag\\fR',
  'write into \\fIbag\\fR',
  '.SH EXAMPLES',
  '.EX',
  'pack \\-n shirt.txt',
  '.EE',
  '.SH SEE ALSO',
  '.BR bag (1),',
  '.BR zip (1)',
  '.UR https://example.com/pack',
  'the home page',
  '.UE .',
  '',
].join('\n');
const SEE_ALSO = {
  type: 'paragraph',
  content: [
    { type: 'link', href: './bag.1', children: [strong('bag'), t('(1)')] }, t(', '), strong('zip'), t('(1) '),
    { type: 'link', href: 'https://example.com/pack', children: [t('the home page')] }, t('.'),
  ],
};

test('a page reads to its title and date, NAME, SYNOPSIS and OPTIONS headings, an option table, an example and SEE ALSO links', () => {
  const { doc, notices } = fromMan(PAGE, undefined, { beside: (name) => name === 'bag.1' });
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc, {
    title: 'PACK(1)',
    meta: { date: '2026-12-04' },
    blocks: [
      h('NAME'),
      { type: 'paragraph', content: [t('pack - put things in a bag')] },
      h('SYNOPSIS'),
      { type: 'paragraph', content: [strong('pack'), t(' ['), em('OPTION'), t(']... '), em('FILE'), t('...')] },
      h('OPTIONS'),
      {
        type: 'table',
        rows: [
          [[strong('-n'), t(', '), strong('--dry-run')], [t('show what would be packed')]],
          [[strong('-o'), t(' '), em('bag')], [t('write into '), em('bag')]],
        ],
      },
      h('EXAMPLES'),
      { type: 'code', value: 'pack -n shirt.txt' },
      h('SEE ALSO'),
      SEE_ALSO,
    ],
  });
  assert.deepEqual(notices, []);
  assert.equal(importText('pack.1', PAGE).doc.title, 'PACK(1)');
  // A .1 file that does not open as a man page is Markdown.
  assert.equal(importText('notes.1', '# Notes\n').doc.blocks[0].type, 'heading');
});

test('import links SEE ALSO name(N) to name.N only when that page sits beside the file', async () => {
  fs.writeFileSync(path.join(tmp, 'pack.1'), PAGE);
  fs.writeFileSync(path.join(tmp, 'bag.1'), '.TH BAG 1\n');
  const out = path.join(tmp, 'pack.json');
  const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['import', path.join(tmp, 'pack.1'), '-o', out], io), 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')).blocks.at(-1), SEE_ALSO);
  // Read from text alone (MCP import, the playground), no page is looked for.
  assert.equal(JSON.stringify(importText('pack.1', PAGE).doc).includes('./bag.1'), false);
});

test('bullets, numbers and [x] tags make lists, an .RS after an item nests in it, and mdoc keeps its words', () => {
  const list = fromMan('.TH X 1\n.IP \\(bu 2\none\n.RS\n.IP 1. 3\ninner\n.RE\n.IP \\(bu 2\ntwo\n.PP\n.IP [x] 4\ndone\n.IP "[ ]" 4\nnot yet\n').doc;
  assert.deepEqual(list.blocks, [
    {
      type: 'list', ordered: false,
      items: [{ content: [t('one')], children: [{ type: 'list', ordered: true, items: [{ content: [t('inner')] }] }] }, { content: [t('two')] }],
    },
    { type: 'list', ordered: false, task: true, items: [{ content: [t('done')], checked: true }, { content: [t('not yet')], checked: false }] },
  ]);
  const { doc, notices } = fromMan('.Dd June 3, 2020\n.Dt LS 1\n.Sh NAME\n.Nm ls\n.Nd list files\n.Sh EXAMPLES\n.Bd -literal\nls -l\n.Ed\n');
  assert.equal(doc.title, 'LS(1)');
  assert.deepEqual(doc.blocks, [h('NAME'), { type: 'paragraph', content: [t('ls list files')] }, h('EXAMPLES'), { type: 'code', value: 'ls -l' }]);
  assert.deepEqual(notices.map((n) => [n.code, n.kind]), [['man_macro_kept', 'Nm'], ['man_macro_kept', 'Nd']]);
});

test('.so, .sy, .mso and the other requests are never acted on, and .de defines nothing: a notice each, words kept', () => {
  const { doc, notices } = fromMan('.TH X 1\n.so /etc/passwd\n.sy touch ran.txt\n.mso an.tmac\n.de xx\n.xx\n..\n.xx\nKept words.\n.ds nm Name\n');
  assert.deepEqual(doc.blocks, [{ type: 'code', value: '.xx' }, { type: 'paragraph', content: [t('Kept words. nm Name')] }]);
  assert.deepEqual(notices.map((n) => [n.code, n.kind, n.line]), [
    ['man_request_not_run', 'so', 2], ['man_request_not_run', 'sy', 3], ['man_request_not_run', 'mso', 4],
    ['man_macro_kept', 'de', 5], ['man_macro_kept', 'xx', 8], ['man_macro_kept', 'ds', 10],
  ]);
  // The reader reads no file, runs nothing and fetches nothing: it imports no Node module and calls no fetch.
  const source = fs.readFileSync(new URL('man-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from 'node:|\bfetch\(|\bimport\(|\brequire\(|\bprocess\./);
});

const words = (s) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
test('what toMan writes of every shared case imports back valid, with every word it wrote', async () => {
  const lost = [];
  for (const { name, blocks } of await fixtureCases()) {
    const man = toMan({ blocks });
    const { doc } = fromMan(man);
    assert.ok(validate(doc).ok, name);
    const written = words(man);
    const got = words(`${toPlainText(doc.blocks)} ${doc.title ?? ''}`);
    for (const w of words(toPlainText(blocks))) if (written.has(w) && !got.has(w)) lost.push(`${name}: ${w}`);
  }
  assert.deepEqual(lost, []);
});

test('60,000 nested .RS, a .de that calls itself and a 4 MB line of escapes end with the budget notice, each under 1 s', () => {
  const hostile = {
    nested: `.TH X 1\n${'.RS\n'.repeat(60_000)}x\n${'.RE\n'.repeat(60_000)}`,
    macro: `.TH X 1\n.de xx\n.xx\n..\n${'.xx\n'.repeat(300_000)}`,
    escapes: `.TH X 1\n${'\\fB\\-\\fR\\-'.repeat(400_000)}\n`,
  };
  for (const [name, text] of Object.entries(hostile)) {
    for (const limits of [undefined, { budget: 1_000_000 }]) {
      const { doc, notices } = underBudget(1000, () => fromMan(text, limits));
      assert.ok(validate(doc).ok, name);
      // Under the default budget the self-calling macro is read whole: each call keeps its words, none runs.
      if (limits || name !== 'macro') assert.equal(notices.at(-1).code, 'import_work_spent', name);
    }
  }
  assert.deepEqual(fromMan(hostile.macro).notices.map((n) => n.kind), ['de', 'xx']);
});
