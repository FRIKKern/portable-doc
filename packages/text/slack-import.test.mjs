// SPDX-License-Identifier: Apache-2.0
// fromSlackExport reads a Slack channel export's day file: messages in ts order led by author and UTC
// time, mrkdwn marks, links, mentions, a thread's replies as quotes, files by name with url_private
// dropped, attachments as callouts, bot messages and joins left out with a notice each; --thread keeps
// one thread; hostile exports end on the import's one work meter. Synthetic messages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { IMPORT_WORK, fromSlackExport } from './index.js';

const t = (value) => ({ type: 'text', value });
const who = (name, time) => [{ type: 'strong', children: [t(name)] }, t(` ${time}`)];
const PARENT = '1700000000.000100';

const DAY = [
  { type: 'message', ts: '1700000300.000100', user: 'U2', text: 'Notes in <https://example.com/notes?t=xoxe-secret&amp;page=2|the notes> and :tada:', files: [{ name: 'plan.pdf', url_private: 'https://files.slack.com/files-pri/T1-F1/plan.pdf', url_private_download: 'https://files.slack.com/files-pri/T1-F1/download/plan.pdf', permalink: 'https://example.slack.com/files/U2/F1/plan.pdf' }] },
  { type: 'message', subtype: 'channel_join', ts: '1699999990.000100', user: 'U3', text: '<@U3> has joined the channel' },
  { type: 'message', ts: PARENT, thread_ts: PARENT, user: 'U1', user_profile: { real_name: 'Ana Berg' }, text: 'Should we ship on *Friday* or _Monday_? cc <@U2>' },
  { type: 'message', ts: '1700000120.000100', thread_ts: PARENT, user: 'U1', text: 'Decided: `v2.1` ships Friday.' },
  { type: 'message', ts: '1700000060.000100', thread_ts: PARENT, user: 'U2', user_profile: { real_name: 'Ola Lind' }, text: 'Friday, ~Monday~ is a holiday.' },
  { type: 'message', subtype: 'bot_message', ts: '1700000400.000100', bot_id: 'B1', text: 'Build passed' },
  { type: 'message', ts: '1700000500.000100', user: 'U1', text: '> Ship it\nOn it.\n```npm run release```', attachments: [{ title: 'Release checklist', text: 'Tag, build, *publish*' }] },
];
const TEXT = JSON.stringify(DAY);

test('a day of messages imports in ts order, each led by its author and UTC time, its thread as quotes, its file and attachment kept', () => {
  const out = fromSlackExport(TEXT, { name: 'export/general/2023-11-14.json' });
  assert.equal(out.doc.title, 'general');
  assert.deepEqual(out.doc.blocks, [
    { type: 'paragraph', content: who('Ana Berg', '2023-11-14T22:13:20Z') },
    { type: 'paragraph', content: [t('Should we ship on '), { type: 'strong', children: [t('Friday')] }, t(' or '), { type: 'em', children: [t('Monday')] }, t('? cc @Ola Lind')] },
    { type: 'blockquote', content: [{ type: 'strong', children: [t('Ola Lind')] }, t(' 2023-11-14T22:14:20Z\nFriday, '), { type: 'strikethrough', children: [t('Monday')] }, t(' is a holiday.')] },
    { type: 'blockquote', content: [{ type: 'strong', children: [t('Ana Berg')] }, t(' 2023-11-14T22:15:20Z\nDecided: '), { type: 'code', value: 'v2.1' }, t(' ships Friday.')] },
    { type: 'paragraph', content: who('Ola Lind', '2023-11-14T22:18:20Z') },
    { type: 'paragraph', content: [t('Notes in '), { type: 'link', href: 'https://example.com/notes?page=2', children: [t('the notes')] }, t(' and :tada:')] },
    { type: 'paragraph', content: [t('File: '), { type: 'link', href: 'https://example.slack.com/files/U2/F1/plan.pdf', children: [t('plan.pdf')] }] },
    { type: 'paragraph', content: who('Ana Berg', '2023-11-14T22:21:40Z') },
    { type: 'blockquote', content: [t('Ship it')] },
    { type: 'paragraph', content: [t('On it.')] },
    { type: 'code', value: 'npm run release' },
    { type: 'callout', tone: 'info', title: 'Release checklist', content: [t('Tag, build, '), { type: 'strong', children: [t('publish')] }] },
  ]);
  assert.deepEqual(out.notices, [
    { code: 'slack_message_left_out', path: '/blocks', kind: 'join', count: 1, fix: 'a channel join is left out' },
    { code: 'slack_message_left_out', path: '/blocks', kind: 'bot', count: 1, fix: 'a bot message is left out' },
  ]);
  assert.ok(validate(out.doc).ok);
});

