// A status legend and a gauge list read outside the app: the legend as each status name with its
// meaning, the gauge list as its numbers (value, max or total, share), never as a colour or a bar alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WRITER_FILES } from '../cli/text-writer-files.js';
import { registryTable } from '../cli/writer-rows.js';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';
import { STATUS_ROLES } from './util.js';

const legend = { type: 'status-legend' };
const shares = { type: 'gauge-list', title: 'Coverage', max: 10, rows: [{ label: 'Docs', value: 7, note: 'good' }, { label: 'Tests', value: 3 }] };
const grouped = { type: 'gauge-list', title: 'Owners', groupBy: 'owner', snapshot: [{ owner: 'ann' }, { owner: 'bo' }, { owner: 'ann' }] };

const chat = (blocks) => toChatMessages(blocks, { flavor: 'slack' }).join('\n');
const emailText = (blocks) => toEmailHtml(blocks).replace(/<[^>]*>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ');

test('a status legend writes each status name and its meaning in Markdown, text and email', () => {
  for (const [name, write] of [['Markdown', toMarkdown], ['text', toPlainText]]) {
    const out = write([legend]);
    for (const [, label, meaning] of STATUS_ROLES) assert.ok(out.includes(`${label}: ${meaning}`), `${name} lacks ${label}: ${meaning}`);
  }
  const html = toEmailHtml([legend]);
  for (const [, label, meaning] of STATUS_ROLES) assert.ok(html.includes(`<strong>${label}</strong>: ${meaning}`), `email lacks ${label}`);
});

test('a gauge list writes a table of value, max and share in Markdown, a line a row in text', () => {
  assert.equal(
    toMarkdown([shares]),
    '**Coverage**\n\n| Item | Value | Max | Share | Note |\n| --- | ---: | ---: | ---: | --- |\n| Docs | 7 | 10 | 70% | good |\n| Tests | 3 | 10 | 30% | |\n',
  );
  assert.equal(toPlainText([shares]), 'Coverage\n\n- Docs: 7 of 10, 70% — good\n- Tests: 3 of 10, 30%\n');
});

test('a gauge list grouped by a field writes each group under that field, with its count, total and share', () => {
  assert.equal(toMarkdown([grouped]), '**Owners**\n\n| Owner | Count | Total | Share |\n| --- | ---: | ---: | ---: |\n| ann | 2 | 3 | 67% |\n| bo | 1 | 3 | 33% |\n');
  assert.equal(toPlainText([grouped]), 'Owners\n\n- ann: 2 of 3, 67%\n- bo: 1 of 3, 33%\n');
});

test('email writes a gauge list as its title and a table of its numbers', () => {
  const html = toEmailHtml([shares, grouped]);
  assert.equal((html.match(/<table\b/g) ?? []).length, 2);
  assert.match(emailText([shares]), /Coverage Item Value Max Share Note Docs 7 10 70% good Tests 3 10 30%/);
  assert.match(emailText([grouped]), /Owners Owner Count Total Share ann 2 3 67% bo 1 3 33%/);
  // No bar: the numbers are the whole of it, so no colour or width carries a value.
  assert.doesNotMatch(html, /<i\b|__bar|width:\s*(?!100%)\d+(\.\d+)?%/);
});

test('chat writes a gauge list as lines and a legend as names with meanings', () => {
  const out = chat([shares, grouped, legend]);
  for (const line of ['Docs: 7 of 10, 70% — good', 'Tests: 3 of 10, 30%', 'ann: 2 of 3, 67%', 'bo: 1 of 3, 33%']) assert.ok(out.includes(line), `chat lacks ${line}`);
  for (const [, label, meaning] of STATUS_ROLES) assert.ok(out.includes(`${label}: ${meaning}`), `chat lacks ${label}`);
});

test('an epic grouping and an empty list still say so in email', () => {
  assert.match(emailText([{ type: 'gauge-list', title: 'Epics', groupBy: 'epic' }]), /Epics groupBy "epic" is unbacked here/);
  assert.equal(toEmailHtml([{ type: 'gauge-list', rows: [] }]), toEmailHtml([]));
});

test('every text writer keeps the words of both blocks, and every status name', async () => {
  const words = ['Coverage', 'Docs', 'good', 'Tests', 'Owners', 'ann', 'bo', ...STATUS_ROLES.flatMap(([, label]) => label.split(' '))];
  const writers = [...registryTable(WRITER_FILES), { name: 'email', write: (b) => ({ output: emailText(b) }) }];
  for (const w of writers) {
    const { output: out } = await w.write([legend, shares, grouped]);
    assert.equal(typeof out, 'string', `${w.name} writes a string`);
    const missing = words.filter((x) => !out.includes(x));
    assert.deepEqual(missing, [], `${w.name} drops ${missing.join(', ')}`);
  }
});
