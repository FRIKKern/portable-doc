// SPDX-License-Identifier: Apache-2.0
// toPandocJson writes a doc as Pandoc's JSON AST, api 1.23 as pandoc 3 writes it: meta, Header with its
// anchor as id, Para of Str and Space with every mark, Link, a captioned Image as a Figure, a Note at its
// marker, bullet, ordered, task and definition lists, BlockQuote, CodeBlock, DisplayMath, a captioned
// Table, a warning callout as a Div and a HorizontalRule. The import's Pandoc reader reads it back. Doc
// text is a JSON string, so { } < > " \ in it stay text; the output is the same on every run, and it
// keeps every word TEI keeps of every shared case (fixtures/), as the word test reads no JSON.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { fromPandocJson } from './pandoc-json-import.js';
import { toPandocJson, writer } from './writers/pandoc-json.js';
import { toTei } from './writers/tei.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });

const GUIDE = {
  title: 'Field guide',
  meta: { author: ['Kari Nordmann', { name: 'Ola Nordmann' }], date: '2026-12-01', lang: 'nb', description: 'Camp notes', tags: ['camp', 'gear'] },
  blocks: [
    { type: 'heading', level: 1, content: [t('Set up')] },
    p(t('Pack '), t('water', ['italic']), t(', '), t('stove', ['bold']), t(' '), t('pegs', ['underline']), t(' '), t('rope', ['strike']), t(' m'), t('2', ['sup']), t(' H'), t('2', ['sub']), t('O '), t('ls -a', ['code']), t(' '), t('the map', [{ type: 'link', attrs: { href: 'https://example.com/map' } }]), t('.[1]')),
    { type: 'heading', level: 2, id: 'gear', content: [t('Gear')] },
    { type: 'figure', caption: 'The map', child: { type: 'image', src: 'https://example.com/map.png', alt: 'A map', width: 640 } },
    { type: 'heading', level: 3, content: [t('Lists')] },
    { type: 'list', items: [[t('one')], { content: [t('two')], children: [{ type: 'list', ordered: true, start: 3, items: [[t('first')], [t('second')]] }] }] },
    { type: 'list', items: [{ content: [t('tent', ['bold'])], children: [p(t('a shelter'))] }] },
    { type: 'list', task: true, items: [{ content: [t('done')], checked: true }, [t('todo')]] },
    { type: 'quote', content: [t('Leave no trace.')] },
    { type: 'code', lang: 'ruby', value: 'def pack\n  bag\nend' },
    { type: 'equation', tex: 'a^2+b^2=c^2', display: true },
    { type: 'figure', caption: 'Gear list', child: { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]]] } },
    { type: 'callout', tone: 'warning', title: 'Thin ice', content: [t('Mind the ice.')] },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Check twice.' }] },
  ],
};