test('no file address but the permalink, and no token, ever reaches the doc', () => {
  const written = JSON.stringify(fromSlackExport(TEXT));
  for (const gone of ['files-pri', 'url_private', 'xoxe', 'secret', 'Build passed']) assert.ok(!written.includes(gone), gone);
});

test('a thread option keeps only that thread, titled by its first words; an unknown thread fails', () => {
  const out = fromSlackExport(TEXT, { thread: PARENT });
  assert.equal(out.doc.title, 'Should we ship on Friday or Monday? cc');
  assert.deepEqual(out.doc.blocks.map((b) => b.type), ['paragraph', 'paragraph', 'blockquote', 'blockquote']);
  assert.deepEqual(out.notices, []);
  assert.match(fromSlackExport(TEXT, { thread: '1.0' }).failure.message, /no thread with ts 1\.0/);
});

test('mentions, channels and commands read as words, a users list names authors, and an unsafe link keeps only its words', () => {
  const text = JSON.stringify([{ type: 'message', ts: '1.5', user: 'U9', text: '<!here> see <#C1|releases> &amp; <@U8> <javascript:alert(1)|x>' }]);
  const out = fromSlackExport(text, { users: [{ id: 'U9', real_name: 'Kai Moe' }, { id: 'U8', profile: { real_name: 'Liv Ek' } }] });
  assert.deepEqual(out.doc.blocks, [{ type: 'paragraph', content: who('Kai Moe', '1970-01-01T00:00:01Z') }, { type: 'paragraph', content: [t('@here see #releases & @Liv Ek x')] }]);
});

test('a reply cycle through thread_ts stands as messages of their own, in ts order', () => {
  const cycle = JSON.stringify([
    { type: 'message', ts: '3.0', thread_ts: '1.0', user: 'U1', text: 'c' },
    { type: 'message', ts: '1.0', thread_ts: '2.0', user: 'U1', text: 'a' },
    { type: 'message', ts: '2.0', thread_ts: '3.0', user: 'U1', text: 'b' },
  ]);
  const { doc } = fromSlackExport(cycle);
  assert.deepEqual(doc.blocks.filter((_, k) => k % 2 === 1).map((b) => b.content[0].value), ['a', 'b', 'c']);
  assert.ok(doc.blocks.every((b) => b.type === 'paragraph'));
});

test('200,000 messages, a 1 MB text of nested > quotes and a 100,000-message reply cycle each end with the budget notice in under 1 s', () => {
  const many = JSON.stringify(Array.from({ length: 200_000 }, (_, k) => ({ type: 'message', ts: `${1_700_000_000 + k}.000100`, user: 'U1', text: 'm' })));
  const deep = JSON.stringify([{ type: 'message', ts: '1.0', user: 'U1', text: `${'> '.repeat(500)}deep\n`.repeat(1000) }]);
  const ring = JSON.stringify(Array.from({ length: 100_000 }, (_, k) => ({ type: 'message', ts: `${k + 1}.0`, thread_ts: `${((k + 1) % 100_000) + 1}.0`, user: 'U1', text: 'r' })));
  for (const [label, text] of [['many', many], ['deep', deep], ['ring', ring]]) {
    const out = underBudget(1000, () => fromSlackExport(text, { limits: { budget: 500_000 } }));
    assert.equal(out.notices.at(-1).code, IMPORT_WORK.notice, label);
    assert.equal(out.notices.at(-1).rule, 'budget', label);
    assert.ok(validate(out.doc).ok, label);
  }
  // The deep quote keeps every word: past the budget its text is plain, to the last line.
  const kept = fromSlackExport(deep, { limits: { budget: 500_000 } }).doc.blocks.at(-1).content.at(-1).value;
  assert.ok(kept.endsWith('deep'), kept.slice(-20));
});

test('a .json that is not a Slack export is not claimed by the row, and is no export to fromSlackExport', () => {
  for (const json of ['{"blocks":[{"type":"paragraph"}]}', '[{"title":"Page","children":[]}]', '[{"type":"paragraph","ts":"1.0"}]']) {
    assert.equal(formatOf('doc.json', json), undefined, json);
  }
  assert.equal(formatOf('general/2023-11-14.json', TEXT)?.id, 'slack');
  assert.ok(fromSlackExport('{"blocks":[]}').failure);
  assert.ok(fromSlackExport('not json').failure);
});
