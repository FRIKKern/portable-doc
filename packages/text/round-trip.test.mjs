import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { validate } from '@portable-doc/validate';
import { SCHEMA_TYPES, allForms, contexts, formsOf } from './block-forms.mjs';
import { currentNames } from './current-names.js';
import { FENCE_TYPES, checkFence } from './from-markdown.js';
import { READ_ALIASES } from './golden-reads.mjs';
import { fromMarkdown, toMarkdown } from './index.js';
import { keptTypes, readme } from './scripts/write-readme.mjs';
import { quote } from './util.js';
import { MIN_BLOCK_GOLDENS } from '../../scripts/lib/pack.mjs';

// The rule: a block the author made survives a round trip, empty or not. In round-trip mode,
// toMarkdown then fromMarkdown gives back exactly the block (ids, inline shapes, every
// field) when import accepts it: its own Markdown reads back as it, or import splices a
// portabledoc fence of it (checkFence, the importer's own rule). Any other block is written
// readably and reported in `lost`, never dropped in silence. No list of exceptions: the
// forms come from every type the schema names (block-forms.mjs), and which can be kept is
// derived, so a new type is checked the day it is added.

const ROUND_TRIP = { mode: 'round-trip' };
const FORMS = allForms();
const native = (block) => isDeepStrictEqual(fromMarkdown(toMarkdown([block])), [block]);
/** Can import bring `block` back: its readable Markdown reads back as it, or import splices a fence of it? */
const keepable = (block) => native(block) || !checkFence([block], new Set()).reason;

test('a leading divider cannot turn the body into YAML front matter', () => {
  const divider = { type: 'divider' };
  const paragraph = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
  const blocks = [divider, paragraph('title: Sample'), divider, paragraph('After')];
  for (const doc of [blocks, { title: 'Actual title', blocks }]) {
    const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
    assert.doesNotMatch(markdown, /portabledoc/);
    assert.deepEqual([lost, fromMarkdown(markdown)], [[], blocks]);
  }
});

test('inline code keeps its edge spaces, backticks, backslashes and table pipes in Markdown', () => {
  const code = (value) => ({ type: 'code', value });
  const t = (value) => ({ type: 'text', value });
  const blocks = [
    { type: 'paragraph', content: [t('Run '), code(' --flag'), t(' or '), code('--help  '), t(' first.')] },
    { type: 'table', head: [[t('Code')]], rows: [[[code(' `x`\\|y ')]]] },
  ];
  assert.deepEqual(fromMarkdown(toMarkdown(blocks)), blocks);
  const { markdown, lost } = toMarkdown(blocks, ROUND_TRIP);
  assert.doesNotMatch(markdown, /```portabledoc/);
  assert.deepEqual([lost, fromMarkdown(markdown)], [[], blocks]);
});

test('inline links keep escaped brackets, backslashes and literal or encoded parentheses in their destinations', () => {
  const source = String.raw`[a\[b\]\\](/docs/a\\\(b\)%28c%29)`;
  const blocks = [{ type: 'paragraph', content: [
    { type: 'link', href: String.raw`/docs/a\(b)%28c%29`, children: [{ type: 'text', value: 'a[b]\\' }] },
  ] }];
  assert.deepEqual(fromMarkdown(source), blocks);
  assert.deepEqual(fromMarkdown(toMarkdown(blocks)), blocks);
  const { markdown, lost } = toMarkdown(blocks, ROUND_TRIP);
  assert.doesNotMatch(markdown, /```portabledoc/);
  assert.deepEqual([lost, fromMarkdown(markdown)], [[], blocks]);
});

