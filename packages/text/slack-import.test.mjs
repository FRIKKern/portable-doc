// SPDX-License-Identifier: Apache-2.0
// fromSlackExport reads a day of a Slack channel export (slack-import.js): a day with a thread, a file, an
// attachment, a bot message, a join and mrkdwn imports as its blocks with authors and UTC times, --thread keeps
// one thread, no url_private or token reaches the doc, other JSON is not taken for an export, and hostile
// exports stop on the import's work meter well under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from '../cli/index.js';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { IMPORT_WORK } from './import-work.js';
import { toChatMessages } from './index.js';
import { fromSlackExport } from './slack-import.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-slack-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const b = (value) => ({ type: 'strong', children: [t(value)] });
const head = (who, when) => [b(who), t(`, ${when}`)];
const message = (ts, fields) => ({ type: 'message', ts, ...fields });

const PARENT = '1712345678.000100';
const DAY = [
  message(PARENT, {
    user: 'U1',
    thread_ts: PARENT,
    reply_count: 2,
    user_profile: { real_name: 'Ana' },
    text: 'We pick *Postgres* over _Mongo_, ~maybe~ `pg`. See <https://example.com/doc?token=xoxb-1&amp;x=1|the doc>, ask <@U2> in <#C1|ops> :tada: &lt;3\n&gt; the old plan\n```\nselect 1;\n```',
  }),
  message('1712345800.000300', { user: 'U2', thread_ts: PARENT, user_profile: { real_name: 'Bo' }, text: 'Agreed, *ship it*' }),
  message('1712345690.000000', { subtype: 'bot_message', bot_id: 'B1', text: 'Deploy done' }),
  message('1712345600.000000', { subtype: 'channel_join', user: 'U3', text: '<@U3> has joined the channel' }),
  message('1712345700.000200', { user: 'U1', thread_ts: PARENT, user_profile: { real_name: 'Ana' }, text: 'Thanks' }),
  message('1712345900.000000', {
    user: 'U2',
    user_profile: { real_name: 'Bo' },
    text: 'Plan attached',
    files: [{ name: 'plan.pdf', title: 'Plan', url_private: 'https://files.slack.com/files-pri/T1-F1/plan.pdf', url_private_download: 'https://files.slack.com/files-pri/T1-F1/download/plan.pdf?t=xoxe-123', permalink: 'https://team.slack.com/files/U2/F1/plan.pdf' }],
    attachments: [{ title: 'Roadmap', text: 'Phase *one*' }],
  }),
  message('1712346000.000000', { user: 'U3', text: 'See you <!here>' }),
];
const TEXT = JSON.stringify(DAY, null, 4);

test('a day with a thread of two replies, a file, an attachment, a bot message, a join and mrkdwn imports with authors and UTC times', () => {
  const { doc, notices } = importText('export/general/2024-04-05.json', TEXT);
  assert.deepEqual(doc, {
    title: 'general',
    blocks: [
      p(...head('Ana', '2024-04-05T19:34:38Z')),
      p(t('We pick '), b('Postgres'), t(' over '), { type: 'em', children: [t('Mongo')] }, t(', '), { type: 'strike', children: [t('maybe')] }, t(' '), { type: 'code', value: 'pg' }, t('. See '), { type: 'link', href: 'https://example.com/doc?x=1', children: [t('the doc')] }, t(', ask @Bo in #ops :tada: <3')),
      { type: 'blockquote', content: [t('the old plan')] },
      { type: 'code', value: 'select 1;' },
      { type: 'blockquote', content: [b('Ana'), t(', 2024-04-05T19:35:00Z\nThanks')] },
      { type: 'blockquote', content: [b('Bo'), t(', 2024-04-05T19:36:40Z\nAgreed, '), b('ship it')] },
      p(...head('Bo', '2024-04-05T19:38:20Z')),
      p(t('Plan attached')),
      p({ type: 'link', href: 'https://team.slack.com/files/U2/F1/plan.pdf', children: [t('plan.pdf')] }),
      { type: 'callout', tone: 'info', title: 'Roadmap', content: [t('Phase '), b('one')] },
      p(...head('U3', '2024-04-05T19:40:00Z')),
      p(t('See you @here')),
    ],
  });
  assert.deepEqual(notices.map((n) => [n.code, n.kind, n.count]), [['slack_message_left_out', 'bot', 1], ['slack_message_left_out', 'join or leave', 1]]);
  assert.ok(validate(doc).ok);
  // No file address that needs a token, and no token, reaches the doc.
  assert.doesNotMatch(JSON.stringify(doc), /files-pri|url_private|xox[a-z]-|token=/);
  // The export's users name a mention; with no folder the title is the first message's first words.
  const named = fromSlackExport(TEXT, { users: [{ id: 'U2', profile: { real_name: 'Bo Lund' } }] }).doc;
  assert.equal(named.title, 'We pick Postgres over Mongo, maybe pg. See');
  assert.ok(JSON.stringify(named.blocks[1]).includes('ask @Bo Lund in #ops'));
});

