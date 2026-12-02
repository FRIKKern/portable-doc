// Every writer keeps what makes a callout a callout: its tone, shown in that format's way, and its
// title's words before its content, its body after. Each callout in the shared cases (fixtures/)
// and the goldens is written alone, and each of this test's own (every tone and alias, with and
// without a title, collapsible) at the top, in a list item, in a tab and in another callout, by
// every writer in the registry (scripts/lib/writers.mjs), by toMarkdown's other callouts flavours,
// by the email writer and by both chat flavours. The word test (writers-keep-words.test.mjs)
// excuses a tone as "a setting, written as its label" without looking for the label; this one looks.
// Each tone's label, alert, admonition type and panel come from one table, callout-tone.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { CALLOUT_TONES, TONE_ALIASES, calloutHead, calloutTone } from './callout-tone.js';
import { toChatMessages } from './chat.js';
import { toEmailHtml } from './email-html.js';
import { toMarkdown } from './index.js';
import { asList, isMap, nonblank } from './util.js';

const wordsIn = (s) => (s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? []).map((w) => w.toLowerCase());
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** HTML or XML as its text: tags out, an image's alt kept, the five escapes read back. */
const tagText = (s) =>
  s
    .replace(/<[^>]*\balt="([^"]*)"[^>]*>/g, ' $1 ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
const IN_A_TAB = 'in a tab';
// LaTeX, Confluence and the man page have no form for a tabs block: they write it as its plain
// text, where a callout is led by its label. There, the label is how the tone shows.
const PLAIN_IN = [IN_A_TAB];
const label = (tone) => CALLOUT_TONES[tone].label;
const re = (s, flags = 'i') => new RegExp(s, flags);

/**
 * How each writer shows a tone: `mark(tone)` a pattern its output holds for that tone, and
 * `labels` when it also writes the tone's label word before the title. `plainIn` names the places
 * it writes as plain text; `readBack` checks the blocks the output reads back as instead.
 */
const FORMS = {
  'readable Markdown': { labels: true, mark: (tone) => re(`\\*\\*${label(tone)}\\b`) },
  'plain text': { labels: true, mark: null },
  LaTeX: { labels: true, mark: (tone) => re(`\\\\textbf\\{${label(tone)}\\b`), plainIn: PLAIN_IN },
  Confluence: { labels: false, mark: (tone) => re(`<ac:structured-macro ac:name="${CALLOUT_TONES[tone].panel}">`, ''), plainIn: PLAIN_IN },
  'man page': { labels: true, mark: (tone) => re(`\\\\f\\[B\\]${label(tone)}\\b`), plainIn: PLAIN_IN },
  'round-trip Markdown': { readBack: true },
  ...Object.fromEntries(HTML.map((name) => [name, { labels: false, mark: (tone) => re(`<(?:div|details)\\b[^>]*\\bclass="bp-callout bp-callout--${tone}"[^>]*>`, ''), role: true }])),
  'GitHub alerts': { labels: false, mark: (tone) => re(`\\[!${CALLOUT_TONES[tone].github}\\]`, '') },
  'MkDocs admonitions': { labels: false, mark: (tone) => re(`^[ >]*(?:!!!|\\?\\?\\?\\+?) ${CALLOUT_TONES[tone].admonition}\\b`, 'm') },
  'Docusaurus admonitions': { labels: false, mark: (tone) => re(`^[ >]*:{3,}${CALLOUT_TONES[tone].admonition}\\b`, 'm') },
  email: { labels: true, mark: (tone) => re(`&nbsp; ${label(tone)}\\b`) },
  Slack: { labels: true, mark: (tone) => re(`(?:^|[\\s>])\\*${label(tone)}\\b`) },
  Discord: { labels: true, mark: (tone) => re(`\\*\\*${label(tone)}\\b`) },
};

// Writers outside the registry that write callouts: toMarkdown's other `callouts` flavours, the
// email body and the chat messages (scripts/lib/not-a-writer.mjs says why the last two are not in it).
const MORE = [
  { name: 'GitHub alerts', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'github' }) }) },
  { name: 'MkDocs admonitions', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'mkdocs' }) }) },
  { name: 'Docusaurus admonitions', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'docusaurus' }) }) },
  { name: 'email', writes: 'html', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  { name: 'Slack', writes: 'text', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'slack' }).join('\n\n') }) },
  { name: 'Discord', writes: 'text', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'discord' }).join('\n\n') }) },
];

