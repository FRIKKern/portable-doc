// Every writer says what kind of callout it is and keeps its title: each callout in the shared
// cases (fixtures/), in the goldens and in this test's own (each tone and alias, with and without a
// title, collapsible, in a list item, in a tab, in another callout) is written alone by every
// writer in the registry (scripts/lib/writers.mjs), Slack's and Discord's chat messages too, and the email writer.
// Each output shows the tone in its format's way (the label from callout-tone.js where the format
// writes words, Confluence's macro, rst's directive, Org's, AsciiDoc's and DocBook's admonition, DITA's note type, Jira's panel, HTML's tone
// class and role), then the title's words, then the content, then the body, in that order. The
// word test (writers-keep-words.test.mjs) excuses a tone as a setting; this one checks it is shown.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, rtfText } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { TONE_ALIASES, TONE_LABELS, calloutTone } from './callout-tone.js';
import { toEmailHtml } from './index.js';
import { asList, isMap, nonblank, str } from './util.js';

// The writer of callouts that is no registry writer: the email body.
const EXTRA = [{ name: 'email', writes: 'html', write: (blocks) => ({ output: toEmailHtml(blocks) }) }];
const ALL = [...WRITERS, ...EXTRA];

// Writers this test does not read, each with why. This list only shrinks.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callout label is pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callout is pinned there first",
  'search chunks': "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, and an h2's line repeats its h3's blocks, so its callouts are read where plain text's are; scripts/callout-rule.test.mjs counts its words",
  OPML: "an outline has no callout form: a callout is an outline of its plain text, written by toPlainText as the plain text row is, so its tone is read where plain text's is; scripts/callout-rule.test.mjs counts its words",
};

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
// What a writer gets wrong of a callout, each with why: [writer, 'tone' | 'alias' | 'role' |
// 'title' | 'order', why]. This list only shrinks: each row must excuse a callout in this run.
const EXCUSED = [
  ...HTML.map((w) => [w, 'alias', "React's callout knows only the seven tones and writes an alias (warn, tip, caution, error) as info; Barkpark's walk.ex is its source (Z9), so the alias is read there first"]),
  ...HTML.map((w) => [w, 'role', "React's callout root has no role (note or alert), so a screen reader is not told it is a callout; Barkpark's walk.ex is its source (Z9), so the role comes there first"]),
];

/* ── how each format shows the tone ── */