test('--thread keeps the message with that ts and its replies; a ts no message has is a failure, and --thread goes with an export', async () => {
  const thread = importText('general/day.json', TEXT, { thread: PARENT }).doc;
  assert.deepEqual(thread.blocks.map((block) => block.type), ['paragraph', 'paragraph', 'blockquote', 'code', 'blockquote', 'blockquote']);
  assert.doesNotMatch(JSON.stringify(thread), /Plan attached|See you/);
  assert.match(fromSlackExport(TEXT, { thread: '1.5' }).failure.message, /no message in the export has ts 1\.5/);
  const folder = path.join(tmp, 'general');
  fs.mkdirSync(folder);
  const file = path.join(folder, '2024-04-05.json');
  fs.writeFileSync(file, TEXT);
  let out = '';
  let err = '';
  const io = { stdout: (s) => void (out += s), stderr: (s) => void (err += s), readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['import', file, '--thread', PARENT, '--json'], io), 0);
  const got = JSON.parse(out);
  assert.equal(got.doc.title, 'general');
  assert.equal(got.doc.blocks.length, 6);
  const md = path.join(tmp, 'notes.md');
  fs.writeFileSync(md, '# Notes\n');
  assert.equal(await main(['import', md, '--thread', PARENT], io), 2);
  assert.match(err, /--thread goes with a Slack channel export/);
  // convert --from slack reads the same file, titled by its channel folder.
  const doc = path.join(tmp, 'day.json');
  assert.equal(await main(['convert', file, doc, '--from', 'slack'], { ...io, stdout: () => {} }), 0);
  assert.equal(JSON.parse(fs.readFileSync(doc, 'utf8')).title, 'general');
});

test('JSON that is not a Slack export is not taken for one: a doc, a Roam page list, a TiddlyWiki list, a message array with no ts', async () => {
  for (const other of ['{"blocks":[]}', '[{"title":"Page","children":[]}]', '[{"title":"Tid","text":"words","type":"text/vnd.tiddlywiki"}]', '[{"type":"message","text":"no ts"}]', '[]']) {
    assert.equal(formatOf('a.json', other), undefined, other);
  }
  assert.equal(formatOf('a.json', TEXT)?.id, 'slack');
  // An export whose file has a title and text is still read as Slack, not as TiddlyWiki tiddlers.
  const file = path.join(tmp, 'files.json');
  fs.writeFileSync(file, JSON.stringify([message('1.0', { user: 'U1', text: 'see', files: [{ title: 'Plan', name: 'plan.pdf' }], attachments: [{ title: 'T', text: 'words' }] })]));
  let out = '';
  assert.equal(await main(['import', file, '--json'], { stdout: (s) => void (out += s), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false }), 0);
  assert.equal(JSON.parse(out).doc.blocks[0].content[0].children[0].value, 'U1');
  assert.ok(fromSlackExport('{"not": "an array"}').failure);
  assert.ok(fromSlackExport('[oops').failure);
});

