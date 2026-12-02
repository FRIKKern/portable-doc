// Every writer says what kind of callout it is and keeps its title. A callout's tone and title are
// what make it a callout; the word test (writers-keep-words.test.mjs) excuses the tone as a
// setting written as its label, and this test checks the label is there. Each callout in the
// shared cases (fixtures/) and the goldens is written alone, and the hard cases below (each tone and
// alias, titled or not, collapsible, in a list item, in a tab, in another callout) as they stand,
// by every writer in the registry (scripts/lib/writers.mjs), the email and chat writers and Slack
// Block Kit. Each output shows the tone in its format's way: the label from callout-tone.js (one
// table every text writer reads), Confluence's macro, an rst directive, an Org block, Slack's
// emoji, or HTML's tone class and role; then the title's words, the content's and the body's, in
// that order. Round-trip Markdown reads back as a callout of the same tone and title.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { body, bodyOf } from './blocks-prose.js';
import { TONE_ALIASES, TONE_TABLE, calloutTone, toneLabel } from './callout-tone.js';
import { toChatMessages, toEmailHtml, toLatex, toMarkdown, toPlainText, toSlackBlocks } from './index.js';
import { asList, isMap, nonblank, str } from './util.js';

/** Every string a Block Kit value holds but a block's type, in order. */
const kitText = (x) =>
  typeof x === 'string' ? x : Array.isArray(x) ? x.map(kitText).join('\n') : isMap(x) ? Object.entries(x).filter(([k]) => k !== 'type').map(([, v]) => kitText(v)).join('\n') : '';
// The writers outside the registry that write a callout for a person to read.
const MORE = [
  { name: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  { name: 'Slack chat', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'slack' }).join('\n\n') }) },
  { name: 'Discord chat', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'discord' }).join('\n\n') }) },
  { name: 'Slack Block Kit', write: (blocks) => ({ output: kitText(toSlackBlocks(blocks)) }) },
];
const ALL = [...WRITERS, ...MORE];

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
};

// Each format's own way to name a tone, where it has one; every other text writer writes the label.
const CONFLUENCE = { info: 'info', neutral: 'info', peace: 'info', success: 'tip', warning: 'note', danger: 'warning', loss: 'warning' };
const RST = { info: ['note', 'important', 'hint'], success: ['tip'], warning: ['warning', 'attention'], danger: ['danger', 'caution', 'error'], neutral: ['note'], loss: ['note'], peace: ['note'] };
const ORG = { info: ['NOTE', 'IMPORTANT'], success: ['TIP'], warning: ['WARNING'], danger: ['CAUTION'], neutral: ['NOTE'], loss: ['NOTE'], peace: ['NOTE'] };
const EMOJI = { info: 'ℹ️', neutral: '📝', peace: '🕊️', success: '✅', warning: '⚠️', danger: '⛔', loss: '🔻' };
const NATIVE = {
  Confluence: (out, tone) => out.includes(`ac:name="${CONFLUENCE[tone]}"`),
  reStructuredText: (out, tone) => RST[tone].some((k) => out.includes(`.. ${k}::`)),
  Org: (out, tone) => ORG[tone].some((k) => out.includes(`#+BEGIN_${k}`)),
  'Slack Block Kit': (out, tone) => out.includes(EMOJI[tone]),
};
/** Whether `out` names `tone`: HTML by its class, another format its own way or by the label. */
function toneShown(writer, out, tone) {
  if (HTML.includes(writer)) return out.includes(`bp-callout--${tone}"`);
  return NATIVE[writer]?.(out, tone) === true || new RegExp(`\\b${toneLabel(tone)}\\b`).test(out);
}

const isAlias = (c) => !Object.hasOwn(TONE_TABLE, str(c.tone)) && calloutTone(c.tone) !== 'info';
const inTab = (where) => where.includes('in a tab');
// What a writer may lose of a callout, each with why: [writer, 'tone' | 'role' | 'title' |
// 'content' | 'body' | '*', why, (case) => whether the row is for it]. This list only shrinks:
// each row must excuse a callout in this run.
const EXCUSED = [
  ...HTML.map((w) => [w, 'role', "the React callout's element has no role (note, or alert for a warning); Barkpark's walk.ex is its source (Z9), so the role comes there first", () => true]),
  ...HTML.map((w) => [w, 'tone', "the React callout's class names only the seven tones, so warn, tip, caution and error are drawn as info; Barkpark's callout golden pins warn as info (Z9)", (c) => isAlias(c.target)]),
  ...['email', 'Slack chat', 'Discord chat'].map((w) => [w, '*', 'a tabs block is not written at all: it has no words of its own, and its tabs are not read', (c) => inTab(c.where)]),
];

