// Every writer says what kind of callout it writes and keeps its title. A callout's tone (info,
// success, warning, danger, neutral, loss, peace, or an alias: note, tip, warn, caution, ...) and
// its title are what make it a callout; the word test excuses the tone as "a setting, written as
// its label" and checks no label. Here each callout in the shared cases (fixtures/), the goldens
// and the cases below is written alone by every writer in the registry (scripts/lib/writers.mjs),
// and by the Markdown callout flavours, the email writer and the chat writers; each output must
// show the tone in its format's way, from the one table (callout-tone.js), then the title's words,
// then the content, then the body. A callout in a list item, a tab and another callout is written
// in place too. What a writer cannot show yet is a listed row, and the list only shrinks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { body } from './blocks-prose.js';
import { TONE_ALIASES, TONE_FORMS, calloutTone } from './callout-tone.js';
import { itemContent } from './confluence.js';
import { inlineText } from './inline.js';
import { toChatMessages, toEmailHtml, toMarkdown, toSlackBlocks } from './index.js';
import { asList, isMap, nonblank, str } from './util.js';

/** Every string a Block Kit value holds but a block's type, in order. */
const kitText = (x) =>
  typeof x === 'string' ? x : Array.isArray(x) ? x.map(kitText).join('\n') : isMap(x) ? Object.entries(x).filter(([k]) => k !== 'type').map(([, v]) => kitText(v)).join('\n') : '';

// Writers no registry row holds, each a format a callout is read in: the Markdown flavours,
// email and chat.
const MORE = [
  { name: 'readable Markdown, GitHub alerts', writes: 'github', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'github' }) }) },
  { name: 'readable Markdown, MkDocs', writes: 'mkdocs', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'mkdocs' }) }) },
  { name: 'readable Markdown, Docusaurus', writes: 'docusaurus', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'docusaurus' }) }) },
  { name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  { name: 'Slack chat', writes: 'slack', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'slack' }).join('\n') }) },
  { name: 'Discord chat', writes: 'discord', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'discord' }).join('\n') }) },
  { name: 'Slack Block Kit', writes: 'slack-kit', write: (blocks) => ({ output: kitText(toSlackBlocks(blocks)) }) },
];

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
const REACT = "the React callout (core.ts) mirrors Barkpark's walk.ex, its source (Z9), so it changes there first";
// What a writer may not show of a callout yet, each with why: [writer, 'tone' | 'alias' | 'title'
// | 'order' | 'role', why]. 'alias' is a tone named by an alias or in capitals. This list only
// shrinks: each row must excuse a callout in this run.
const EXCUSED = [
  ...HTML.map((w) => [w, 'alias', `its class names only the seven tones as written, so warn, tip or Warning is bp-callout--info; ${REACT}`]),
  ...HTML.map((w) => [w, 'role', `its <div> or <details> has no role="note" a screen reader names it by; ${REACT}`]),
];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
};

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The tone as each format shows it, as a RegExp: a label, a marker, a class, a macro or an emoji.
const TONE_SHOWN = {
  markdown: (f) => new RegExp(escRe(`**${f.label}`)),
  text: (f) => new RegExp(`(?<![\\p{L}\\p{N}])${f.label}(?![\\p{L}\\p{N}])`, 'u'),
  latex: (f) => new RegExp(escRe(`\\textbf{${f.label}`)),
  roff: (f) => new RegExp(escRe(`\\f[B]${f.label}`)),
  xml: (f) => new RegExp(escRe(`ac:name="${f.panel}"`)),
  html: (f, tone) => new RegExp(escRe(`class="bp-callout bp-callout--${tone}"`)),
  github: (f) => new RegExp(escRe(`[!${f.github}]`)),
  mkdocs: (f) => new RegExp(`(?:!!!|\\?\\?\\?\\+?) ${f.admonition}(?= |\\n|$)`),
  docusaurus: (f) => new RegExp(`:{3,}${f.admonition}(?=\\[|\\n|$)`),
  email: (f) => new RegExp(escRe(`&nbsp; ${f.label}`)),
  slack: (f) => new RegExp(escRe(`*${f.label}`)),
  discord: (f) => new RegExp(escRe(`**${f.label}`)),
  'slack-kit': (f) => new RegExp(escRe(f.emoji)),
};

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const inlineWords = (x) => wordsIn(typeof x === 'string' ? x : inlineText(x));
const bodyOf = (b) => (isMap(b.slots) ? asList(b.slots.body) : []);
/** The first word of a body's first block, where that block is prose; else null. */
function bodyWord(b) {
  const first = bodyOf(b)[0];
  if (!isMap(first)) return null;
  if (first.type === 'paragraph' || first.type === 'heading') return inlineWords(body(first))[0] ?? null;
  if (first.type === 'list') return inlineWords(itemContent(asList(first.items)[0]))[0] ?? null;
  return null;
}
const isAlias = (b) => calloutTone(b.tone) !== str(b.tone);

