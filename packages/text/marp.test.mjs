// toMarp writes a doc as a Marp deck: front matter, a title slide, a --- break before each slide's
// heading, each slide's blocks as the Markdown writer writes them, a Notes expandable as the speaker
// notes comment, a long slide going on under its heading (continued) and an image's width as w:N.
// No text of the doc becomes a comment or a directive, and the same doc gives the same bytes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMarkdown } from './index.js';
import { fromMarp } from './marp-import.js';
import { toMarp } from './marp.js';
import { keeps, writer } from './writers/marp.js';

const t = (value) => [{ type: 'text', value }];
const h = (level, value) => ({ type: 'heading', level, content: t(value) });
const p = (value) => ({ type: 'paragraph', content: t(value) });
const notes = (...blocks) => ({ type: 'expandable', summary: 'Notes', blocks });

const TALK = {
  title: 'Garden plan',
  meta: { author: ['Ada', { name: 'Bo' }], date: '2026-12-04' },
  blocks: [
    p('A year of beds.'),
    h(2, 'Beds'),
    p('Dig them deep.'),
    notes(p('Speak slowly here.')),
    h(2, 'Seeds'),
    { type: 'list', ordered: true, items: Array.from({ length: 14 }, (_, i) => t(`seed ${i + 1}`)) },
    h(2, 'Pictures'),
    { type: 'image', src: 'beds.png', alt: 'Raised beds', width: 300 },
    { type: 'image', src: 'map.png', alt: 'The map' },
  ],
};

const DECK = `---
marp: true
title: "Garden plan"
paginate: true
---

# Garden plan

Ada, Bo

2026-12-04

A year of beds.

---

## Beds

Dig them deep.

<!--
Speak slowly here.
-->

---

## Seeds

${Array.from({ length: 12 }, (_, i) => `${i + 1}. seed ${i + 1}`).join('\n')}

---

## Seeds (continued)

13. seed 13
14. seed 14

---

## Pictures

![Raised beds w:300](beds.png)

![The map](map.png)
`;

test('a doc with a title, three sections, Notes, a long list and an image with a width writes the expected deck', () => {
  assert.equal(toMarp(TALK), DECK);
});