// The label from callout-tone.js, as words, before the title.
const LABEL = 'label';
// The callout's own blocks read back: its tone and title.
const READ_BACK = 'read back';
const ADMONITIONS = { info: ['NOTE', 'IMPORTANT'], success: ['TIP'], warning: ['WARNING'], danger: ['CAUTION'], neutral: ['NOTE'], loss: ['CAUTION'], peace: ['NOTE'] };
const rootTag = (html) => /<[^>]*\bclass="bp-callout bp-callout--[\w-]+"[^>]*>/.exec(html)?.[0] ?? '';
const HTML_CLASS = {
  read: (html) => /\bclass="bp-callout bp-callout--([\w-]+)"/.exec(html)?.[1],
  kinds: Object.fromEntries(Object.keys(TONE_LABELS).map((tone) => [tone, [tone]])),
  role: (html) => /\srole="[a-z]+"/.test(rootTag(html)),
};
/** Each writer's way: LABEL, READ_BACK, or { read(output) → the kind it wrote, kinds: tone → the kinds that say it, role? }. */
const SHOWS = {
  'readable Markdown': LABEL,
  'plain text': LABEL,
  LaTeX: LABEL,
  'man page': LABEL,
  wikitext: LABEL,
  // A stroked #block: the tone's label in bold, then the title.
  Typst: LABEL,
  email: LABEL,
  'Slack messages': LABEL,
  'Discord messages': LABEL,
  // Textile has no callout: its label in bold, as plain text's.
  Textile: LABEL,
  // BBCode has no callout: a [quote] led by its label in [b].
  BBCode: LABEL,
  // RTF: a bordered paragraph led by its label in bold.
  RTF: LABEL,
  // SSML: its label as the first sentence, as plain text's.
  SSML: LABEL,
  // MJML: an <mj-text> with a left border in the tone's colour, led by its label in <strong>.
  MJML: LABEL,
  // reveal.js: the MJML writer's box, led by its label in <strong>; one titled Notes is the speaker notes.
  'reveal.js': LABEL,
  Confluence: {
    read: (xml) => /<ac:structured-macro ac:name="([\w-]+)"/.exec(xml)?.[1],
    kinds: { info: ['info'], neutral: ['info'], peace: ['info'], success: ['tip'], warning: ['note'], danger: ['warning'], loss: ['warning'] },
  },
  reStructuredText: {
    read: (rst) => /^\.\. ([\w-]+)::/m.exec(rst)?.[1],
    kinds: { info: ['note', 'important', 'hint', 'attention'], neutral: ['note'], peace: ['note'], success: ['tip'], warning: ['warning'], danger: ['danger', 'caution', 'error'], loss: ['danger'] },
  },
  Org: { read: (org) => /^#\+BEGIN_(\w+)/m.exec(org)?.[1], kinds: ADMONITIONS },
  AsciiDoc: {
    read: (adoc) => {
      const m = /^\[(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$|^(NOTE|TIP|IMPORTANT|WARNING|CAUTION): /m.exec(adoc);
      return m ? m[1] ?? m[2] : undefined;
    },
    kinds: ADMONITIONS,
  },
  DocBook: {
    read: (xml) => /<(note|tip|important|warning|caution)>/.exec(xml)?.[1].toUpperCase(),
    kinds: ADMONITIONS,
  },
  // Jira's panels, as Confluence's macros: {note} is its yellow caution, {warning} the red one.
  Jira: {
    read: (jira) => /^\{(info|tip|note|warning)[:}]/m.exec(jira)?.[1],
    kinds: { info: ['info'], neutral: ['info'], peace: ['info'], success: ['tip'], warning: ['note'], danger: ['warning'], loss: ['warning'] },
  },
  // DITA's <note type>: caution, an alias of danger, keeps its own type.
  DITA: {
    read: (xml) => /<note type="(\w+)"/.exec(xml)?.[1],
    kinds: { info: ['note', 'important'], neutral: ['note'], peace: ['note'], success: ['tip'], warning: ['warning'], danger: ['danger', 'caution'], loss: ['danger'] },
  },
  'round-trip Markdown': READ_BACK,
  HTML: HTML_CLASS,
  'HTML page': HTML_CLASS,
  'HTML with field and embed blocks': HTML_CLASS,
};

/* ── words, and where they are ── */

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const point = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
/** An HTML or XML output's text: tags as spaces, entities as their characters. */
const markupText = (s) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => point(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => point(parseInt(n, 16)))
    .replace(/&(\w+);/g, (_, e) => ENTITIES[e] ?? ' ');

/** A writer's output as words are read from it: an HTML or XML output's text, RTF's text (rtfText), any other as written. */
const textOf = (writer, output) => (writer.writes === 'rtf' ? rtfText(output) : writer.writes === 'html' || writer.writes === 'xml' || writer.writes === 'ssml' ? markupText(output) : output);

// Fields that hold no words of a callout's content or body: names, addresses, settings.
const NOT_WORDS = new Set(['type', '_type', 'id', 'tone', 'href', 'src', 'url', 'lang', 'marks', 'attrs', 'align', 'role', 'style', 'mode', 'kind']);
/** Every string of `x` but its settings, in order. */
function stringsOf(x, out = []) {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) stringsOf(y, out);
  else if (isMap(x)) for (const [k, v] of Object.entries(x)) if (!NOT_WORDS.has(k)) stringsOf(v, out);
  return out;
}
const titleOf = (b) => nonblank(b.title).replace(/\s+/g, ' ');

/** Where `seq` stops following in `words`, in order: the index of the first of it not found after the one before, else -1. */
function follows(words, seq) {
  let at = 0;
  for (let i = 0; i < seq.length; i++) {
    while (at < words.length && words[at] !== seq[i]) at++;
    if (at === words.length) return i;
    at++;
  }
  return -1;
}

/** Every callout in `x`, as [path, callout], a callout before those in it. */
function calloutsIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => calloutsIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (x.type === 'callout') out.push([path, x]);
    for (const [key, value] of Object.entries(x)) calloutsIn(value, `${path}/${key}`, out);
  }
  return out;
}

// The words a writer writes of a callout with no title, content or body: its own markup and label,
// which no content or body word is looked for as.
const bare = new Map();
function markupWords(writer, b) {
  const key = `${writer.name}\u0000${str(b.tone)}\u0000${b.collapsible === true}`;
  if (!bare.has(key)) {
    const empty = { type: 'callout', ...(b.tone !== undefined && { tone: b.tone }), ...(b.collapsible === true && { collapsible: true }) };
    const { output } = writer.write([empty]);
    bare.set(key, new Set(wordsIn(textOf(writer, output))));
  }
  return bare.get(key);
}

