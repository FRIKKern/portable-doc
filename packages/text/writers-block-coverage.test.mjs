// Every block type in the spec is written by every writer in the registry (scripts/lib/writers.mjs),
// or its writer's file declares the drop: `keeps['block-coverage'].excused`, rows of [type, why].
// Each type is built twice: its smallest block, by the builder `portable-doc types --example` uses,
// which every writer must write without throwing; and a block with words, which some of them must
// reach the output: the type's golden input (goldens/blocks/<type>.golden.json), or for a type with
// no golden the builder's block with a fresh word in each string field. A new block type or writer
// that writes nothing fails by name, with a matrix of writer by block; so does a stale declaration.
// The HTML writers are @portable-doc/react's built dist: the root test run builds it first.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { blockBuilder } from '../cli/type-example.js';
import { WRITERS, chunkText, excusedOf, rtfText } from '../../scripts/lib/writers.mjs';
import { readBlockSchema } from '../validate/spec-schema.js';
import { movedOut } from '../../scripts/lib/app-pack-types.mjs';

const schema = readBlockSchema();
const GOLDENS = new URL('../../goldens/blocks/', import.meta.url);

// Fields that name or set a block rather than hold its words: a writer may show them or not.
const SETTINGS = new Set(['type', '_type', 'id', 'tone', 'align', 'role', 'lang', 'kind', 'mode', 'style', 'variant']);
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
/** The words of a block's string fields, settings left out. */
const wordsOf = (x, key = '') =>
  typeof x === 'string' ? (SETTINGS.has(key) ? [] : wordsIn(x)) : Array.isArray(x) ? x.flatMap((y) => wordsOf(y, key)) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => wordsOf(v, k)) : [];

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
/** The smallest block of `type` in `spec`, and its block with words. */
function blocksOf(spec, type) {
  const def = spec.definitions.blocks[type];
  const smallest = blockBuilder(spec)(def, { type });
  const golden = new URL(`${type}.golden.json`, GOLDENS);
  if (fs.existsSync(golden)) return { smallest, words: { type, ...JSON.parse(fs.readFileSync(golden, 'utf8')).input } };
  let n = 0;
  const say = (name) => (SETTINGS.has(name) ? name : `Kw${LETTERS[Math.floor(n / 26) % 26]}${LETTERS[n++ % 26]}`);
  return { smallest, words: blockBuilder(spec, { all: true, say })(def, { type }) };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** The HTML's text content, and each tag's alt, title, src, poster and href. */
const htmlText = (html) =>
  html.replace(/<[^>]*>/g, (tag) => ` ${[...tag.matchAll(/\b(?:alt|title|src|poster|href)="([^"]*)"/g)].map((m) => m[1]).join(' ')} `).replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);
const READ = { html: htmlText, mjml: htmlText, revealjs: htmlText, jsonl: chunkText, rtf: rtfText };
/** The words a writer wrote for `blocks`, folded to lower case (a man page's headings are capitals). */
function written(writer, blocks) {
  const { output } = writer.write(blocks);
  return new Set(wordsIn((READ[writer.writes] ?? ((s) => s))(output)).map((w) => w.toLowerCase()));
}

/**
 * Each writer's cell for each block type of `spec`: '.' written, 'd' declared dropped, '-' no words
 * to keep, 'X' its words vanish, '!' it throws, 'S' declared dropped but written. `failures` names
 * each of the last three, and each declaration for a type the spec does not have.
 */