// GUIDE as pandoc 3 writes the same document (pandoc -t json, api 1.23.1), checked in; pandoc is not run here.
// Each node in the shape of the import's pandoc 3 sample (packages/cli/fixtures/import-claims/pandoc-json.json).
const FIXTURE = '{"pandoc-api-version":[1,23,1],"meta":{"author":{"t":"MetaList","c":[{"t":"MetaInlines","c":[{"t":"Str","c":"Kari"},{"t":"Space"},{"t":"Str","c":"Nordmann"}]},{"t":"MetaInlines","c":[{"t":"Str","c":"Ola"},{"t":"Space"},{"t":"Str","c":"Nordmann"}]}]},"date":{"t":"MetaInlines","c":[{"t":"Str","c":"2026-12-01"}]},"description":{"t":"MetaInlines","c":[{"t":"Str","c":"Camp"},{"t":"Space"},{"t":"Str","c":"notes"}]},"keywords":{"t":"MetaList","c":[{"t":"MetaInlines","c":[{"t":"Str","c":"camp"}]},{"t":"MetaInlines","c":[{"t":"Str","c":"gear"}]}]},"lang":{"t":"MetaInlines","c":[{"t":"Str","c":"nb"}]},"title":{"t":"MetaInlines","c":[{"t":"Str","c":"Field"},{"t":"Space"},{"t":"Str","c":"guide"}]}},"blocks":[{"t":"Header","c":[1,["set-up",[],[]],[{"t":"Str","c":"Set"},{"t":"Space"},{"t":"Str","c":"up"}]]},{"t":"Para","c":[{"t":"Str","c":"Pack"},{"t":"Space"},{"t":"Emph","c":[{"t":"Str","c":"water"}]},{"t":"Str","c":","},{"t":"Space"},{"t":"Strong","c":[{"t":"Str","c":"stove"}]},{"t":"Space"},{"t":"Underline","c":[{"t":"Str","c":"pegs"}]},{"t":"Space"},{"t":"Strikeout","c":[{"t":"Str","c":"rope"}]},{"t":"Space"},{"t":"Str","c":"m"},{"t":"Superscript","c":[{"t":"Str","c":"2"}]},{"t":"Space"},{"t":"Str","c":"H"},{"t":"Subscript","c":[{"t":"Str","c":"2"}]},{"t":"Str","c":"O"},{"t":"Space"},{"t":"Code","c":[["",[],[]],"ls -a"]},{"t":"Space"},{"t":"Link","c":[["",[],[]],[{"t":"Str","c":"the"},{"t":"Space"},{"t":"Str","c":"map"}],["https://example.com/map",""]]},{"t":"Str","c":"."},{"t":"Note","c":[{"t":"Para","c":[{"t":"Str","c":"Check"},{"t":"Space"},{"t":"Str","c":"twice."}]}]}]},{"t":"Header","c":[2,["gear",[],[]],[{"t":"Str","c":"Gear"}]]},{"t":"Figure","c":[["",[],[]],[null,[{"t":"Plain","c":[{"t":"Str","c":"The"},{"t":"Space"},{"t":"Str","c":"map"}]}]],[{"t":"Plain","c":[{"t":"Image","c":[["",[],[["width","640px"]]],[{"t":"Str","c":"A"},{"t":"Space"},{"t":"Str","c":"map"}],["https://example.com/map.png",""]]}]}]]},{"t":"Header","c":[3,["lists",[],[]],[{"t":"Str","c":"Lists"}]]},{"t":"BulletList","c":[[{"t":"Plain","c":[{"t":"Str","c":"one"}]}],[{"t":"Plain","c":[{"t":"Str","c":"two"}]},{"t":"OrderedList","c":[[3,{"t":"Decimal"},{"t":"Period"}],[[{"t":"Plain","c":[{"t":"Str","c":"first"}]}],[{"t":"Plain","c":[{"t":"Str","c":"second"}]}]]]}]]},{"t":"DefinitionList","c":[[[{"t":"Str","c":"tent"}],[[{"t":"Para","c":[{"t":"Str","c":"a"},{"t":"Space"},{"t":"Str","c":"shelter"}]}]]]]},{"t":"BulletList","c":[[{"t":"Plain","c":[{"t":"Str","c":"\u2612"},{"t":"Space"},{"t":"Str","c":"done"}]}],[{"t":"Plain","c":[{"t":"Str","c":"\u2610"},{"t":"Space"},{"t":"Str","c":"todo"}]}]]},{"t":"BlockQuote","c":[{"t":"Para","c":[{"t":"Str","c":"Leave"},{"t":"Space"},{"t":"Str","c":"no"},{"t":"Space"},{"t":"Str","c":"trace."}]}]},{"t":"CodeBlock","c":[["",["ruby"],[]],"def pack\\n  bag\\nend"]},{"t":"Para","c":[{"t":"Math","c":[{"t":"DisplayMath"},"a^2+b^2=c^2"]}]},{"t":"Table","c":[["",[],[]],[null,[{"t":"Plain","c":[{"t":"Str","c":"Gear"},{"t":"Space"},{"t":"Str","c":"list"}]}]],[[{"t":"AlignDefault"},{"t":"ColWidthDefault"}],[{"t":"AlignDefault"},{"t":"ColWidthDefault"}]],[["",[],[]],[[["",[],[]],[[["",[],[]],{"t":"AlignDefault"},1,1,[{"t":"Plain","c":[{"t":"Str","c":"Item"}]}]],[["",[],[]],{"t":"AlignDefault"},1,1,[{"t":"Plain","c":[{"t":"Str","c":"Weight"}]}]]]]]],[[["",[],[]],0,[],[[["",[],[]],[[["",[],[]],{"t":"AlignDefault"},1,1,[{"t":"Plain","c":[{"t":"Str","c":"Tent"}]}]],[["",[],[]],{"t":"AlignDefault"},1,1,[{"t":"Plain","c":[{"t":"Str","c":"2"},{"t":"Space"},{"t":"Str","c":"kg"}]}]]]]]]],[["",[],[]],[]]]},{"t":"Div","c":[["",["warning"],[["title","Thin ice"]]],[{"t":"Div","c":[["",["title"],[]],[{"t":"Para","c":[{"t":"Str","c":"Thin"},{"t":"Space"},{"t":"Str","c":"ice"}]}]]},{"t":"Para","c":[{"t":"Str","c":"Mind"},{"t":"Space"},{"t":"Str","c":"the"},{"t":"Space"},{"t":"Str","c":"ice."}]}]]},{"t":"HorizontalRule"}]}';