// What a writer may not show of a callout, each with why: [writer, 'role' | 'alias' | a place, why].
// 'alias': a stored alias of a tone (tip, warn) shown as info. A place: the callouts there are not
// written at all. This list only shrinks: each row must excuse a callout in this run.
const SYNCED = "the React renderer mirrors Barkpark's walk.ex, its source (Z9), so the change comes there first";
const EXCUSED = [
  ...HTML.map((w) => [w, 'role', `the callout is a <div> or <details> with its tone as a class and no role; ${SYNCED}`]),
  ...HTML.map((w) => [w, 'alias', `it reads the seven tones alone, so a stored alias such as warn is drawn as info; ${SYNCED}`]),
  ...['email', 'Slack', 'Discord'].map((w) => [w, IN_A_TAB, 'it has no form for a tabs block and writes none of its words; the word test does not read it either']),
];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
};
// Round-trip Markdown reads back each block it writes, which takes seconds on a doc over KEEP_BYTES.
const big = (blocks) => JSON.stringify(blocks).length > KEEP_BYTES;

const isCallout = (x) => isMap(x) && x.type === 'callout';
/** Every callout anywhere in `x`, nested ones too, as [path, callout]. */
function calloutsIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => calloutsIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (isCallout(x)) out.push([path, x]);
    for (const [key, value] of Object.entries(x)) calloutsIn(value, `${path}/${key}`, out);
  }
  return out;
}

/** The first word of the first plain text node in an inline array, else null. */
function textWord(nodes) {
  if (!Array.isArray(nodes)) return null;
  for (const n of nodes) {
    const s = typeof n === 'string' ? n : isMap(n) && n.type === 'text' && typeof n.value === 'string' ? n.value : '';
    const [w] = wordsIn(s);
    if (w) return w;
  }
  return null;
}

/** The first word of a callout's body that this test can find: a paragraph's, a heading's or a list's first item's. */
function bodyWord(b) {
  for (const x of isMap(b.slots) ? asList(b.slots.body) : []) {
    if (!isMap(x)) continue;
    const first = Array.isArray(x.items) ? x.items[0] : undefined;
    const w =
      x.type === 'paragraph' || x.type === 'heading'
        ? textWord(x.content)
        : x.type === 'list' && first !== undefined
          ? textWord(Array.isArray(first) ? first : isMap(first) ? first.content : null)
          : null;
    if (w) return w;
  }
  return null;
}

/**
 * What a callout owes each writer: its tone (aliases read), whether that tone is an alias, its
 * label's words and its title's (the title alone when it is the label), then its content's first
 * word and its body's.
 */
function owed(b) {
  const tone = calloutTone(b);
  const title = nonblank(b.title);
  const same = title.toLowerCase() === label(tone).toLowerCase();
  const after = [textWord(b.content), bodyWord(b)].filter(Boolean);
  return {
    tone,
    alias: Object.hasOwn(TONE_ALIASES, String(b.tone)),
    labelled: [...(same ? [] : wordsIn(label(tone))), ...wordsIn(title), ...after],
    ordered: [...wordsIn(title), ...after],
  };
}

/** Whether `want` is in `words` in order, other words between. */
function inOrder(words, want) {
  let at = 0;
  for (const w of want) {
    at = words.indexOf(w, at);
    if (at < 0) return false;
    at++;
  }
  return true;
}

/** Every callout in `x`'s read-back blocks matching the tone and title of `b`. */
const readsBackAs = (readBack, b) =>
  calloutsIn(readBack).some(([, c]) => calloutTone(c) === calloutTone(b) && wordsIn(nonblank(c.title)).join(' ') === wordsIn(nonblank(b.title)).join(' '));

/**
 * What a writer did not show of callout `b` in `blocks`, written at `place`: 'tone' (or 'alias'),
 * 'order' (its title's words before its content, its body after), 'role'; or 'lost' when the
 * writer lists it as not written.
 */