/** What a writer does not show of the callout `b`, written alone or as `blocks`: a Set of kinds. */
function misses(writer, b, blocks = [b]) {
  const { output, lost = [], readBack } = writer.write(blocks);
  const out = new Set();
  if (lost.some((l) => l === '/blocks/0' || l.startsWith('/blocks/0/'))) return null;
  const tone = calloutTone(b.tone);
  if (readBack) {
    const back = calloutsIn(readBack)[0]?.[1];
    if (!back || calloutTone(back.tone) !== tone) out.add('tone');
    else if (nonblank(back.title) !== nonblank(b.title)) out.add('title');
    return out;
  }
  const shown = TONE_SHOWN[writer.writes](TONE_FORMS[tone], tone).exec(output);
  let at = 0;
  if (!shown) out.add(isAlias(b) ? 'alias' : 'tone');
  else {
    at = shown.index + shown[0].length;
    if (writer.writes === 'html' && !/\brole="/.test(output.slice(output.lastIndexOf('<', shown.index), output.indexOf('>', shown.index) + 1))) out.add('role');
  }
  // Then the title's words, the content's first word and the body's first word, in that order.
  const find = (word) => {
    const i = output.indexOf(word, at);
    if (i >= 0) at = i + word.length;
    return i >= 0;
  };
  if (!wordsIn(nonblank(b.title)).every(find)) out.add('title');
  else if (![inlineWords(body(b))[0], bodyWord(b)].filter(Boolean).every(find)) out.add('order');
  return out;
}

/** Every callout in `x`, at any depth, as [path, callout]. */
function calloutsIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => calloutsIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (x.type === 'callout') out.push([path, x]);
    for (const [key, value] of Object.entries(x)) calloutsIn(value, `${path}/${key}`, out);
  }
  return out;
}
const calloutDepth = (x) => (Array.isArray(x) ? x.reduce((m, y) => Math.max(m, calloutDepth(y)), 0) : isMap(x) ? Object.values(x).reduce((m, y) => Math.max(m, calloutDepth(y)), 0) + (x.type === 'callout' ? 1 : 0) : 0);

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const BACK_UP = {
  type: 'callout',
  tone: 'warning',
  title: 'Back up first',
  content: [t('Keep a copy of the data.')],
  slots: { body: [{ type: 'list', ordered: false, items: [[t('Export it')], [t('Check it')]] }] },
};
// Each tone and alias, with a title and without; folded and open; the one a person reads first.
const TONE_WORDS = [...Object.keys(TONE_FORMS), ...Object.keys(TONE_ALIASES), 'Warning', 'TIP'];
const HARD = {
  ...Object.fromEntries(TONE_WORDS.map((tone) => [`a ${tone} callout`, { type: 'callout', tone, content: [t(`Said as ${tone}.`)], slots: { body: [p('More below.')] } }])),
  ...Object.fromEntries(TONE_WORDS.map((tone) => [`a ${tone} callout with a title`, { type: 'callout', tone, title: `Titled ${tone}`, content: [t('Read this.')] }])),
  'a callout with no tone': { type: 'callout', title: 'No tone', content: [t('Read this.')] },
  'a folded callout': { type: 'callout', tone: 'danger', title: 'Folded away', collapsible: true, collapsed: true, content: [t('Opened on asking.')], slots: { body: [p('Then this.')] } },
  'an open collapsible callout': { type: 'callout', tone: 'tip', collapsible: true, content: [t('Open by default.')] },
  'a warning titled Back up first': BACK_UP,
};

