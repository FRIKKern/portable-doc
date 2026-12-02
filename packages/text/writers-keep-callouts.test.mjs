// Every writer keeps what makes a callout one: its tone, said in that format's way, and its title,
// before its content, with its body after. Each callout of the goldens and of the shared cases
// (fixtures/) is written alone, and the hard cases below (each tone and alias, with and without a
// title, collapsible, in a list item, in a tab, in another callout) whole, by every writer in the
// registry (scripts/lib/writers.mjs) and by the email and chat writers. The word test
// (writers-keep-words.test.mjs) excuses a tone as "a setting, written as its label"; this one
// checks the label is there. Every text writer reads that label from one table, callout-tone.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { toneOf as importedTone } from './admonition-import.js';
import { body } from './blocks-prose.js';
import { CALLOUT_TONES, TONE_ALIASES, toneLabel, toneOf } from './callout-tone.js';
import { toChatMessages, toEmailHtml, toLatex, toMan, toMarkdown, toPlainText, toWikitext } from './index.js';
import { isMap, str } from './util.js';

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
const BARKPARK = "Barkpark's walk.ex is the React callout's source (Z9), so it changes there first";
// What a writer may lose of a callout, each with why: [writer, 'tone' | 'title' | 'order' | 'role',
// the callouts it excuses, why]. This list only shrinks: each row must excuse a callout in this run.
const EXCUSED = [
  ...HTML.map((w) => [w, 'tone', (u) => !CALLOUT_TONES.includes(u.tone), `React's calloutToneClass knows the seven tones only, so an alias (tip, warn, caution, error) is written as info; ${BARKPARK}`]),
  ...HTML.map((w) => [w, 'role', () => true, `React writes a callout as a bare <div> or <details>, with no role="note"; ${BARKPARK}`]),
  ...['Confluence', 'reStructuredText', 'Org'].map((w) => [w, 'tone', (u) => u.place === 'in a tab', 'a tabs block is written as its plain text (heldText), so a callout in a tab is its label line, not a panel macro, a directive or a special block'])
];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'round-trip Markdown': 'it writes a callout as its own > [!tone] line or a portabledoc fence of its JSON, each read back as the same block: round-trip.test.mjs and round-trip-nesting.test.mjs pin it',
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
};
// Shared-case folders whose callouts this test does not read, each with why.
const FOLDERS_UNREAD = {
  'round-trip': "generated forms of each block, every one of them in an info callout whose content is 'Note': round-trip.test.mjs reads each back",
};
// Places a writer does not write yet, each with why: its callouts there are not read.
const NOT_PLACED = {
  'in a tab': {
    'email HTML': 'the email writer has no form for a tabs block yet: the whole block is left out',
    'slack chat': 'the chat writer has no form for a tabs block yet: the whole block is left out',
    'discord chat': 'the chat writer has no form for a tabs block yet: the whole block is left out',
  },
};
// The email and chat writers are no registry writers (NOT_A_WRITER), but each writes a doc's callouts.
const EXTRA = [
  { name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  ...['slack', 'discord'].map((flavor) => ({ name: `${flavor} chat`, writes: 'chat', write: (blocks) => ({ output: toChatMessages(blocks, { flavor }).join('\n\n') }) })),
];
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];

/* ── the hard cases ── */

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const items = (...words) => ({ type: 'list', ordered: false, items: words.map((w) => [t(w)]) });
const say = (tone, more = {}) => ({ type: 'callout', tone, content: [t('Copy the folder.')], slots: { body: [items('Then restart')] }, ...more });
const TONE_WORDS = [...CALLOUT_TONES, ...Object.keys(TONE_ALIASES)];
const HARD = [
  ...TONE_WORDS.flatMap((tone) => [
    [`${tone}, titled`, 'top level', [say(tone, { title: 'Back up first' })]],
    [`${tone}, untitled`, 'top level', [say(tone)]],
  ]),
  ['warning, collapsible and collapsed, titled', 'top level', [say('warning', { title: 'Back up first', collapsible: true, collapsed: true })]],
  ['success, collapsible and open, untitled', 'top level', [say('success', { collapsible: true })]],
  ['warning, titled, under a list item', 'in a list item', [{ type: 'list', ordered: false, items: [{ content: [t('Before you start')], children: [say('warning', { title: 'Back up first' })] }] }]],
  ['warning, titled, in a tab', 'in a tab', [{ type: 'tabs', tabs: [{ label: 'Linux', blocks: [say('warning', { title: 'Back up first' })] }] }]],
  [
    'danger, titled, in an info callout',
    'in a callout',
    [{ type: 'callout', tone: 'info', title: 'Read this', content: [t('Outer words.')], slots: { body: [{ type: 'callout', tone: 'danger', title: 'Mind the gap', content: [t('Inside words.')], slots: { body: [p('Deeper body.')] } }] } }],
  ],
];