test('a doc with meta, headings, every mark, a link, a figure, a note, each list kind, a quote, code, maths, a captioned table, a callout and a divider writes the pandoc 3 AST', () => {
  const out = toPandocJson(GUIDE);
  assert.ok(out.endsWith('}\n') && !out.slice(0, -1).includes('\n'), 'one line of JSON');
  assert.deepEqual(JSON.parse(out), JSON.parse(FIXTURE));
  assert.equal(writer.format.write(GUIDE), out);
});

test("the import's Pandoc reader reads it back as the doc it was", () => {
  const { doc } = fromPandocJson(toPandocJson(GUIDE));
  assert.equal(doc.title, GUIDE.title);
  assert.deepEqual(doc.meta, { author: ['Kari Nordmann', 'Ola Nordmann'], date: '2026-12-01', lang: 'nb', tags: ['camp', 'gear'] });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'heading', 'figure', 'heading', 'list', 'list', 'list', 'blockquote', 'code', 'equation', 'figure', 'callout', 'divider', 'footnote']);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((b) => [b.level, b.id]), [[1, 'set-up'], [2, 'gear'], [3, 'lists']]);
  assert.deepEqual(doc.blocks.find((b) => b.type === 'callout'), { type: 'callout', tone: 'warning', title: 'Thin ice', content: [t('Mind the ice.')] });
});

test('text holding { } < > " \\ stays text: one Str a word, no node of its own', () => {
  const hostile = '{"t":"Para"} <b>x</b> "]}],"blocks":[{"t":"HorizontalRule"} \\ \\u0022 end';
  const out = toPandocJson({ title: hostile, blocks: [p(t(hostile)), { type: 'code', lang: 'a"b', value: hostile }] });
  const ast = JSON.parse(out);
  assert.deepEqual(ast.blocks.map((b) => b.t), ['Para', 'CodeBlock']);
  assert.equal(ast.blocks[0].c.map((x) => (x.t === 'Space' ? ' ' : x.c)).join(''), hostile);
  assert.equal(ast.meta.title.c.map((x) => (x.t === 'Space' ? ' ' : x.c)).join(''), hostile);
  assert.equal(ast.blocks[1].c[1], hostile);
  // A lone surrogate or a control character is the replacement character, never escaped half a pair.
  assert.equal(JSON.parse(toPandocJson([p(t('a\ud800b\u0001c'))])).blocks[0].c[0].c, 'a\ufffdb\ufffdc');
});

test('the output is the same on every run, and an empty doc is the empty AST', () => {
  assert.equal(toPandocJson(GUIDE), toPandocJson(structuredClone(GUIDE)));
  const empty = '{"pandoc-api-version":[1,23,1],"meta":{},"blocks":[]}\n';
  assert.equal(toPandocJson([]), empty);
  assert.equal(toPandocJson([p(), { type: 'list', items: [] }, { type: 'code', value: '' }, { type: 'heading', level: 2, content: [] }]), empty);
});

// The word test reads output raw, and JSON escapes a line end in a string as \n; so it leaves this writer
// out, and this test reads the JSON's strings back and holds them to the words TEI keeps of each case.
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []);
const XML = { amp: '&', lt: '<', gt: '>', quot: '"', '#13': '\r' };
const teiText = (xml) => xml.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#13);/g, (_, e) => XML[e]);

test('every shared case keeps every word TEI keeps of it', async () => {
  const cases = await fixtureCases();
  assert.ok(cases.length > 100, `${cases.length} cases`);
  const missing = [];
  for (const { name, blocks, input } of cases) {
    const written = new Set(wordsIn(strings(JSON.parse(writer.registry[0].write(input ?? blocks).output)).join(' ')));
    const lost = [...new Set(wordsIn(teiText(toTei(input ?? blocks, { body: true }))))].filter((w) => !written.has(w));
    if (lost.length) missing.push(`${name}: ${lost.slice(0, 5).join(' ')}`);
  }
  assert.deepEqual(missing, []);
});