/** What `writer` gets wrong of callout `b`, written alone: a list of 'tone', 'alias', 'role', 'title' and 'order'; null when it says it lost the callout. */
function wrongs(writer, b) {
  const shows = SHOWS[writer.name];
  const tone = calloutTone(b.tone);
  // An alias (warn, tip, caution, error; Warning in capitals) of a tone other than info.
  const wrongTone = tone !== 'info' && str(b.tone) !== tone ? 'alias' : 'tone';
  const title = wordsIn(titleOf(b));
  const { output, lost = [], readBack } = writer.write([b]);
  const found = [];
  if (shows === READ_BACK) {
    const read = calloutsIn(readBack)[0]?.[1];
    if (!read) return lost.length ? null : [wrongTone];
    if (calloutTone(read.tone) !== tone) found.push(wrongTone);
    if (titleOf(read) !== titleOf(b)) found.push('title');
    return found;
  }
  const words = wordsIn(textOf(writer, output));
  const head = shows === LABEL ? [TONE_LABELS[tone], ...title] : title;
  if (shows !== LABEL) {
    if (!shows.kinds[tone].includes(shows.read(output))) found.push(wrongTone);
    if (shows.role && !shows.role(output)) found.push('role');
  }
  // The first word of the content and of the body that the writer wrote and is no word of what came before.
  const present = new Set(words);
  const before = new Set([...markupWords(writer, b), ...title]);
  const contentWords = wordsIn(stringsOf([b.content, b.text]).join(' '));
  const content = contentWords.find((w) => present.has(w) && !before.has(w));
  for (const w of contentWords) before.add(w);
  const body = wordsIn(stringsOf(asList(isMap(b.slots) ? b.slots.body : [])).join(' ')).find((w) => present.has(w) && !before.has(w));
  const miss = follows(words, [...head, ...(content ? [content] : []), ...(body ? [body] : [])]);
  if (miss !== -1) found.push(shows === LABEL && miss === 0 ? wrongTone : miss < head.length ? 'title' : 'order');
  return found;
}

/* ── the callouts ── */

const t = (value) => [{ type: 'text', value }];
const p = (value) => ({ type: 'paragraph', content: t(value) });
// The one the Would-test names: a warning titled Back up first, a list in its body.
const BACK_UP = { type: 'callout', tone: 'warning', title: 'Back up first', content: t('Copy the folder'), slots: { body: [{ type: 'list', items: [t('the photos'), t('the mail')] }] } };
const TONE_WORDS = [...Object.keys(TONE_LABELS), ...Object.keys(TONE_ALIASES)];
// Each tone and alias titled with a body, untitled, and collapsible.
const EACH_TONE = TONE_WORDS.flatMap((tone) => [
  { type: 'callout', tone, title: `Mind the ${tone} tide`, content: t('Check the tables'), slots: { body: [p('Then sail out')] } },
  { type: 'callout', tone, content: t(`Only ${tone} words here`) },
  { type: 'callout', tone, title: 'Folded away', collapsible: true, collapsed: true, content: t('Open to read'), slots: { body: [p('Hidden steps')] } },
]);
const IN_ITEM = { type: 'list', items: [{ content: t('Before you start'), children: [{ type: 'callout', tone: 'tip', title: 'Pack light', content: t('One bag'), slots: { body: [p('Leave the rest')] } }] }] };
const IN_TAB = { type: 'tabs', tabs: [{ label: 'macOS', blocks: [{ type: 'callout', tone: 'danger', title: 'Close the lid', content: t('It sleeps') }] }] };
const IN_CALLOUT = {
  type: 'callout',
  tone: 'info',
  title: 'Outer box',
  content: t('Read on'),
  slots: { body: [{ type: 'callout', tone: 'caution', title: 'Inner box', content: t('Mind the step'), slots: { body: [p('Hold the rail')] } }] },
};
const OWN = { 'a warning titled Back up first': [BACK_UP], 'each tone and alias': EACH_TONE, 'in a list item': [IN_ITEM], 'in a tab': [IN_TAB], 'in a callout': [IN_CALLOUT] };