// The run ends with the budget notice: the meter stopped it.
const budgetEnd = ({ doc, notices }) => {
  assert.equal(notices.at(-1).code, IMPORT_WORK.notice);
  assert.equal(notices.at(-1).path, `/blocks/${doc.blocks.length - 1}`);
};

test('hostile exports stop on the work meter under a second: 200,000 messages, 1 MB of nested quotes, a reply cycle', () => {
  const many = `[${Array.from({ length: 200_000 }, (_, i) => `{"type":"message","ts":"${i}","text":"*a*"}`).join(',')}]`;
  const read = underBudget(1000, () => fromSlackExport(many));
  budgetEnd(read);
  // Every message's words are kept: the ones the meter did not reach as `author: text` lines.
  assert.ok(read.doc.blocks.at(-1).content[0].value.endsWith('someone: *a*'));
  const quotes = JSON.stringify([message('1.0', { user: 'U1', text: `${'&gt; '.repeat(200_000)}end` })]);
  assert.ok(quotes.length > 1_000_000);
  const whole = underBudget(1000, () => fromSlackExport(quotes));
  assert.equal(whole.doc.blocks[1].type, 'blockquote');
  assert.ok(whole.doc.blocks[1].content[0].value.endsWith('> end'));
  budgetEnd(underBudget(1000, () => fromSlackExport(quotes, { limits: { budget: 2_000_000 } })));
  // Each message's thread_ts names the next one's ts, the last the first's: no reply has a top parent.
  const cycle = `[${Array.from({ length: 200_000 }, (_, i) => `{"type":"message","ts":"${i}.5","thread_ts":"${(i + 1) % 200_000}.5","text":"x"}`).join(',')}]`;
  budgetEnd(underBudget(1000, () => fromSlackExport(cycle)));
  const small = fromSlackExport(JSON.stringify([message('1.0', { thread_ts: '2.0', text: 'a' }), message('2.0', { thread_ts: '1.0', text: 'b' })]));
  assert.deepEqual(small.doc.blocks.map((block) => block.type), ['paragraph', 'paragraph', 'paragraph', 'paragraph']);
});

test("a link's words are mrkdwn: a mark toChatMessages writes inside <url|...> reads back as that mark, not as its signs", () => {
  const link = (href, ...children) => ({ type: 'link', href, children });
  const words = [
    { type: 'em', children: [t('the guide')] },
    b('ship it'),
    { type: 'strike', children: [t('old plan')] },
    { type: 'code', value: 'npm test' },
  ];
  for (const mark of words) {
    const doc = { blocks: [p(t('see '), link('https://example.com/run_book', mark))] };
    const [written] = toChatMessages(doc, { flavor: 'slack' });
    const read = fromSlackExport(JSON.stringify([message('1.0', { user: 'U1', text: written })])).doc;
    assert.deepEqual(read.blocks[1], doc.blocks[0], written);
    assert.ok(validate(read).ok);
  }
  // Words with no mark, an & and a _ inside a word stay as written; a bare <url> is its address.
  const plain = fromSlackExport(JSON.stringify([message('1.0', { user: 'U1', text: '<https://a.example/x|snake_case &amp; more> <https://b.example/>' })])).doc;
  assert.deepEqual(plain.blocks[1], p(link('https://a.example/x', t('snake_case & more')), t(' '), link('https://b.example/', t('https://b.example/'))));
  // 40,000 marked links read in linear time, each one exact.
  const many = JSON.stringify([message('1.0', { user: 'U1', text: '<https://c.example/|*a*> '.repeat(40_000) })]);
  const read = underBudget(1000, () => fromSlackExport(many));
  assert.deepEqual(read.notices, []);
  const expect = [];
  for (let i = 0; i < 40_000; i++) expect.push(link('https://c.example/', b('a')), t(' '));
  assert.deepEqual(read.doc.blocks[1], p(...expect));
});