/** Whether `x` as JSON is at most about `cap` characters, read no further than that. */
function within(x, cap) {
  let left = cap;
  const walk = (y) => {
    if (typeof y === 'string') left -= y.length + 2;
    else if (Array.isArray(y) || isMap(y)) {
      left -= 2;
      for (const [k, v] of Object.entries(y)) {
        left -= Array.isArray(y) ? 1 : k.length + 4;
        if (left >= 0) walk(v);
      }
    } else left -= 8;
  };
  walk(x);
  return left >= 0;
}

/** Every callout of the shared cases, the goldens and the cases above, as { where, callout }, each once. */
async function sharedCallouts() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, block] of Object.entries(HARD)) docs.push([`this test: ${name}`, [block]]);
  const seen = new Set();
  const out = [];
  for (const [doc, blocks] of docs) {
    for (const [path, callout] of calloutsIn(blocks)) {
      // A callout past KEEP_BYTES is one of the 1000-deep chain's; the callouts inside it are judged.
      if (!within(callout, KEEP_BYTES)) continue;
      const key = JSON.stringify(callout);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${path} of ${doc}`, callout });
    }
  }
  return out;
}

// Round-trip Markdown reads back each write; a callout with more than 10 callouts in its body takes seconds.
const slow = (writer, callout) => writer.name === 'round-trip Markdown' && calloutDepth(bodyOf(callout)) > 10;
const judged = () => [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...MORE];

test("every writer shows each callout's tone in its format's way, then its title, then its content and body, or a listed row excuses it", async () => {
  const callouts = await sharedCallouts();
  assert.ok(callouts.length >= Object.keys(HARD).length + 10, `${callouts.length} callouts`);
  // The callout golden: a warn callout titled Heads up.
  assert.ok(callouts.some(({ callout }) => callout.tone === 'warn' && callout.title === 'Heads up'), 'the callout golden');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of judged()) {
    assert.ok(TONE_SHOWN[writer.writes] || writer.write([]).readBack, `${writer.name}: no way to read a tone in ${writer.writes}; add one, or name it in UNREAD with why`);
    let n = 0;
    let owed = 0;
    for (const { where, callout } of callouts) {
      if (slow(writer, callout)) continue;
      owed++;
      const missed = misses(writer, callout);
      if (missed === null) continue;
      for (const kind of missed) {
        const row = EXCUSED.find(([w, k]) => w === writer.name && k === kind);
        if (row) used.add(row);
        else wrong.push(`${writer.name}: the ${kind} of the callout at ${where}`);
      }
      n++;
    }
    read.set(writer.name, [n, owed]);
  }
  assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} callouts not shown as callouts`);
  // No skip-pass (Z8): each writer judged most of the callouts it is given, and was given the cases above at least.
  assert.deepEqual([...read].filter(([, [n, owed]]) => n < owed / 2 || owed < Object.keys(HARD).length).map(([w]) => w), [], 'a writer judged too few callouts');
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, k]) => `${w} ${k}`), [], 'excused rows no callout needs: take them out');
});

