// Duel and pipeline blocks in the text writers: a duel is a table in Markdown and email and a line
// per row in plain text, chat and the other text formats; a pipeline is a numbered list of its stages in all of them. Every
// word of both blocks is in each output.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toAsciiDoc, toChatMessages, toConfluence, toEmailHtml, toJira, toMarkdown, toPlainText } from './index.js';

const DUEL = {
  type: 'duel',
  legendA: 'Free',
  legendB: 'Pro',
  rows: [
    { label: 'Seats', valueA: '1', valueB: '10' },
    { label: 'Storage', valueA: '5', valueB: '100', unit: 'GB' },
    { label: 'Support', valueA: 'Forum', valueB: 'Email' },
  ],
};

const PIPELINE = {
  type: 'pipeline',
  nodes: [
    { kind: 'Step', title: 'Draft', detail: 'write it' },
    {},
    { title: 'Review' },
    { title: 'Publish', files: 'site/' },
    { title: 'Archive' },
  ],
};

const chat = (blocks) => ['slack', 'discord'].map((flavor) => toChatMessages(blocks, { flavor }).join('\n\n'));
/** Email's words: its tags dropped, its entities read back. */
const emailText = (blocks) => toEmailHtml(blocks).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&');
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*|\d+/gu) ?? [];

test('a duel is a three-column table in Markdown and a line per row in text and chat', () => {
  assert.equal(
    toMarkdown([DUEL]),
    '| | Free | Pro |\n| --- | --- | --- |\n| Seats | 1 | 10 |\n| Storage | 5 GB | 100 GB |\n| Support | Forum | Email |\n',
  );
  const lines = '- Seats — Free: 1 · Pro: 10\n- Storage — Free: 5 GB · Pro: 100 GB\n- Support — Free: Forum · Pro: Email';
  assert.equal(toPlainText([DUEL]), `${lines}\n`);
  for (const out of chat([DUEL])) assert.equal(out, lines);
});

test('the other text formats write a duel row as its label with each value after its legend', () => {
  for (const [name, write] of [['AsciiDoc', toAsciiDoc], ['Confluence', toConfluence], ['Jira', toJira]]) {
    const out = write([DUEL]);
    for (const row of ['Seats — Free: 1 · Pro: 10', 'Storage — Free: 5 GB · Pro: 100 GB', 'Support — Free: Forum · Pro: Email']) assert.ok(out.includes(row), `${name}: ${out}`);
  }
});

test("a duel row's change follows its values, and a blank value is left out", () => {
  const doc = [{ ...DUEL, rows: [{ label: 'Price', valueA: '0', valueB: '9', delta: '+9' }, { label: 'Ads', valueA: 'yes' }] }];
  assert.equal(toPlainText(doc), '- Price — Free: 0 · Pro: 9 · Change: +9\n- Ads — Free: yes\n');
  assert.match(toMarkdown(doc), /^\| \| Free \| Pro \| Change \|\n/);
});

test('email writes a duel as a table styled inline, with a column per legend', () => {
  const html = toEmailHtml([DUEL]);
  const table = /<table role="presentation" style="[^"]+">([\s\S]*)<\/table>/.exec(html);
  assert.ok(table, html);
  assert.deepEqual([...table[1].matchAll(/<th align="left" style="[^"]+">([^<]*)<\/th>/g)].map((m) => m[1]), ['', 'Free', 'Pro']);
  assert.deepEqual([...table[1].matchAll(/<th align="left" scope="row" style="[^"]+">([^<]*)<\/th>/g)].map((m) => m[1]), ['Seats', 'Storage', 'Support']);
  assert.deepEqual([...table[1].matchAll(/<td style="[^"]+">([^<]*)<\/td>/g)].map((m) => m[1]), ['1', '10', '5 GB', '100 GB', 'Forum', 'Email']);
  assert.doesNotMatch(html, /class=|<(?:td|th|table)>/);
});

test('a pipeline is a numbered list of its stages, skipping a node with nothing to show', () => {
  assert.equal(toMarkdown([PIPELINE]), '1. **Draft** (Step) — write it\n2. **Review**\n3. **Publish** — site/\n4. **Archive**\n');
  const lines = '1. Draft (Step) — write it\n2. Review\n3. Publish — site/\n4. Archive';
  assert.equal(toPlainText([PIPELINE]), `${lines}\n`);
  for (const out of chat([PIPELINE])) assert.equal(out, lines);
  const html = toEmailHtml([PIPELINE]);
  const items = [...html.matchAll(/<li style="[^"]+">([\s\S]*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]*>/g, ''));
  assert.deepEqual(items, ['Draft (Step) — write it', 'Review', 'Publish — site/', 'Archive']);
  assert.match(html, /<ol style="[^"]+">/);
});

test('a duel with a blank legend and a pipeline with no stage write nothing in email', () => {
  assert.equal(toEmailHtml([{ ...DUEL, legendB: ' ' }, { type: 'pipeline', nodes: [{}] }]), toEmailHtml([]));
});

test('every word of a duel and a pipeline is in Markdown, text, chat and email', () => {
  const words = wordsIn('Free Pro Seats 1 10 Storage 5 100 GB Support Forum Email Step Draft write it Review Publish site Archive');
  for (const [name, out] of [['Markdown', toMarkdown([DUEL, PIPELINE])], ['text', toPlainText([DUEL, PIPELINE])], ...chat([DUEL, PIPELINE]).map((o, i) => [`chat ${i}`, o]), ['email', emailText([DUEL, PIPELINE])]]) {
    const have = new Set(wordsIn(out));
    assert.deepEqual(words.filter((w) => !have.has(w)), [], `${name} lost words`);
  }
});