/** Every callout of every shared case, golden and this test's own, as { where, callout }, each once. */
async function sharedCallouts() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their callouts only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, blocks] of Object.entries(OWN)) docs.push([`this test: ${name}`, blocks]);
  const seen = new Set();
  const out = [];
  for (const [doc, blocks] of docs) {
    // A generated case past KEEP_BYTES (the text-work ones) would write each of its callouts again whole.
    if (JSON.stringify(blocks).length > KEEP_BYTES) continue;
    for (const [path, callout] of calloutsIn(blocks)) {
      const key = JSON.stringify(callout);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${path} of ${doc}`, callout });
    }
  }
  return out;
}

test('every writer shows each callout tone in its format and its title before its content and body, or a listed row excuses it', async () => {
  const callouts = await sharedCallouts();
  assert.ok(callouts.length >= 60, `${callouts.length} callouts`);
  // The callouts hold each tone and alias, titled and not, collapsible, at the top and in a list item, a tab and a callout.
  const tones = new Set(callouts.map(({ callout }) => str(callout.tone)));
  assert.deepEqual(TONE_WORDS.filter((tone) => !tones.has(tone)), [], 'tones no callout holds');
  assert.ok(callouts.some(({ callout }) => titleOf(callout)) && callouts.some(({ callout }) => !titleOf(callout)), 'titled and untitled');
  assert.ok(callouts.some(({ callout }) => callout.collapsible === true), 'collapsible');
  for (const place of [/^\/\d+ of /, /\/items\//, /\/tabs\//, /\/slots\/body\//]) assert.ok(callouts.some(({ where }) => place.test(where)), `no callout at ${place}`);
  assert.ok(callouts.filter(({ where }) => !where.includes(' of this test: ')).length >= 20, 'the shared cases and goldens hold callouts');

  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of ALL.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    assert.ok(SHOWS[writer.name], `${writer.name}: say in SHOWS how its format shows a callout's tone, or name it in UNREAD with why`);
    let n = 0;
    for (const { where, callout } of callouts) {
      if (writer.name === 'round-trip Markdown' && JSON.stringify(callout).length > KEEP_BYTES) continue;
      const found = wrongs(writer, callout);
      if (found === null) continue;
      for (const what of found) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name}: the ${what} of the callout at ${where}`);
      }
      n++;
    }
    read.set(writer.name, n);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} callouts lose their tone, title or order`);
  // No skip-pass (Z8): each writer read most callouts.
  assert.deepEqual([...read].filter(([, n]) => n < callouts.length / 2).map(([w]) => w), [], 'a writer read too few callouts');
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no callout needs: take them out');
});

test('a warning callout titled "Back up first" with a list in its body reads as a warning, then its title, then its content, in Markdown, plain text, LaTeX, email, Slack, Discord and HTML', () => {
  const out = (name) => ALL.find((w) => w.name === name).write([BACK_UP]).output;
  const md = out('readable Markdown');
  assert.ok(md.startsWith('> **Warning — Back up first:** Copy the folder\n>\n> - the photos\n'), md);
  const text = out('plain text');
  assert.ok(text.startsWith('Warning — Back up first: Copy the folder\n\n- the photos\n'), text);
  const latex = out('LaTeX');
  assert.ok(latex.startsWith('\\begin{framed}\n\\textbf{Warning — Back up first:} Copy the folder\n'), latex);
  for (const [name, mark] of [['email', 'Warning — Back up first'], ['Slack messages', '*Warning — Back up first*'], ['Discord messages', '**Warning — Back up first**'], ['HTML', 'bp-callout--warning']]) {
    const o = out(name);
    const at = [mark, 'Back up first', 'Copy the folder', 'the photos'].map((s) => o.indexOf(s));
    assert.ok(at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1])), `${name}: ${o}`);
  }
});

test('the tone labels live in callout-tone.js alone, and an alias is written as its tone', () => {
  const dir = new URL('./', import.meta.url);
  const LABELS = new RegExp(`['"\`](?:${Object.values(TONE_LABELS).join('|')})['"\`]`);
  const own = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'callout-tone.js' && (() => {
    const s = fs.readFileSync(new URL(f, dir), 'utf8');
    return LABELS.test(s) || /capitalize\([^)]*tone/.test(s);
  })());
  assert.deepEqual(own, [], 'modules with tone labels of their own: read them from callout-tone.js');
  const plain = ALL.find((w) => w.name === 'plain text');
  for (const [alias, tone] of Object.entries(TONE_ALIASES)) {
    assert.equal(calloutTone(alias.toUpperCase()), tone);
    assert.equal(plain.write([{ type: 'callout', tone: alias, content: t('Hi') }]).output, `${TONE_LABELS[tone]}: Hi\n`, alias);
  }
});