function missing(writer, blocks, b, place) {
  const form = FORMS[writer.name];
  const { output, lost = [], readBack } = writer.write(blocks);
  const want = owed(b);
  const out = new Set();
  if (form.readBack) {
    if (lost.length) return new Set(['lost']);
    if (!readsBackAs(readBack, b)) out.add(calloutsIn(readBack).some(([, c]) => calloutTone(c) === want.tone) ? 'order' : want.alias ? 'alias' : 'tone');
    return out;
  }
  const words = wordsIn(writer.writes === 'html' || writer.writes === 'xml' ? tagText(output) : output);
  const plain = (form.plainIn ?? []).includes(place);
  const marked = !plain && form.mark ? form.mark(want.tone).exec(output) : null;
  const toneShown = plain ? inOrder(words, want.labelled) : (form.mark === null || marked !== null) && (!form.labels || inOrder(words, want.labelled));
  if (!toneShown) out.add(want.alias ? 'alias' : 'tone');
  if (!inOrder(words, want.ordered)) out.add('order');
  if (form.role && marked && !/\srole="[^"]+"/.test(marked[0])) out.add('role');
  return out;
}

const t = (value) => [{ type: 'text', value }];
const p = (value) => ({ type: 'paragraph', content: t(value) });
const list = (...items) => ({ type: 'list', items: items.map(t) });

// The callout the task names: a warning titled "Back up first" with a list in its body.
const BACK_UP = { type: 'callout', tone: 'warning', title: 'Back up first', content: t('Your files are replaced.'), slots: { body: [list('Copy the folder', 'Check the copy')] } };

/** This test's own callouts: each tone and alias with a title and a body, without a title, and collapsible. */
function ownCallouts() {
  const out = { 'a warning titled Back up first with a list in its body': BACK_UP };
  for (const tone of [...Object.keys(CALLOUT_TONES), ...Object.keys(TONE_ALIASES)]) {
    out[`a ${tone} callout with a title and a body`] = { type: 'callout', tone, title: `Mind the ${tone} first`, content: t(`Content about ${tone}.`), slots: { body: [p(`Body about ${tone}.`), list('One step', 'Two steps')] } };
    out[`a ${tone} callout with no title`] = { type: 'callout', tone, content: t(`Untitled ${tone} words.`) };
    out[`a folded ${tone} callout with a title`] = { type: 'callout', tone, title: `Folded ${tone} title`, collapsible: true, collapsed: true, content: t(`Hidden ${tone} words.`), slots: { body: [p(`Hidden ${tone} body.`)] } };
    out[`an open collapsible ${tone} callout with no title`] = { type: 'callout', tone, collapsible: true, content: t(`Open ${tone} words.`) };
  }
  out['a callout with no tone and a title'] = { type: 'callout', title: 'Plain title', content: t('Plain content.') };
  out['a callout whose title is its label'] = { type: 'callout', tone: 'danger', title: 'Danger', content: t('Stand back.') };
  return out;
}

/** Each place a callout is written: alone, in a list item, in a tab, in another callout. */
const PLACES = {
  'at the top': (c) => [c],
  'in a list item': (c) => [{ type: 'list', items: [{ content: t('Item words'), children: [c] }] }],
  [IN_A_TAB]: (c) => [{ type: 'tabs', tabs: [{ label: 'First tab', blocks: [c] }] }],
  'in another callout': (c) => [{ type: 'callout', tone: 'neutral', title: 'Outer box', content: t('Outer words.'), slots: { body: [c] } }],
};