test('underscore styles keep emphasis and strong beside supplementary Unicode letters and digits', () => {
  const t = (value) => ({ type: 'text', value });
  const blocks = [{ type: 'paragraph', content: [
    t('𐐀'), { type: 'em', children: [t('word')] }, t(' then '), { type: 'strong', children: [t('number')] }, t('𝟘'),
  ] }];
  const style = { emphasis: '_', strong: '__' };
  assert.equal(toMarkdown(blocks, { style }), '𐐀*word* then **number**𝟘\n');
  const { markdown, lost } = toMarkdown(blocks, { ...ROUND_TRIP, style });
  assert.doesNotMatch(markdown, /```portabledoc/);
  assert.deepEqual([lost, fromMarkdown(markdown)], [[], blocks]);
});

test('the forms cover every schema type, vary values past the golden, write no alias, and sit bare, in a list item and in a callout (a Markdown quote)', () => {
  const types = new Set(FORMS.map(([, block]) => block.type));
  for (const type of SCHEMA_TYPES) assert.ok(types.has(type), `${type}: no form`);
  const names = new Set(FORMS.map(([name]) => name));
  for (const level of [1, 3, 4, 5, 6]) assert.ok(names.has(`heading value level=${level}`), `heading level ${level} is a form`);
  for (const name of ['heading filled', 'heading filled with an alias', 'paragraph empty content', 'paragraph whitespace', 'paragraph whitespace, no address', 'list empty items', 'callout whitespace in a callout (a Markdown quote)', 'code filled in a list item']) assert.ok(names.has(name), `${name} is a form`);
  for (const type of SCHEMA_TYPES) for (const [form, block] of formsOf(type)) {
    if (form === 'filled with an alias') continue;
    for (const key of Object.keys(block)) assert.ok(!Object.hasOwn(READ_ALIASES, `${type}.${key}`), `${type} ${form}: writes the alias ${key}`);
  }
  assert.deepEqual(Object.keys(contexts), ['in a list item', 'in a callout (a Markdown quote)']);
});

test('a paragraph of whitespace comes back in round-trip mode, bare and in each context; with a blank link address it is reported lost', () => {
  const rows = FORMS.filter(([name]) => name.startsWith('paragraph whitespace'));
  assert.equal(rows.length, 6);
  for (const [name, block] of rows) {
    const { markdown, lost } = toMarkdown([block], ROUND_TRIP);
    if (name.startsWith('paragraph whitespace, no address')) {
      assert.deepEqual([lost, fromMarkdown(markdown)], [[], [block]], name);
    } else assert.deepEqual(lost.map((l) => l.reason), ['address'], name);
  }
});

// The quote context: a callout, written as `> [!tone]`, whose body holds the form.
const QUOTED = Object.keys(contexts).find((where) => /quote|callout/.test(where));
const fenceReason = (block) => checkFence([block], new Set()).reason;

test('round-trip mode: each form import accepts comes back exactly; any other is written readably and reported with its reason', () => {
  for (const [name, block] of FORMS) {
    assert.deepEqual(validate({ blocks: [block] }), { ok: true }, `${name}: the form is not a valid block`);
    const { markdown, lost } = toMarkdown([block], ROUND_TRIP);
    // In a callout, the form is decided on its own inside the callout's quote: kept, or listed under its own path.
    if (name.endsWith(` ${QUOTED}`)) {
      const inner = block.slots.body[0];
      if (keepable(inner)) assert.deepEqual([lost, fromMarkdown(markdown)], [[], currentNames([block])], `${name}: import accepts it, so it comes back exactly`);
      else {
        assert.deepEqual(lost, [{ path: '/blocks/0/slots/body/0', id: inner.id ?? null, type: inner.type, reason: fenceReason(inner) }], `${name}: listed under its own path, with the fence's reason`);
        assert.match(markdown, /^> \[!info\] Note\n/, `${name}: the callout is still written in its own Markdown`);
      }
      continue;
    }
    // The allowlist rule, asserted on its own: a type a fence may not hold is kept only by its own Markdown.
    if (!FENCE_TYPES.has(block.type) && !native(block)) assert.equal(lost[0]?.reason, 'type', `${name}: a type outside the allowlist must not pass as kept`);
    if (keepable(block)) {
      assert.deepEqual(lost, [], `${name}: import accepts it, yet it is reported lost`);
      assert.deepEqual(fromMarkdown(markdown), currentNames([block]), `${name}: not the same block after a round trip`);
    } else {
      assert.deepEqual(lost, [{ path: '/blocks/0', id: block.id ?? null, type: block.type, reason: fenceReason(block) }], `${name}: import cannot bring it back, so it is reported with the fence's reason`);
      assert.equal(markdown, toMarkdown([block]), `${name}: a block round-trip mode cannot keep is written readably`);
    }
  }
});

// The one list-item row whose list reads back in its own Markdown; every other kept one comes
// back only by a fence of the whole list.
const NATIVE_IN_ITEM = ['list filled in a list item'];
const ITEM = 'in a list item';

test('round-trip mode keeps a block in a list item by a fence of the whole list, and a block in a callout inside the callout\'s own > [!tone] quote', () => {
  const contextual = FORMS.filter(([name]) => Object.keys(contexts).some((where) => name.endsWith(` ${where}`)));
  // Every base form allForms puts in a context (all but the value and id forms) is there in each one,
  // so a wrap that stops validating drops no row unseen, however many types the spec has.
  const form = (name) => name.slice(name.indexOf(' ') + 1);
  const wrapped = FORMS.filter(([name]) => !Object.keys(contexts).some((where) => name.endsWith(` ${where}`)) && !form(name).startsWith('value ') && form(name) !== 'id');
  assert.ok(wrapped.length >= MIN_BLOCK_GOLDENS, `${wrapped.length} base forms to put in a context`);
  assert.deepEqual(contextual.map(([name]) => name), wrapped.flatMap(([name]) => Object.keys(contexts).map((where) => `${name} ${where}`)), 'every base form in each context');
  const native = [];
  let fenced = 0;
  let quoted = 0;
  for (const [name, block] of contextual) {
    if (name.endsWith(` ${QUOTED}`)) {
      // The route: the callout's line, then the form as round-trip mode writes it alone, inside the quote.
      const alone = toMarkdown([block.slots.body[0]], ROUND_TRIP);
      if (alone.lost.length) continue;
      const { markdown, lost } = toMarkdown([block], ROUND_TRIP);
      assert.deepEqual(lost, [], name);
      assert.equal(markdown, `${quote(`[!info] Note\n\n${alone.markdown.trimEnd()}`)}\n`, `${name}: not the callout's own Markdown with the form inside`);
      quoted++;
      continue;
    }
    assert.ok(name.endsWith(` ${ITEM}`), name);
    if (!keepable(block)) continue;
    const { markdown, lost } = toMarkdown([block], ROUND_TRIP);
    assert.deepEqual(lost, [], name);
    if (NATIVE_IN_ITEM.includes(name)) {
      native.push(name);
      assert.equal(markdown, toMarkdown([block]), `${name}: written in its own Markdown`);
      continue;
    }
    // The route: exactly one fence holding the whole list, as the readable writer writes it.
    assert.equal(markdown, toMarkdown([{ type: 'code', lang: 'portabledoc', value: JSON.stringify([block]) }]), `${name}: not one fence of the whole list`);
    fenced++;
  }
  assert.deepEqual(native, NATIVE_IN_ITEM);
  // Blanking the stats golden's verdict is invalid, so there is no stats whitespace form in either context.
  assert.equal(fenced, 57, 'list-item rows kept by a fence of the whole list');
  assert.equal(quoted, 61, 'callout rows kept in the callout\'s own Markdown');
});