/** The first word of an inline body (an array of inline nodes, or a string) that no other node runs into. */
function firstWord(x) {
  const nodes = typeof x === 'string' ? [x] : asList(x).map((n) => (isMap(n) && n.type === 'text' && typeof n.value === 'string' ? n.value : null));
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i] === null) continue;
    const words = nodes[i].split(/[^\w]+/);
    // A word at a node's edge may run into its neighbour's.
    if (i > 0 && /^\w/.test(nodes[i])) words.shift();
    if (i < nodes.length - 1 && /\w$/.test(nodes[i])) words.pop();
    const word = words.find((w) => /^[A-Za-z]{3,}$/.test(w));
    if (word) return word;
  }
  return null;
}
/** The first word of a callout's body, when its first block is a paragraph or a list; else null. */
function bodyWord(c) {
  const first = asList(isMap(c.slots) ? c.slots.body : [])[0];
  if (!isMap(first)) return null;
  if (first.type === 'paragraph') return firstWord(body(first));
  const item = first.type === 'list' ? asList(first.items)[0] : null;
  return item === undefined || item === null ? null : firstWord(isMap(item) ? bodyOf(item, 'list.items[]') : item);
}
const titleWord = (c) => nonblank(c.title).split(/[^\w]+/).find((w) => /^[A-Za-z]{3,}$/.test(w)) ?? null;

/** Every callout in `x`, at any depth. */
function calloutsIn(x, out = []) {
  if (Array.isArray(x)) for (const y of x) calloutsIn(y, out);
  else if (isMap(x)) {
    if (x.type === 'callout') out.push(x);
    for (const v of Object.values(x)) calloutsIn(v, out);
  }
  return out;
}

/** What a writer loses of a case's callout: a Set of 'tone', 'role', and the first of 'title', 'content', 'body' it does not show in order. */
function losses(writer, c) {
  const { output, readBack, lost: dropped } = writer.write(c.blocks);
  const tone = calloutTone(c.target.tone);
  const lost = new Set();
  if (readBack) {
    if (dropped?.length) return null;
    const back = calloutsIn(readBack).filter((b) => calloutTone(b.tone) === tone);
    if (!back.length) lost.add('tone');
    else if (!back.some((b) => nonblank(b.title) === nonblank(c.target.title))) lost.add('title');
    return lost;
  }
  if (!toneShown(writer.name, output, tone)) lost.add('tone');
  if (HTML.includes(writer.name) && !/<[^>]*\bbp-callout\b[^>]*\brole="[^"]+"/.test(output)) lost.add('role');
  let at = 0;
  for (const [what, word] of [['title', titleWord(c.target)], ['content', firstWord(body(c.target))], ['body', bodyWord(c.target)]]) {
    if (!word) continue;
    const m = new RegExp(`\\b${word}\\b`).exec(output.slice(at));
    if (!m) {
      lost.add(what);
      break;
    }
    at += m.index + word.length;
  }
  return lost;
}

const t = (value) => [{ type: 'text', value }];
/** A callout titled "Back up first" with a list in its body. */
const backUp = (tone, more = {}) => ({
  type: 'callout',
  tone,
  title: 'Back up first',
  content: t('Stop the server before you copy.'),
  slots: { body: [{ type: 'list', ordered: false, items: [t('Copy everything'), t('Check the copy')] }] },
  ...more,
});
const untitled = (c) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'title'));
// The hard cases: [name, blocks, the callout checked].
const HARD = [
  ...[...Object.keys(TONE_TABLE), ...Object.keys(TONE_ALIASES)].flatMap((tone) => [
    [`a titled ${tone} callout`, [backUp(tone)]],
    [`an untitled ${tone} callout`, [untitled(backUp(tone))]],
  ]).map(([name, blocks]) => [name, blocks, blocks[0]]),
  ['a collapsible warning, open', [backUp('warning', { collapsible: true })]],
  ['a collapsible warning, folded', [backUp('warning', { collapsible: true, collapsed: true })]],
  ['an untitled collapsible danger', [untitled(backUp('danger', { collapsible: true }))]],
].map(([name, blocks, target = blocks[0]]) => [name, blocks, target]);
const inner = backUp('warning');
HARD.push(
  ['a warning in a list item', [{ type: 'list', ordered: false, items: [{ content: t('Before the upgrade'), children: [inner] }, t('Then upgrade')] }], inner],
  ['a danger in a tab', [{ type: 'tabs', tabs: [{ label: 'Linux', blocks: [{ type: 'paragraph', content: t('Open a shell') }, backUp('danger')] }] }], backUp('danger')],
  ['a warning in an info callout', [{ type: 'callout', tone: 'info', title: 'Outer box', content: t('Read this first'), slots: { body: [inner] } }], inner],
);