test('a long slide of words goes on under its heading, and a heading one level down stays on its slide', () => {
  const words = (n) => p(Array.from({ length: n }, (_, i) => `w${i}`).join(' '));
  const out = toMarp([h(1, 'Long'), words(80), h(2, 'Under'), words(80)]);
  assert.equal(out.match(/^---$/gm).length, 3, out);
  assert.match(out, /\n# Long\n\nw0 [^]*\n## Under\n\n---\n\n# Long \(continued\)\n\nw0 /);
  // --heading-level's rule: given level 2, the h2 starts a slide of its own.
  assert.match(toMarp([h(1, 'Long'), p('a'), h(2, 'Under'), p('b')], { level: 2 }), /\n# Long\n\na\n\n---\n\n## Under\n\nb\n$/);
});

test('text starting with <!-- or _class: is escaped, and Notes cannot close their comment or hold a directive', () => {
  const out = toMarp({
    title: 'Hostile "deck"\n_class: lead',
    blocks: [
      p('<!-- _class: lead -->'),
      p('_class: invert'),
      h(2, '<!-- theme: gaia -->'),
      p('---'),
      { type: 'divider' },
      notes(p('Say this --> <!-- paginate: false -->'), p('paginate: false'), p('{class: invert}')),
    ],
  });
  const lines = out.split('\n');
  // The front matter holds only the writer's keys; the title is one quoted YAML string.
  assert.deepEqual(lines.slice(0, 5), ['---', 'marp: true', 'title: "Hostile \\"deck\\" _class: lead"', 'paginate: true', '---']);
  // The only comment is the notes' own, opened and closed once on lines of their own.
  assert.deepEqual(lines.filter((l) => /<!--|-->/.test(l) && !/\\<!--/.test(l)), ['<!--', '-->']);
  assert.ok(!lines.some((l) => /^\s*_class:/.test(l)), out);
  assert.ok(lines.includes('\\_class: invert') && lines.includes('## \\<!-- theme: gaia -->'), out);
  // No Notes line is a YAML key or flow mapping: the colon that would end the key, or the { that opens it, is escaped.
  const said = out.slice(out.indexOf('<!--\n') + 5, out.lastIndexOf('\n-->'));
  assert.deepEqual(said.split('\n').filter((l) => /^\s*[\w"']+\s*:|^\s*[{?]/.test(l)), [], said);
  assert.ok(said.includes('paginate\\: false') && said.includes('\\{class: invert}'), said);
  // A divider and a --- in the text are no slide break: one break, before the heading.
  assert.equal(lines.filter((l) => l === '---').length, 3, out);
});

test('Notes read back as written: a colon, a list, code and a quoted key keep their words, and no line becomes a directive', () => {
  const said = [
    p('Note: say the date at 10:30.'),
    p('theme: gaia'),
    p('_class:lead'),
    p('"paginate": false'),
    p('? theme'),
    { type: 'list', items: [t('first: dig'), t('second')] },
    { type: 'paragraph', content: [{ type: 'text', value: 'size', marks: ['code'] }, { type: 'text', value: ': 16:9' }] },
    { type: 'code', lang: 'yaml', value: 'theme: gaia\nsize: 4:3' },
  ];
  const out = toMarp({ title: 'Deck', blocks: [h(2, 'One'), p('Body.'), notes(...said)] });
  const { doc, notices } = fromMarp(out);
  // The writer's own front matter is the only thing read as a directive.
  assert.deepEqual(notices.filter((n) => n.code === 'deck_directives_dropped').flatMap((n) => n.keys), ['marp', 'paginate'], out);
  const back = doc.blocks.find((b) => b.type === 'expandable');
  assert.equal(back?.summary, 'Notes', out);
  assert.equal(toMarkdown(back.blocks), toMarkdown(said), out);
  // The code block is written untouched.
  assert.ok(out.includes('```yaml\ntheme: gaia\nsize: 4:3\n```'), out);
});

test('a flow mapping after a YAML anchor, tag or --- in Notes is escaped, holds no directive and reads back as written', () => {
  const lines = ['&a {1: x, class: invert}', '!!map {1: x, class: invert}', '&a{class: invert}', '--- {class: invert}', '--- &a !!map {class: invert}', '&a !!map ? class'];
  const said = [...lines.map(p), { type: 'paragraph', content: [...t('&a'), { type: 'code', value: 'b' }, ...t(' {class: invert}')] }];
  const out = toMarp({ title: 'Deck', blocks: [h(2, 'One'), notes(...said)] });
  const body = out.slice(out.indexOf('<!--\n') + 5, out.lastIndexOf('\n-->')).split('\n');
  // Each { or ? that would open a mapping is led by a backslash; the line with code in its anchor is led by one instead.
  for (const line of lines) {
    const written = body.find((l) => l.replaceAll('\\', '') === line);
    assert.equal(written?.[written.search(/[{?]/) - 1], '\\', `${line}\n${out}`);
  }
  assert.ok(body.includes('\\&a`b` {class: invert}'), out);
  const { doc, notices } = fromMarp(out);
  assert.deepEqual(notices.filter((n) => n.code === 'deck_directives_dropped').flatMap((n) => n.keys), ['marp', 'paginate'], out);
  assert.equal(toMarkdown(doc.blocks.find((b) => b.type === 'expandable')?.blocks ?? []), toMarkdown(said), out);
  assert.equal(validate(doc).ok, true, JSON.stringify(validate(doc)));
});

test('a code span of three backticks opens no fence in Notes, so a key line after it is still escaped', () => {
  const said = [{ type: 'list', ordered: true, items: [[...t('a: b\n'), { type: 'text', value: 'x``y', marks: ['code'] }]] }, p('class: invert')];
  const out = toMarp({ title: 'Deck', blocks: [h(2, 'One'), notes(...said)] });
  const body = out.slice(out.indexOf('<!--\n') + 5, out.lastIndexOf('\n-->')).split('\n');
  assert.ok(body.includes('   ```x``y```') && body.includes('class\\: invert'), out);
  const { doc, notices } = fromMarp(out);
  assert.deepEqual(notices.filter((n) => n.code === 'deck_directives_dropped').flatMap((n) => n.keys), ['marp', 'paginate'], out);
  assert.equal(toMarkdown(doc.blocks.find((b) => b.type === 'expandable')?.blocks ?? []), toMarkdown(said), out);
  assert.equal(validate(doc).ok, true, JSON.stringify(validate(doc)));
  // A real fence still keeps its code as written.
  assert.ok(toMarp({ blocks: [notes({ type: 'code', lang: 'yaml', value: 'class: invert' })] }).includes('```yaml\nclass: invert\n```'));
});

test('an empty doc and empty blocks write the front matter alone', () => {
  const front = '---\nmarp: true\npaginate: true\n---\n';
  for (const blocks of [[], [p('')], [{ type: 'heading', level: 2, content: [] }], [{ type: 'code', lang: '', value: '' }], [{ type: 'list', items: [] }]]) {
    assert.equal(toMarp(blocks), front, JSON.stringify(blocks));
  }
});

test('the writer file gives render --format marp, MCP render and the registry this writer, and every word of the doc', () => {
  assert.equal(writer.format.name, 'marp');
  assert.equal(writer.format.mcp, true);
  assert.equal(writer.format.write(TALK), DECK);
  assert.equal(writer.registry[0].write(TALK.blocks).output, toMarp(TALK.blocks));
  assert.ok(keeps[writer.registry[0].name], 'keeps names the registry writer');
  // The word test's rule in small: each word of the doc's text is in the deck.
  const words = JSON.stringify(TALK).match(/\b(?:seed|Raised|beds|Speak|slowly|Garden|deep|map|Ada|Bo)\b/g);
  for (const w of words) assert.ok(DECK.includes(w), w);
});

test('a hostile doc of many slides, lists and notes writes in budget, the same bytes twice', () => {
  const blocks = [];
  for (let i = 0; i < 400; i += 1) {
    blocks.push(h(2, `<!-- s${i} -->`), p('_class: x '.repeat(30)), { type: 'list', items: Array.from({ length: 30 }, () => t('--> item')) }, notes(p('paginate: false -->')));
  }
  const doc = { title: 'Big', blocks };
  const out = underBudget(1000, () => toMarp(doc));
  assert.equal(toMarp(doc), out);
  assert.equal(out.match(/^<!--$/gm).length, 400);
  assert.ok(!/^\s*_class:/m.test(out));
});

test('code holding a long run of blank lines, on a slide or in the notes, is written in linear time', () => {
  const value = `a${'\n'.repeat(100_000)}b`;
  const code = { type: 'code', lang: 'js', value };
  const out = underBudget(250, () => toMarp([h(2, 'One'), code, notes(code)]));
  assert.equal(out, `---\nmarp: true\npaginate: true\n---\n\n## One\n\n\`\`\`js\n${value}\n\`\`\`\n\n<!--\n\`\`\`js\n${value}\n\`\`\`\n-->\n`);
});

test('a slide of many notes, then many blocks with no words, is cut in linear time', () => {
  const said = Array.from({ length: 12_000 }, () => notes(p('Speak slowly.')));
  const empty = Array.from({ length: 12_000 }, () => ({ type: 'paragraph', content: [] }));
  const out = underBudget(250, () => toMarp([h(2, 'One'), ...said, ...empty]));
  assert.equal(out, `---\nmarp: true\npaginate: true\n---\n\n## One\n\n${Array(12_000).fill('<!--\nSpeak slowly.\n-->').join('\n\n')}\n`);
});

test('a long list holding many other fields is cut into slides in linear time, as the same list without them', () => {
  const extra = Object.fromEntries(Array.from({ length: 12_000 }, (_, i) => [`k${i}`, 0]));
  for (const type of ['list', 'ordered-list']) {
    const items = Array(12_000).fill('x');
    const out = underBudget(250, () => toMarp([{ type, ...extra, items }]));
    assert.equal(out, toMarp([{ type, items }]), type);
  }
  assert.equal(toMarp([{ type: 'list', ...extra, items: Array(24).fill('x') }]), `---\nmarp: true\npaginate: true\n---\n\n${Array(12).fill('- x').join('\n')}\n\n---\n\n${Array(12).fill('- x').join('\n')}\n`);
});
