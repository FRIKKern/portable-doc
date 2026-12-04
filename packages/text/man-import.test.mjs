// SPDX-License-Identifier: Apache-2.0
// fromMan reads a roff man page (man-import.js): headings, an option table, code, marks and links; a SEE
// ALSO page beside the input is a link; toMan's pages read back with their words; requests that read or run
// are never acted on; and hostile pages stop on the import's work meter well under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from '../cli/index.js';
import { importText } from '../cli/commands/import.js';
import { fromMan } from './man-import.js';
import { toMan } from './man.js';

const t = (value) => ({ type: 'text', value });
const b = (value) => ({ type: 'strong', children: [t(value)] });
const h2 = (value) => ({ type: 'heading', level: 2, content: [t(value)] });
const PAGE = [
  '.\\" pack.1', '.TH PACK 1 "2026-12-04" "pack 1.0"', '.SH NAME', 'pack \\- fill a bag', '.SH SYNOPSIS', '.B pack', '[\\fB\\-v\\fR] \\fIlist\\fR',
  '.SH OPTIONS', '.TP', '.B \\-v', 'Say each item \\(em as it goes in.', '.IP "\\-q" 4', 'Say nothing.',
  '.SH EXAMPLES', '.EX', 'pack \\-v water', '.EE', 'See', '.UR https://example.com/pack', 'the guide', '.UE .',
  '.SH SEE ALSO', '.BR tar (1),', '.BR unpack (1)', '',
].join('\n');
const SEE = { type: 'paragraph', content: [t('tar(1), '), { type: 'link', href: './unpack.1', children: [t('unpack(1)')] }] };

test('a page with .TH, NAME, SYNOPSIS, .TP options, an .EX example and SEE ALSO imports to headings, an option table, code and links', () => {
  const asked = [];
  const { doc, notices } = fromMan(PAGE, { beside: (file) => asked.push(file) && file === 'unpack.1' });
  assert.deepEqual(doc, {
    title: 'PACK',
    meta: { date: '2026-12-04' },
    blocks: [
      h2('NAME'), { type: 'paragraph', content: [t('pack - fill a bag')] },
      h2('SYNOPSIS'), { type: 'paragraph', content: [b('pack'), t(' ['), b('-v'), t('] '), { type: 'em', children: [t('list')] }] },
      h2('OPTIONS'), { type: 'table', rows: [[[b('-v')], [t('Say each item — as it goes in.')]], [[t('-q')], [t('Say nothing.')]]] },
      h2('EXAMPLES'), { type: 'code', value: 'pack -v water' },
      { type: 'paragraph', content: [t('See '), { type: 'link', href: 'https://example.com/pack', children: [t('the guide')] }, t('.')] },
      h2('SEE ALSO'), SEE,
    ],
  });
  assert.deepEqual([notices, asked], [[], ['tar.1', 'unpack.1']]);
  assert.ok(validate(doc).ok);
  // import tells a page by its ending and its .TH; a .1 that opens otherwise is Markdown.
  assert.deepEqual(importText('pack.1', PAGE).doc.blocks[0], h2('NAME'));
  assert.equal(importText('notes.1', '# Notes\n').doc.blocks[0].type, 'heading');
});

test('portable-doc import links a SEE ALSO page only when its file sits beside the input', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-man-'));
  try {
    fs.writeFileSync(path.join(dir, 'pack.1'), PAGE);
    fs.writeFileSync(path.join(dir, 'unpack.1'), '.TH UNPACK 1\n');
    const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await main(['import', path.join(dir, 'pack.1'), '-o', path.join(dir, 'pack.json')], io), 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8')).blocks.at(-1), SEE);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("toMan's page imports back with every word", () => {
  const doc = {
    title: 'harbour',
    blocks: [
      { type: 'heading', level: 1, content: [t('Harbour guide')] }, { type: 'paragraph', content: [t('Tide tables and '), b('moorings'), t('.')] },
      { type: 'heading', level: 2, content: [t('Rules')] }, { type: 'list', ordered: false, items: [[t('No wake')], [t('Fenders out')]] },
      { type: 'code', value: '.dock --slow\nberth 4' }, { type: 'blockquote', content: [t('Keep the channel clear')] },
      { type: 'table', head: [[t('Berth')], [t('Depth')]], rows: [[[t('North')], [t('three metres')]]] },
    ],
  };
  const words = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const all = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (k === 'type' ? [] : all(x))) : []);
  const back = fromMan(toMan(doc)).doc;
  const got = new Set(words(all(back.blocks).join(' ')));
  assert.deepEqual(words(all(doc.blocks).join(' ')).filter((w) => !got.has(w)), []);
  assert.ok(back.blocks.some((x) => x.type === 'code' && x.value === '.dock --slow\nberth 4'));
});

test('.so and .sy give notices and read or run nothing; .de and .ds are never expanded', () => {
  const page = '.TH X 1\n.so /etc/passwd\n.sy touch /tmp/pd-man-ran\n.ds W words\n.de xx\n.so inside\n..\n.xx\nend \\*W\n';
  const asked = [];
  const { doc, notices } = fromMan(page, { beside: (file) => asked.push(file) });
  assert.deepEqual(asked, []);
  assert.equal(fs.existsSync('/tmp/pd-man-ran'), false);
  assert.deepEqual(notices.map((n) => [n.code, n.kind, n.line]), [['include_not_followed', 'so', 2], ['include_not_followed', 'sy', 3], ['markup_kept_as_text', 'ds', 4], ['markup_kept_as_text', 'de', 5], ['markup_kept_as_text', 'xx', 8]]);
  assert.deepEqual(doc.blocks.map((x) => x.content[0].value), ['.so /etc/passwd', '.sy touch /tmp/pd-man-ran', 'end']);
});

test('hostile pages end under 1 s with a budget notice', () => {
  const ends = (page, budget) => {
    const { doc, notices } = underBudget(1000, () => fromMan(page, { limits: { budget }, beside: () => false }));
    assert.equal(notices.at(-1).code, 'import_work_spent');
    assert.ok(validate(doc).ok);
  };
  ends(`.TH X 1\n${'.RS\n'.repeat(60_000)}deep\n${'.TP\n.B x\ny\n'.repeat(20_000)}`, 1_000_000);
  ends(`.TH X 1\n.de xx\n.xx\n..\n${'.xx\n'.repeat(200_000)}`, 1_000_000);
  const line = '\\(em\\fB\\[u00E9]\\fR\\-'.repeat(200_000);
  assert.ok(line.length >= 4_000_000);
  ends(`.TH X 1\n.SH SEE ALSO\n${'a(1) '.repeat(100_000)}\n${line}\n`, 2_000_000);
  // On the whole budget a 4 MB line of escapes is read, every character.
  const whole = underBudget(1000, () => fromMan(`.TH X 1\n${'\\(em'.repeat(1_000_000)}\n`));
  assert.deepEqual(whole, { doc: { title: 'X', blocks: [{ type: 'paragraph', content: [t('—'.repeat(1_000_000))] }] }, notices: [] });
});
