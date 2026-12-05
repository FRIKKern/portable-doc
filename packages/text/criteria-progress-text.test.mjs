// A criteria-progress block keeps its meaning in every text writer: a checklist, each criterion
// boxed met or not met with its met/total and its detail under it, after one "3 of 5 met" line.
// The status rides in the words and the boxes, never in a bar's colour alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toChatMessages, toEmailHtml, toMarkdown, toPlainText } from './index.js';

const block = {
  type: 'criteria-progress',
  rows: [
    { label: 'Parser reads every chapter', met: 5, total: 5 },
    { label: 'Writers keep the tables', met: 3, total: 3, detail: 'Checked against the shared cases' },
    { label: 'Importers sniff the format', met: 2, total: 4, detail: 'Zip exports still open' },
    { label: 'Docs name each flag', met: 1, total: 1 },
    { label: 'Playground shows the count', met: 0, total: 2 },
  ],
};
const doc = { blocks: [block] };
const count = (s, part) => s.split(part).length - 1;
const words = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const labelWords = block.rows.flatMap((r) => words(`${r.label} ${r.detail ?? ''}`));
const tags = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ');

test('Markdown writes a checklist with three checked boxes and "3 of 5 met" above it', () => {
  const md = toMarkdown(doc);
  assert.match(md, /^3 of 5 met$/m);
  assert.ok(md.indexOf('3 of 5 met') < md.indexOf('- ['), 'the count comes first');
  assert.equal(count(md, '- [x] '), 3);
  assert.equal(count(md, '- [ ] '), 2);
  assert.match(md, /^- \[x\] Parser reads every chapter: 5\/5$/m);
  assert.match(md, /^- \[ \] Importers sniff the format: 2\/4$/m);
});

test('details sit on the line under their criterion', () => {
  for (const out of [toMarkdown(doc), toPlainText(doc)]) {
    assert.match(out, /\[x\] Writers keep the tables: 3\/3\n {2}Checked against the shared cases\n/);
    assert.match(out, /\[ \] Importers sniff the format: 2\/4\n {2}Zip exports still open\n/);
  }
});

test('plain text and chat use [x] and [ ]', () => {
  const text = toPlainText(doc);
  assert.match(text, /^3 of 5 met$/m);
  assert.equal(count(text, '- [x] '), 3);
  assert.equal(count(text, '- [ ] '), 2);
  const slack = toChatMessages(doc, { flavor: 'slack' }).join('\n');
  assert.match(slack, /3 of 5 met/);
  assert.equal(count(slack, '[x] '), 3);
  assert.equal(count(slack, '[ ] '), 2);
  // Discord escapes the brackets, so they show as written and never as a link.
  const discord = toChatMessages(doc, { flavor: 'discord' }).join('\n');
  assert.match(discord, /3 of 5 met/);
  assert.equal(count(discord, '\\[x\\] '), 3);
  assert.equal(count(discord, '\\[ \\] '), 2);
});

test('email writes an inline-styled checklist with the count', () => {
  const html = toEmailHtml(doc);
  assert.ok(html.includes('>3 of 5 met</p>'));
  assert.equal(count(html, 'aria-label="met"'), 3);
  assert.equal(count(html, 'aria-label="not met"'), 2);
  assert.equal(count(html, '&#9745;'), 3, 'a checked box per met criterion');
  assert.equal(count(html, '&#9744;'), 2, 'an empty box per open one');
  assert.match(html, /<ul style="[^"]*list-style:none[^"]*">/);
  assert.doesNotMatch(html, /\sclass=/);
  assert.match(tags(html), /Importers sniff the format: 2\/4\s+Zip exports still open/);
});

test('detail "total" folds the rows into one Total line and still counts every criterion', () => {
  const total = { ...block, detail: 'total' };
  const md = toMarkdown({ blocks: [total] });
  assert.match(md, /^3 of 5 met$/m);
  assert.match(md, /^- \[ \] Total: 11\/15$/m);
  assert.equal(count(md, '- ['), 1);
  assert.ok(tags(toEmailHtml({ blocks: [total] })).includes('Total: 11/15'));
});

test('every word of every criterion and detail is in each writer\'s output', () => {
  const outs = {
    markdown: toMarkdown(doc),
    text: toPlainText(doc),
    slack: toChatMessages(doc, { flavor: 'slack' }).join('\n'),
    discord: toChatMessages(doc, { flavor: 'discord' }).join('\n'),
    email: tags(toEmailHtml(doc)),
  };
  for (const [name, out] of Object.entries(outs)) {
    const have = new Set(words(out));
    for (const w of labelWords) assert.ok(have.has(w), `${name} keeps "${w}"`);
  }
});

test('a block with no rows still says it has no data, and email writes nothing', () => {
  assert.match(toPlainText({ blocks: [{ type: 'criteria-progress', rows: [] }] }), /criteria-progress — no data/);
  assert.equal(toEmailHtml({ blocks: [{ type: 'criteria-progress' }] }), toEmailHtml({ blocks: [] }));
});