/** The words of a value, as each writer writes them. */
function textOf(x) {
  if (typeof x === 'string') return x;
  if (Array.isArray(x)) return x.map(textOf).join(' ');
  if (!isMap(x)) return '';
  return ['value', 'text', 'children', 'content', 'items'].filter((k) => k in x).map((k) => textOf(x[k])).join(' ');
}
// A callout's part is found by its first word of two letters or more, which every format's escapes leave whole.
const anchor = (s) => s.match(/[\p{L}\p{N}]{2,}/u)?.[0] ?? null;
// A body's first block is found by its words where it is prose: a paragraph, a list or a callout's content.
const bodyAnchor = (b) => (isMap(b) && ['paragraph', 'list', 'callout'].includes(b.type) ? anchor(textOf(b.type === 'callout' ? body(b) : b)) : null);

/** A callout in `blocks`, as what this test reads of it. */
function unitOf(where, place, blocks, b) {
  const first = isMap(b.slots) && Array.isArray(b.slots.body) ? b.slots.body[0] : undefined;
  return { where, place, blocks, tone: str(b.tone), title: anchor(str(b.title)), content: anchor(textOf(body(b))), body: bodyAnchor(first) };
}

// A chain of callouts, each in the one before (the 101-deep shared case), is read to this many deep:
// a deeper one is the same callout again.
const DEEPEST = 4;
/** Each callout in `x`, nested ones too, to DEEPEST callouts deep. */
function calloutsIn(x, out = [], deep = 0) {
  if (Array.isArray(x)) x.forEach((y) => calloutsIn(y, out, deep));
  else if (isMap(x)) {
    const callout = x.type === 'callout';
    if (callout && deep >= DEEPEST) return out;
    if (callout) out.push(x);
    Object.values(x).forEach((v) => calloutsIn(v, out, callout ? deep + 1 : deep));
  }
  return out;
}

/** Every callout of the goldens and the shared cases, each written alone, and of the hard cases, each written in its place. */
async function allUnits() {
  const docs = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their callouts only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) if (!Object.hasOwn(FOLDERS_UNREAD, folder)) docs.push([`${folder} ${name}`, blocks]);
  const out = [];
  const seen = new Set();
  for (const [where, blocks] of docs) {
    for (const b of calloutsIn(blocks)) {
      const key = JSON.stringify(b);
      if (!seen.has(key) && seen.add(key)) out.push(unitOf(where, 'alone', [b], b));
    }
  }
  for (const [name, place, blocks] of HARD) {
    assert.ok(validate({ blocks }).ok, name);
    for (const b of calloutsIn(blocks)) out.push(unitOf(`this test: ${name}`, place, blocks, b));
  }
  return out;
}

/* ── how each format says a tone ── */

// Each tone as the formats with their own kinds of callout name it.
const CONFLUENCE = { info: 'info', neutral: 'info', peace: 'info', success: 'tip', warning: 'note', danger: 'warning', loss: 'warning' };
const RST = { info: 'note', neutral: 'note', peace: 'note', success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };
const ORG = { info: 'NOTE', neutral: 'NOTE', peace: 'NOTE', success: 'TIP', warning: 'WARNING', danger: 'CAUTION', loss: 'CAUTION' };
const RST_OWN = new Set(['attention', 'caution', 'danger', 'error', 'hint', 'important', 'note', 'tip', 'warning']);
const ORG_OWN = new Set(['note', 'tip', 'warning', 'important', 'caution']);
// What shows the tone, any one of them: the label (callout-tone.js) where the format writes words,
// else the format's own kind: a panel macro, a directive or a special block of the tone's name, or the nearest.
const TONE_MARKS = {
  markdown: (raw) => [toneLabel(raw)],
  text: (raw) => [toneLabel(raw)],
  latex: (raw) => [`\\textbf{${toneLabel(raw)}`],
  roff: (raw) => [toneLabel(raw)],
  wikitext: (raw) => [toneLabel(raw)],
  email: (raw) => [toneLabel(raw)],
  chat: (raw) => [toneLabel(raw)],
  xml: (raw) => [`ac:name="${CONFLUENCE[toneOf(raw)]}"`],
  rst: (raw) => [`.. ${RST[toneOf(raw)]}::`, ...(RST_OWN.has(raw) ? [`.. ${raw}::`] : [])],
  org: (raw) => [`#+BEGIN_${ORG[toneOf(raw)]}`, ...(ORG_OWN.has(raw) ? [`#+BEGIN_${raw.toUpperCase()}`] : [])],
  html: (raw) => [`class="bp-callout bp-callout--${toneOf(raw)}"`],
};
// roff's escapes read back, so a word with a - in it is found.
const unroff = (s) => s.replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\'));