// The writers that place a block in a list item, a tab and a callout's body as they place it alone.
const PLACING = ['readable Markdown', 'plain text', 'LaTeX', ...HTML, 'readable Markdown, GitHub alerts', 'readable Markdown, MkDocs', 'readable Markdown, Docusaurus'];
const inner = (tone, title) => ({ type: 'callout', tone, title, content: [t(`Inside ${title}.`)], slots: { body: [p(`Below ${title}.`)] } });
const PLACED = {
  'in a list item': [inner('danger', 'Listed one'), (c) => ({ type: 'list', ordered: false, items: [{ content: [t('First step')], children: [c] }, [t('Then the next')]] })],
  'in a tab': [inner('success', 'Tabbed one'), (c) => ({ type: 'tabs', tabs: [{ label: 'Linux', blocks: [p('Open a shell.'), c] }, { label: 'Mac', blocks: [p('Open Terminal.')] }] })],
  'nested in another callout': [inner('warning', 'Inner one'), (c) => ({ type: 'callout', tone: 'neutral', content: [t('Outer words.')], slots: { body: [p('Outer body.'), c] } })],
};

test('a callout in a list item, a tab and another callout shows its tone, then its title, content and body, in place', () => {
  const writers = [...WRITERS, ...MORE];
  assert.deepEqual(PLACING.filter((name) => !writers.some((w) => w.name === name)), []);
  for (const name of PLACING) {
    const writer = writers.find((w) => w.name === name);
    for (const [place, [callout, around]] of Object.entries(PLACED)) {
      const missed = [...(misses(writer, callout, [around(callout)]) ?? ['all'])].filter((kind) => !EXCUSED.some(([w, k]) => w === name && k === kind));
      assert.deepEqual(missed, [], `${name}: a callout ${place}`);
    }
  }
});

test('a warning titled "Back up first" with a list in its body reads as a warning, its title before its content, in each format', () => {
  const out = (name) => [...WRITERS, ...MORE].find((w) => w.name === name).write([BACK_UP]).output;
  assert.equal(out('readable Markdown'), '> **Warning — Back up first:** Keep a copy of the data.\n>\n> - Export it\n> - Check it\n');
  assert.equal(out('plain text'), 'Warning — Back up first: Keep a copy of the data.\n\n- Export it\n- Check it\n');
  assert.ok(out('LaTeX').includes('\\textbf{Warning — Back up first:} Keep a copy of the data.'), out('LaTeX'));
  assert.ok(out('email HTML').includes('&nbsp; Warning — Back up first<'), out('email HTML'));
  assert.ok(out('Slack chat').includes('*Warning — Back up first*'), out('Slack chat'));
  assert.ok(out('Slack Block Kit').includes('⚠️ *Back up first*'), out('Slack Block Kit'));
  assert.ok(out('HTML').includes('class="bp-callout bp-callout--warning"><strong>Back up first</strong> <span>Keep a copy of the data.</span>'), out('HTML'));
  assert.ok(out('readable Markdown, GitHub alerts').startsWith('> [!WARNING]\n> **Back up first**\n'), out('readable Markdown, GitHub alerts'));
});

// The text writers that name a tone, each reading it from callout-tone.js and spelling none itself.
const TONE_READERS = ['blocks-prose', 'callout-flavors', 'confluence', 'email-html', 'slack-blocks', 'latex', 'man', 'chat'];

test('the tone table is the one source: seven tones, each alias one of them, and no text writer spells a tone of its own', () => {
  assert.deepEqual(Object.keys(TONE_FORMS).sort(), ['danger', 'info', 'loss', 'neutral', 'peace', 'success', 'warning']);
  for (const [alias, tone] of Object.entries(TONE_ALIASES)) assert.ok(Object.hasOwn(TONE_FORMS, tone), `${alias} → ${tone}`);
  assert.deepEqual([calloutTone(' Warn '), calloutTone('TIP'), calloutTone('nonsense'), calloutTone(undefined)], ['warning', 'success', 'info', 'info']);
  for (const name of TONE_READERS) {
    const source = fs.readFileSync(new URL(`${name}.js`, import.meta.url), 'utf8');
    assert.match(source, /from '\.\/callout-tone\.js'/, `${name}.js does not read callout-tone.js`);
    assert.doesNotMatch(source, /'(?:success|warning|danger|neutral|loss|peace)'|capitalize\(tone/, `${name}.js spells a tone of its own`);
  }
});