test('round-trip mode keeps a whole doc of every keepable form, in order, and fences a block its neighbour would change', () => {
  const ids = new Set();
  const blocks = FORMS.map(([, block]) => block).filter((block) => keepable(block) && (block.id === undefined || (!ids.has(block.id) && ids.add(block.id))));
  const { markdown, lost } = toMarkdown({ blocks }, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.deepEqual(fromMarkdown(markdown), currentNames(blocks));
  // Alone, each reads back; together, the emphasised paragraph reads as the diagram's caption.
  const pair = [{ type: 'diagram', source: 'graph TD; A-->B' }, { type: 'paragraph', content: [{ type: 'em', children: [{ type: 'text', value: 'Not a caption' }] }] }];
  const out = toMarkdown(pair, ROUND_TRIP);
  assert.deepEqual([out.lost, fromMarkdown(out.markdown)], [[], pair]);
  assert.match(out.markdown, /```portabledoc\n\[\{"type":"paragraph"/);
});

test('the README lists the types round-trip mode keeps as node packages/text/scripts/write-readme.mjs writes them today: the fence types and blockquote', () => {
  assert.equal(fs.readFileSync(new URL('README.md', import.meta.url), 'utf8'), readme(), 'stale: run node packages/text/scripts/write-readme.mjs');
  assert.deepEqual(keptTypes().fenced, [...FENCE_TYPES].sort());
  assert.ok(keptTypes().ownOnly.includes('blockquote'));
});

test('round-trip mode gives a doc back with current names, and lists a block whose fold would lose a value as old_name_dropped, with the fix', () => {
  // Old names alone come back under their current names. A heading stored under its old name is
  // written in its own Markdown, bare and in a callout; an eyebrow has none, so it is a fence.
  const heading = { type: 'heading', level: 2, text: 'H' };
  const note = (body) => ({ type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Note' }], slots: { body } });
  for (const [block, written] of [
    [heading, '## H\n'],
    [note([heading]), '> [!info] Note\n>\n> ## H\n'],
    [{ type: 'eyebrow', text: 'E' }, '```portabledoc\n[{"type":"eyebrow","text":"E"}]\n```\n'],
  ]) {
    const { markdown, lost } = toMarkdown([block], ROUND_TRIP);
    assert.deepEqual([lost, markdown, fromMarkdown(markdown)], [[], written, currentNames([block])], JSON.stringify(block));
  }
  // Two names with different values: no form brings both back, so the block is lost, own Markdown or fence.
  for (const [block, fix] of [[{ type: 'code', code: 'a', value: 'b' }, 'write value'], [{ type: 'eyebrow', text: 'E', content: [{ type: 'text', value: 'F' }] }, 'write content']]) {
    const { lost } = toMarkdown([block], ROUND_TRIP);
    assert.deepEqual(lost, [{ path: '/blocks/0', id: null, type: block.type, reason: 'old_name_dropped', fix }], JSON.stringify(block));
  }
});

test('round-trip mode reports a fence import would keep back for a reused id, and anything that is not a block; readable mode is unchanged', () => {
  const doc = [{ type: 'heading', level: 1, text: 'a', id: 'x' }, 'not a block', { type: 'heading', level: 1, text: 'b', id: 'x' }];
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, [
    { path: '/blocks/1', id: null, type: null, reason: 'not-a-block' },
    { path: '/blocks/2', id: 'x', type: 'heading', reason: 'id' },
  ]);
  assert.deepEqual(fromMarkdown(markdown), [currentNames(doc[0]), { type: 'heading', level: 1, content: [{ type: 'text', value: 'b' }] }]);
  assert.equal(toMarkdown(doc), '# a\n\n# b\n');
  assert.equal(toMarkdown(doc, { mode: 'readable' }), toMarkdown(doc));
});