/** What `writer` loses of the unit: 'tone', 'title', 'order' (title, content and body out of order) or, in HTML, 'role'. */
function losses(writer, unit) {
  const raw = writer.write(unit.blocks).output;
  const out = writer.writes === 'roff' ? unroff(raw) : raw;
  const lost = [];
  const marks = TONE_MARKS[writer.writes](unit.tone).map((m) => out.indexOf(m)).filter((i) => i !== -1);
  const toneAt = marks.reduce((a, b) => Math.min(a, b), Infinity);
  if (toneAt === Infinity) lost.push('tone');
  if (unit.title !== null && !out.includes(unit.title)) lost.push('title');
  // The title, the content and the body's first block, each found after the one before.
  let at = 0;
  let first = null;
  for (const [part, word] of [['title', unit.title], ['content', unit.content], ['body', unit.body]]) {
    if (word === null || (part === 'title' && lost.includes('title'))) continue;
    const i = out.indexOf(word, at);
    if (i === -1) {
      lost.push('order');
      break;
    }
    if (part !== 'title' && first === null) first = i;
    at = i + word.length;
  }
  // The tone is said before the content (or the body, when there is no content).
  if (toneAt !== Infinity && first !== null && toneAt > first && !lost.includes('order')) lost.push('order');
  if (writer.writes === 'html' && !/\brole="note"/.test(out)) lost.push('role');
  return lost;
}

test("every writer shows each callout's tone and title before its content, and its body after, or a listed row excuses it", async () => {
  const units = await allUnits();
  // No skip-pass (Z8): the golden callout, the shared cases' callouts and each hard case.
  assert.ok(units.length >= HARD.length + 10, `${units.length} callouts`);
  for (const tone of TONE_WORDS) assert.ok(units.some((u) => u.tone === tone && u.title !== null) && units.some((u) => u.tone === tone && u.title === null), `no titled and untitled ${tone} callout`);
  for (const place of ['top level', 'in a list item', 'in a tab', 'in a callout', 'alone']) assert.ok(units.some((u) => u.place === place), `no callout ${place}`);
  assert.ok(units.some((u) => u.where.startsWith('goldens/')) && units.some((u) => u.where.startsWith('nesting ')), 'no golden or shared-case callout');
  assert.ok(units.some((u) => u.body !== null) && units.some((u) => u.content === null && u.body !== null), 'no callout with a body, or with a body and no content');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  assert.deepEqual(Object.values(NOT_PLACED).flatMap((m) => Object.keys(m)).filter((name) => !ALL.some((w) => w.name === name)), [], 'NOT_PLACED names a writer this test does not run');
  const used = new Set();
  const wrong = [];
  for (const writer of ALL) {
    for (const unit of units) {
      if (Object.hasOwn(NOT_PLACED[unit.place] ?? {}, writer.name)) continue;
      for (const what of losses(writer, unit)) {
        const row = EXCUSED.find(([w, a, when]) => w === writer.name && a === what && when(unit));
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses the ${what} of the ${unit.tone || 'toneless'} callout ${unit.place} at ${unit.where}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} callouts lose a part`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no callout needs: take them out');
});

test('a warning callout titled "Back up first" with a list in its body reads as a warning with its title before its content', () => {
  const doc = [say('warning', { title: 'Back up first' })];
  assert.equal(toMarkdown(doc), '> **Warning — Back up first:** Copy the folder.\n>\n> - Then restart\n');
  assert.equal(toPlainText(doc), 'Warning — Back up first: Copy the folder.\n\n- Then restart\n');
  const tex = toLatex(doc, { body: true });
  assert.ok(tex.includes('\\textbf{Warning — Back up first:} Copy the folder.'), tex);
  const mail = toEmailHtml(doc);
  assert.ok(mail.includes('&nbsp; Warning — Back up first<') && mail.indexOf('Back up first') < mail.indexOf('Copy the folder.'), mail);
  const slack = toChatMessages(doc, { flavor: 'slack' }).join('\n\n');
  assert.ok(slack.startsWith('> *Warning — Back up first*\n> Copy the folder.'), slack);
  const html = WRITERS.find((w) => w.name === 'HTML').write(doc).output;
  assert.ok(html.includes('<div class="bp-callout bp-callout--warning"><strong>Back up first</strong> <span>Copy the folder.</span>'), html);
});

test('every text writer says a tone, and each alias, by the one label table', () => {
  assert.deepEqual(Object.keys(TONE_ALIASES).map(importedTone), Object.keys(TONE_ALIASES).map(toneOf), 'import reads an alias as the writers do');
  assert.equal(toneLabel('tip'), toneLabel('success'));
  assert.equal(toneLabel('somewhere'), 'Info');
  for (const tone of TONE_WORDS) {
    const label = toneLabel(tone);
    assert.equal(label, CALLOUT_TONES.map((x) => x[0].toUpperCase() + x.slice(1))[CALLOUT_TONES.indexOf(toneOf(tone))], tone);
    const doc = [{ type: 'callout', tone, content: [t('x')] }];
    assert.equal(toMarkdown(doc), `> **${label}:** x\n`, tone);
    assert.equal(toPlainText(doc), `${label}: x\n`, tone);
    assert.ok(toLatex(doc, { body: true }).includes(`\\textbf{${label}:} x`), tone);
    assert.ok(toEmailHtml(doc).includes(`&nbsp; ${label}<`), tone);
    for (const flavor of ['slack', 'discord']) assert.ok(toChatMessages(doc, { flavor })[0].includes(flavor === 'slack' ? `*${label}*` : `**${label}**`), `${flavor} ${tone}`);
    assert.ok(toMan(doc).includes(`\\f[B]${label}\\f[R]`), tone);
    assert.ok(toWikitext(doc).includes(`'''${label}'''`), tone);
  }
});