function coverage(spec, writers = WRITERS) {
  const types = Object.keys(spec.definitions.blocks);
  const declared = new Map(excusedOf('block-coverage', writers, 'excused').map(([name, type, why]) => [`${name}: ${type}`, why]));
  const cells = {};
  // A row for a type Barkpark moved to an app pack (scripts/lib/app-pack-types.mjs) stays while the writer still knows it.
  const failures = [...declared.keys()]
    .filter((key) => { const type = key.slice(key.indexOf(': ') + 2); return !types.includes(type) && !movedOut(type, spec); })
    .map((key) => `${key} is declared dropped, but the spec has no such type`);
  for (const type of types) {
    const { smallest, words } = blocksOf(spec, type);
    // A word of the type's own name is left out: a writer that knows no such block may write a placeholder that names it.
    const own = new Set(wordsIn(type).map((w) => w.toLowerCase()));
    const want = [...new Set(wordsOf(words).map((w) => w.toLowerCase()))].filter((w) => !own.has(w));
    cells[type] = writers.map((writer) => {
      const key = `${writer.name}: ${type}`;
      let got;
      try {
        writer.write([smallest]);
        got = written(writer, [words]);
      } catch (err) {
        failures.push(`${key} throws: ${err.message}`);
        return '!';
      }
      const kept = !want.length ? '-' : want.some((w) => got.has(w)) ? '.' : 'X';
      if (kept === 'X' && !declared.has(key)) failures.push(`${key} vanishes: none of its words (${want.join(' ')}) is written, and the writer's keeps['block-coverage'] does not declare it dropped`);
      if (kept !== 'X' && declared.has(key)) failures.push(`${key} is declared dropped, but ${kept === '-' ? 'the block has no words to keep' : 'its words are written'}; take the row out`);
      return kept === 'X' && declared.has(key) ? 'd' : kept === 'X' ? 'X' : declared.has(key) ? 'S' : kept;
    });
  }
  return { cells, failures };
}

/** The matrix of writer (a column each, numbered) by block (a row each), for the block types with a failing cell. */
function matrix(cells, writers = WRITERS) {
  const rows = Object.entries(cells).filter(([, row]) => row.some((c) => 'X!S'.includes(c)));
  const legend = writers.map((w, i) => `${i % 10}=${w.name}`).join(', ');
  return [`writers: ${legend}`, '. written  d declared dropped  - no words  X vanishes  ! throws  S declared but written', ...rows.map(([type, row]) => `${row.join('')}  ${type}`)].join('\n');
}

test('every spec block type is written with its words by every writer, or declared dropped with why', () => {
  const { cells, failures } = coverage(schema);
  assert.deepEqual(failures, [], matrix(cells));
  const all = Object.values(cells).flat();
  assert.equal(Object.keys(cells).length, Object.keys(schema.definitions.blocks).length);
  // No skip-pass: most blocks have words, and most writers write them.
  // More than 87% of the types (70 of 81 before Barkpark's split) have words some writer writes.
  assert.ok(Object.values(cells).filter((row) => row.includes('.')).length > Object.keys(cells).length * 0.87, 'blocks with words written');
  assert.ok(all.filter((c) => c === '.').length > all.length * 0.8, 'cells written');
});

// A type every writer knows nothing of: none writes a blurb, as writers-unknown.test.mjs writes only an unknown block's title, text, items and children.
const withType = (spec) => ({ ...spec, definitions: { ...spec.definitions, blocks: { ...spec.definitions.blocks, 'sidenote-x': { type: 'object', required: ['blurb'], properties: { type: { const: 'sidenote-x' }, blurb: { type: 'string' } } } } } });

test('a block type added to the spec with no writer for it fails by name, for every writer', () => {
  const { failures } = coverage(withType(schema));
  // Round-trip Markdown and the editor's source mode carry a block they cannot say whole, as data.
  const asData = ['round-trip Markdown', 'editor source'];
  assert.deepEqual(failures, WRITERS.filter((w) => !asData.includes(w.name)).map((w) => `${w.name}: sidenote-x vanishes: none of its words (kwaa) is written, and the writer's keeps['block-coverage'] does not declare it dropped`));
});

test("a drop no longer declared in the writer's keeps fails naming the writer and the block", () => {
  const [name, type] = excusedOf('block-coverage', WRITERS, 'excused').find(([, t]) => Object.hasOwn(schema.definitions.blocks, t)) ?? assert.fail('no writer declares a drop of a type the spec has');
  const writers = WRITERS.map((w) => (w.name !== name ? w : { ...w, keeps: { ...w.keeps, 'block-coverage': { excused: w.keeps['block-coverage'].excused.filter(([t]) => t !== type) } } }));
  const { cells, failures } = coverage(schema, writers);
  assert.equal(failures.length, 1, failures.join('\n'));
  assert.match(failures[0], new RegExp(`^${name}: ${type} vanishes`));
  assert.match(matrix(cells, writers), new RegExp(`X[^\\n]*  ${type}$`, 'm'));
});
