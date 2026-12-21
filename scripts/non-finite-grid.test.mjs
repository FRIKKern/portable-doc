// A number that is not finite shows nothing, in every writer: no output holds "NaN" or "Infinity",
// as text or inside an attribute or a style. Every value of every base form (each scalar, array and
// object) is set in turn to NaN, Infinity, -Infinity, 0, -0, [NaN] and [Infinity], and each writer
// in the registry writes the block; none may throw. No base form's input holds either word. In
// HTML, no style attribute is left empty and no style property loses its number (`width:%`): a
// property whose number is not finite is left out whole.
//
// The editor's two writers are left out: packages/editor is written only by the sync from
// Barkpark's paper editor, so what they write is fixed there. Finite digits are pinned elsewhere,
// by the goldens and the pinned writer cases.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { allForms } from '../packages/text/block-forms.mjs';
import { MIN_BLOCK_GOLDENS } from './lib/pack.mjs';
import { WRITERS } from './lib/writers.mjs';

const VALUES = [NaN, Infinity, -Infinity, 0, -0, [NaN], [Infinity]];
// A form scale bound is read from a digit string too, so it also gets one too large for a number.
const NINES = '9'.repeat(400);
const valuesAt = (at) => (/(^|\.)scale\.(min|max)$/.test(at.join('.')) ? [...VALUES, NINES, `-${NINES}`] : VALUES);
const WORD = /NaN|Infinity/;
// A style attribute left empty, or a property whose number was dropped: `width:%`, `--i:`,
// `padding-left:px`, `grid-column:span`, `repeat(,…)`.
const NUMBERLESS = /^$|^(%|px|em|rem)|[\s(,](%|px)|span$|repeat\(\s*,/;
/** Each empty style attribute in some HTML (as `style=""`), and each property with its number dropped. */
const numberlessStyles = (html) =>
  [...html.matchAll(/ style="([^"]*)"/g)].flatMap(([, css]) =>
    css.trim() === '' ? ['style=""'] : css.split(';').map((d) => d.trim()).filter((d) => d !== '' && NUMBERLESS.test(d.slice(d.indexOf(':') + 1).trim())));
const shown = (v) => (Object.is(v, -0) ? '-0' : Array.isArray(v) ? `[${v}]` : typeof v === 'string' && v.length > 20 ? `${v.slice(0, 4)}…(${v.length} chars)` : String(v));
const writers = WRITERS.filter((w) => w.package !== '@portable-doc/editor');

/** The path of every value in a block, `type` aside. */
function paths(v, at = [], out = []) {
  if (v && typeof v === 'object') {
    if (at.length) out.push(at);
    for (const [k, x] of Object.entries(v)) if (k !== 'type') paths(x, [...at, k], out);
  } else if (at.length) out.push(at);
  return out;
}

function setAt(block, at, value) {
  const copy = structuredClone(block);
  let o = copy;
  for (const k of at.slice(0, -1)) o = o[k];
  o[at.at(-1)] = value;
  return copy;
}

test('no writer shows a number that is not finite, and no style property loses its number, over every value of every base form', () => {
  const forms = allForms().filter(([name]) => !name.includes(' in a '));
  assert.deepEqual(forms.filter(([, block]) => WORD.test(JSON.stringify(block))).map(([name]) => name), [], 'a base form whose input holds the word');
  assert.ok(writers.length >= 5, `${writers.length} writers`);
  let blocks = 0;
  const wrong = new Map();
  for (const [name, block] of forms) {
    for (const at of paths(block)) {
      for (const value of valuesAt(at)) {
        const b = setAt(block, at, value);
        blocks++;
        for (const writer of writers) {
          let output;
          try {
            output = writer.write([b]).output;
          } catch (e) {
            output = `throws ${e.constructor.name}`;
          }
          const styles = writer.writes === 'html' && !output.startsWith('throws ') ? numberlessStyles(output) : [];
          if (!WORD.test(output) && !output.startsWith('throws ') && !styles.length) continue;
          const what = output.startsWith('throws ') ? output : WORD.test(output) ? 'shows the word' : `writes ${styles[0]}`;
          const key = `${writer.name} ${what}: ${b.type}.${at.filter((k) => !/^\d+$/.test(k)).join('.')} = ${shown(value)}`;
          if (!wrong.has(key)) wrong.set(key, `${name} ${at.join('.')}`);
        }
      }
    }
  }
  // 39000 with the 80 block goldens before Barkpark's split; with fewer, at least 40 written blocks a base form
  // (39000 over 958 forms), so a walk that stops early fails however many types the spec has.
  const goldens = fs.readdirSync(new URL('../goldens/blocks/', import.meta.url)).filter((f) => f.endsWith('.golden.json')).length;
  assert.ok(goldens >= MIN_BLOCK_GOLDENS && forms.length >= MIN_BLOCK_GOLDENS, `${goldens} block goldens, ${forms.length} base forms`);
  const floor = goldens >= 80 ? 39_000 : 40 * forms.length;
  assert.ok(blocks > floor, `${blocks} blocks over ${forms.length} base forms (floor ${floor})`);
  assert.deepEqual([...wrong].map(([key, first]) => `${key} (first: ${first})`), []);
});

test('a digit string too large for a number is no number: a grid span or order is left out, and tracks fall back, as when missing', () => {
  const big = '9'.repeat(400);
  const grid = (child, layout = {}) => [{ type: 'section', layout: { mode: 'grid', ...layout }, blocks: [{ type: 'paragraph', text: 'x', ...child }] }];
  // The HTML writers only: a Markdown writer that keeps the block as data keeps the string too.
  for (const writer of writers.filter((w) => w.writes === 'html')) {
    const out = (blocks) => writer.write(blocks).output;
    assert.equal(out(grid({ span: big })), out(grid({})), `${writer.name}: span`);
    assert.equal(out(grid({ order: big })), out(grid({})), `${writer.name}: order`);
    assert.equal(out(grid({ order: `-${big}` })), out(grid({})), `${writer.name}: order below`);
    assert.equal(out(grid({}, { tracks: big })), out(grid({})), `${writer.name}: tracks`);
  }
  const html = writers.find((w) => w.name === 'HTML').write(grid({ span: '3', order: '2' }, { tracks: '4' })).output;
  for (const shown of ['grid-column:span 3', 'order:2', '--bp-tracks:4']) assert.ok(html.includes(shown), `a digit string that fits is read: ${shown}`);
});

test('a form scale bound given as a digit string too large for a number is no bound: every writer writes what it writes with that bound missing', () => {
  const form = (scale) => [{ type: 'form', questions: [{ id: 'q', prompt: 'How sure?', type: 'scale', scale }] }];
  for (const writer of writers) {
    const out = (scale) => writer.write(form(scale)).output;
    for (const key of ['min', 'max']) {
      for (const bound of [NINES, `-${NINES}`]) {
        const other = key === 'min' ? { max: 7 } : { min: 3 };
        assert.equal(out({ ...other, [key]: bound }), out(other), `${writer.name}: ${key} ${bound.slice(0, 2)}… (${bound.length} chars)`);
      }
    }
  }
});