/** Every case as { where, blocks, target }: each callout of the shared cases and goldens alone, then the hard cases. */
async function cases() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  const seen = new Set();
  const out = [];
  for (const [doc, blocks] of docs) {
    for (const callout of calloutsIn(blocks)) {
      const key = JSON.stringify(callout);
      // A callout over KEEP_BYTES (the generated ones 1000 deep) is the word test's to read.
      if (key.length > KEEP_BYTES || seen.has(key)) continue;
      seen.add(key);
      out.push({ where: doc, blocks: [callout], target: callout });
    }
  }
  return [...out, ...HARD.map(([name, blocks, target]) => ({ where: `this test: ${name}`, blocks, target }))];
}

test("every writer shows each callout's tone its format's way, then its title, its content and its body, or a listed row excuses it", async () => {
  const all = await cases();
  assert.ok(all.length > HARD.length + 10, `${all.length} callouts`);
  assert.ok(all.some((c) => c.where.startsWith('goldens/')) && all.some((c) => c.where.startsWith('writers ')), 'the goldens and the writers cases hold callouts');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of ALL.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    let n = 0;
    for (const c of all) {
      const lost = losses(writer, c);
      if (lost === null) continue;
      for (const what of lost) {
        const row = EXCUSED.find(([w, a, , applies]) => w === writer.name && (a === what || a === '*') && applies(c));
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses the ${what} of the ${str(c.target.tone) || 'no-tone'} callout at ${c.where}`);
      }
      n++;
    }
    read.set(writer.name, n);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} callouts lose their tone, title or order`);
  // No skip-pass (Z8): each writer read most callouts.
  assert.deepEqual([...read].filter(([, n]) => n < all.length / 2).map(([w]) => w), [], 'a writer read too few callouts');
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no callout needs: take them out');
});

test('a warning titled "Back up first" with a list in its body reads as a warning, its title before its content, in Markdown, text, LaTeX, email, Slack and HTML', () => {
  const doc = [backUp('warning')];
  assert.match(toMarkdown(doc), /^> \*\*Warning — Back up first:\*\* Stop the server before you copy\.\n>\n> - Copy everything\n/);
  assert.match(toPlainText(doc), /^Warning — Back up first: Stop the server before you copy\.\n\n- Copy everything\n/);
  assert.match(toLatex(doc, { body: true }), /\\textbf\{Warning --- Back up first:\} Stop the server before you copy\./);
  assert.match(toEmailHtml(doc), /&nbsp; Warning — Back up first<\/div><p[^>]*>Stop the server/);
  assert.match(toChatMessages(doc, { flavor: 'slack' })[0], /^> \*Warning — Back up first\*\n> Stop the server/);
  assert.equal(toSlackBlocks(doc).messages[0].blocks[0].elements[0].text, '⚠️ *Back up first*');
  const html = WRITERS.find((w) => w.name === 'HTML').write(doc).output;
  assert.match(html, /<div class="bp-callout bp-callout--warning"><strong>Back up first<\/strong> <span>Stop the server/);
  for (const writer of ALL.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    const lost = [...losses(writer, { where: 'this test', blocks: doc, target: doc[0] })];
    assert.deepEqual(lost, HTML.includes(writer.name) ? ['role'] : [], writer.name);
  }
});

test('every text writer takes its tone labels from callout-tone.js: success is Success, an alias its tone\'s label', () => {
  for (const tone of [...Object.keys(TONE_TABLE), ...Object.keys(TONE_ALIASES), 'other', '']) {
    const label = toneLabel(tone);
    const doc = [{ type: 'callout', tone, content: t('Mind it') }];
    assert.ok(toMarkdown(doc).startsWith(`> **${label}:** Mind it`), `Markdown ${tone}`);
    assert.ok(toPlainText(doc).startsWith(`${label}: Mind it`), `text ${tone}`);
    assert.ok(toLatex(doc, { body: true }).includes(`\\textbf{${label}:} Mind it`), `LaTeX ${tone}`);
    assert.ok(toEmailHtml(doc).includes(`&nbsp; ${label}</div>`), `email ${tone}`);
    assert.ok(toChatMessages(doc, { flavor: 'discord' })[0].startsWith(`> **${label}**`), `chat ${tone}`);
  }
  assert.deepEqual([toneLabel('success'), toneLabel('tip'), toneLabel('warn'), toneLabel('caution'), toneLabel('note')], ['Success', 'Success', 'Warning', 'Danger', 'Info']);
  // No writer module makes a label of its own from a tone.
  const dir = new URL('./', import.meta.url);
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'callout-tone.js')) {
    const source = fs.readFileSync(new URL(file, dir), 'utf8');
    assert.doesNotMatch(source, /capitalize\([^)]*tone|tone\[0\]\.toUpperCase/, `${file} capitalizes a tone; read toneLabel from callout-tone.js`);
  }
  for (const file of ['blocks-prose.js', 'latex.js', 'man.js', 'wikitext.js', 'email-html.js', 'chat.js', 'slack-blocks.js', 'confluence.js']) {
    assert.match(fs.readFileSync(new URL(file, dir), 'utf8'), /from '\.\/callout-tone\.js'/, `${file} reads callout-tone.js`);
  }
});