/** Every callout of every shared case and golden that validates, alone, each once, as { where, callout }. */
async function sharedCallouts() {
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
    // A doc past KEEP_BYTES is the generated depth and size cases: its callouts are the same few, very deep.
    if (big(blocks)) continue;
    for (const [path, callout] of calloutsIn(blocks)) {
      const key = JSON.stringify(callout);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${path} of ${doc}`, callout });
    }
  }
  return out;
}

test('every writer shows each callout\'s tone and its title before its content, from one tone table, or a listed row excuses it', async () => {
  const shared = await sharedCallouts();
  assert.ok(shared.length >= 5, `${shared.length} shared callouts`);
  const writers = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...MORE];
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  assert.deepEqual(writers.filter((w) => !FORMS[w.name]).map((w) => w.name), [], 'a writer with no form here: say how it shows a tone, or name it in UNREAD with why');
  const jobs = [
    ...shared.map(({ where, callout }) => ({ where, place: 'at the top', blocks: [callout], callout })),
    ...Object.entries(ownCallouts()).flatMap(([name, callout]) =>
      Object.entries(PLACES).map(([place, put]) => ({ where: `this test: ${name}, ${place}`, place, blocks: put(callout), callout })),
    ),
  ];
  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of writers) {
    let n = 0;
    for (const { where, place, blocks, callout } of jobs) {
      const skip = EXCUSED.find(([w, what]) => w === writer.name && what === place);
      if (skip) {
        used.add(skip);
        continue;
      }
      const gone = missing(writer, blocks, callout, place);
      if (gone.has('lost')) continue;
      for (const what of gone) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} does not keep the ${what} of the callout at ${where}`);
      }
      n++;
    }
    read.set(writer.name, n);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} callouts lose their tone, title or order`);
  // No skip-pass (Z8): each writer read most callouts.
  assert.deepEqual([...read].filter(([, n]) => n < jobs.length / 2).map(([w]) => w), [], 'a writer read too few callouts');
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no callout needs: take them out');
});

test('a warning titled "Back up first" with a list in its body reads as a warning, then that title, then its content', () => {
  const by = (name) => [...WRITERS, ...MORE].find((w) => w.name === name).write([BACK_UP]).output;
  const order = (name, out, marks) => {
    const at = marks.map((m) => out.indexOf(m));
    assert.ok(at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1])), `${name}: ${marks.join(' < ')} in\n${out}`);
  };
  order('readable Markdown', by('readable Markdown'), ['> **Warning — Back up first:** Your files', '> - Copy the folder']);
  order('plain text', by('plain text'), ['Warning — Back up first: Your files', '- Copy the folder']);
  order('LaTeX', by('LaTeX'), ['\\textbf{Warning --- Back up first:} Your files', '\\item Copy the folder']);
  order('email', by('email'), ['Warning &#8212; Back up first', 'Your files', 'Copy the folder']);
  order('Slack', by('Slack'), ['*Warning — Back up first*', 'Your files', 'Copy the folder']);
  order('GitHub alerts', by('GitHub alerts'), ['[!WARNING]', '**Back up first**', 'Your files', 'Copy the folder']);
  order('man page', by('man page'), ['\\f[B]Warning: Back up first\\f[R]', 'Your files', 'Copy the folder']);
  order('Confluence', by('Confluence'), ['ac:name="note"', 'Back up first', 'Your files', 'Copy the folder']);
  for (const name of HTML) order(name, by(name), ['bp-callout--warning', '<strong>Back up first</strong>', 'Your files', 'Copy the folder']);
});

test('the tone table is the one source: every text writer reads callout-tone.js and names no tone of its own', () => {
  const WRITER_FILES = ['blocks-prose.js', 'callout-flavors.js', 'latex.js', 'confluence.js', 'man.js', 'email-html.js', 'chat.js'];
  const OWN_TABLE = /'(?:Info|Success|Warning|Danger|Neutral|Loss|Peace|Note|NOTE|TIP|WARNING|CAUTION|tip|caution|note)'|capitalize\(tone/;
  for (const file of WRITER_FILES) {
    const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(source.includes("from './callout-tone.js'"), `${file} does not read callout-tone.js`);
    assert.equal(OWN_TABLE.exec(source)?.[0], undefined, `${file} names a tone's label, alert or type of its own`);
  }
  // Success is Success in every label, TIP as an alert and tip as an admonition; an alias reads as its tone.
  assert.deepEqual(calloutHead({ tone: 'success', title: 'Fast' }), ['Success', 'Fast']);
  assert.deepEqual(calloutHead({ tone: 'tip' }), ['Success']);
  assert.deepEqual(calloutHead({ tone: 'warning', title: ' warning ' }), ['warning']);
  assert.deepEqual(calloutHead({ tone: 'made-up' }), ['Info']);
  assert.deepEqual(Object.keys(CALLOUT_TONES), ['info', 'success', 'warning', 'danger', 'neutral', 'loss', 'peace']);
  assert.deepEqual(Object.values(TONE_ALIASES).filter((tone) => !Object.hasOwn(CALLOUT_TONES, tone)), []);
});
