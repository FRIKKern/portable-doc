// Every writer says what kind of callout it writes and keeps its title. Each callout of the shared
// cases (fixtures/), of the goldens and of the cases below (each tone and alias, with and without a
// title, in a list item, in a tab, in another callout, collapsible) is written in its place alone
// (the list item, tab or outer callout it sits in, and nothing else) by every writer in the
// registry (scripts/lib/writers.mjs), by the email and chat writers, by Slack Block Kit and by
// toMarkdown's callout flavours. Each output shows the tone in its format's way, then the content
// after the title's words, then the body: readable Markdown, plain text, LaTeX, the man page,
// wikitext, email and chat the tone's label from callout-tone.js; Confluence its panel macro;
// reStructuredText, Org and AsciiDoc their admonition; Slack its emoji; HTML its tone class and a
// role; GitHub [!WARNING]; MkDocs, Docusaurus and Hugo their admonition or notice. A format may
// put the title before the tone (Org's #+CAPTION, AsciiDoc's .Title). A writer whose output reads
// back as blocks keeps the tone and title as data. The word test (writers-keep-words.test.mjs)
// excuses a tone as "a setting, written as its label"; this test checks the label is there.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { LIST_TYPES, body } from './blocks-prose.js';
import { TONE_ALIASES, TONE_LABELS, calloutTone } from './callout-tone.js';
import { listChildren } from './confluence.js';
import { toChatMessages, toEmailHtml, toMarkdown, toSlackBlocks } from './index.js';
import { asList, isMap, nonblank, str } from './util.js';

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
const CHAT = ['chat Slack', 'chat Discord'];
// Checks a writer fails today, keyed `<writer>: <check>`, each with why. This list only shrinks:
// an excuse no callout needs fails the test.
const EXCUSED = {
  ...Object.fromEntries(HTML.map((w) => [`${w}: tone`, "React's callout reads only the seven tones and writes an alias (warn, tip, caution, …) as info: it mirrors Barkpark's walk.ex, the source until its flip (Z9), so aliases are read there first"])),
  ...Object.fromEntries(HTML.map((w) => [`${w}: role`, "React's callout writes no role, as Barkpark's walk.ex writes none: a role (note, or alert for a warning) comes there first (Z9)"])),
  'email HTML: tone in a tab': 'toEmailHtml writes only the block kinds a mail app shows (NOT_A_WRITER): a tabs block has no words of its own, so it and the callout in it are left out',
  ...Object.fromEntries(CHAT.map((w) => [`${w}: tone in a tab`, 'toChatMessages writes a block it has no form for as its own words: a tabs block has none, so it and the callout in it are left out'])),
};
// Registry writers this test does not read, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
};

const label = (tone) => [TONE_LABELS[tone]];
// Each tone's name in a format's own vocabulary.
const CONFLUENCE = { info: 'info', neutral: 'info', peace: 'info', success: 'tip', warning: 'note', danger: 'warning', loss: 'warning' };
// reStructuredText's, Org's and AsciiDoc's admonitions that say each tone.
const ADMONITIONS = { info: ['note', 'important'], neutral: ['note'], peace: ['note'], success: ['tip', 'hint'], warning: ['warning', 'attention'], danger: ['danger', 'caution', 'error'], loss: ['danger', 'caution', 'error'] };
const GITHUB = { info: 'NOTE', neutral: 'NOTE', peace: 'NOTE', success: 'TIP', warning: 'WARNING', danger: 'CAUTION', loss: 'CAUTION' };
const ADMONITION = { info: 'note', neutral: 'note', peace: 'note', success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };
const HUGO = { info: 'info', neutral: 'note', peace: 'note', success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };
// Slack Block Kit's emoji for each tone (slack-blocks.js).
const SLACK_EMOJI = { info: 'ℹ️', neutral: '📝', peace: '🕊️', success: '✅', warning: '⚠️', danger: '⛔', loss: '🔻' };
// A writer of a format with admonitions of its own may still write a callout it holds in a block
// with no form there (a tab) as plain text does: its label.
const own = (marks) => (tone) => [...marks(tone), TONE_LABELS[tone]];

// What shows each tone, for each writer read here: any of the strings `marks(tone)` gives.
const MARKS = {
  'readable Markdown': label,
  'plain text': label,
  LaTeX: label,
  Confluence: own((tone) => [`ac:name="${CONFLUENCE[tone]}"`]),
  'man page': label,
  wikitext: label,
  reStructuredText: own((tone) => ADMONITIONS[tone].map((k) => `.. ${k}::`)),
  Org: own((tone) => ADMONITIONS[tone].map((k) => `#+BEGIN_${k.toUpperCase()}`)),
  AsciiDoc: own((tone) => ADMONITIONS[tone].flatMap((k) => [`[${k.toUpperCase()}]`, `${k.toUpperCase()}: `])),
  ...Object.fromEntries(HTML.map((w) => [w, (tone) => [`class="bp-callout bp-callout--${tone}"`]])),
};

/** Every string a Block Kit value holds but a block's type, in order. */
const kitText = (x) =>
  typeof x === 'string' ? x : Array.isArray(x) ? x.map(kitText).join('\n') : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').map(([, v]) => kitText(v)).join('\n') : '';
const md = (options) => (blocks) => ({ output: toMarkdown(blocks, options) });
// The writers that are no registry writers, or a registry writer's other forms.
const EXTRA = [
  { name: 'Markdown callouts github', write: md({ callouts: 'github' }), marks: (tone) => [`[!${GITHUB[tone]}]`] },
  { name: 'Markdown callouts mkdocs', write: md({ callouts: 'mkdocs' }), marks: (tone) => ['!!!', '???', '???+'].map((sign) => `${sign} ${ADMONITION[tone]}`) },
  { name: 'Markdown callouts docusaurus', write: md({ callouts: 'docusaurus' }), marks: (tone) => [`:::${ADMONITION[tone]}`] },
  { name: 'Markdown flavor hugo', write: md({ flavor: 'hugo' }), marks: (tone) => [`{{< notice ${HUGO[tone]}`] },
  { name: 'email HTML', write: (blocks) => ({ output: toEmailHtml(blocks) }), marks: label },
  { name: 'chat Slack', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'slack' }).join('\n\n') }), marks: label },
  { name: 'chat Discord', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'discord' }).join('\n\n') }), marks: label },
  { name: 'Slack Block Kit', write: (blocks) => ({ output: kitText(toSlackBlocks(blocks)) }), marks: (tone) => [SLACK_EMOJI[tone], TONE_LABELS[tone]] },
];

// The cases below: each tone and alias with a title and a body, and bare; the warning the brief
// names (titled Back up first, a list in its body) at the top, in a list item, in a tab, in
// another callout and collapsible; a collapsed one with no title.
const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const TONES = [...Object.keys(TONE_LABELS), ...Object.keys(TONE_ALIASES)];
const warning = (extra) => ({
  type: 'callout',
  tone: 'warning',
  title: 'Back up first',
  content: [t('Copy the files.')],
  slots: { body: [p('Then run it.'), { type: 'list', items: [[t('Stop the server')], [t('Save a copy')]] }] },
  ...extra,
});
const OWN_CASES = [
  ...TONES.flatMap((tone) => [
    { type: 'callout', tone, title: 'Back up first', content: [t('Copy the files.')], slots: { body: [p('Then run it.')] } },
    { type: 'callout', tone, content: [t('Mind the gap.')] },
  ]),
  warning(),
  { type: 'list', items: [{ content: [t('Before you start')], children: [warning()] }] },
  { type: 'tabs', tabs: [{ label: 'Linux', blocks: [warning()] }] },
  { type: 'callout', tone: 'info', title: 'Outer', content: [t('Read on.')], slots: { body: [warning()] } },
  warning({ collapsible: true }),
  { type: 'callout', tone: 'danger', collapsible: true, collapsed: true, content: [t('Hidden away.')] },
];

// How many places deep a callout is read: past a few, a case is about depth, which the depth tests hold.
const PLACES_DEEP = 6;
/**
 * Each callout in `blocks` where a callout sits (the top, a list item's children, a tab, another
 * callout's body), as { doc, chain, inTab }: `doc` the blocks of its branch alone, `chain` the
 * callouts on the branch from the outermost to it.
 */
function calloutsIn(blocks, wrap = (b) => [b], chain = [], places = 0, inTab = false, out = []) {
  if (places > PLACES_DEEP) return out;
  for (const b of asList(blocks)) {
    if (!isMap(b)) continue;
    if (b.type === 'callout') {
      const here = [...chain, b];
      out.push({ doc: wrap(b), chain: here, inTab });
      const inner = isMap(b.slots) ? asList(b.slots.body) : [];
      calloutsIn(inner, (k) => wrap({ ...b, slots: { ...b.slots, body: [k] } }), here, places + 1, inTab, out);
    } else if (LIST_TYPES.includes(b.type)) {
      for (const item of asList(b.items)) {
        if (isMap(item)) calloutsIn(listChildren(item), (k) => wrap({ ...b, items: [{ ...item, children: [k] }] }), chain, places + 1, inTab, out);
      }
    } else if (b.type === 'tabs') {
      for (const tab of asList(b.tabs)) {
        if (isMap(tab)) calloutsIn(asList(tab.blocks), (k) => wrap({ ...b, tabs: [{ ...tab, blocks: [k] }] }), chain, places + 1, true, out);
      }
    }
  }
  return out;
}

// Words are looked for as written: plain ASCII letters, so no format's escape can part one.
const asciiWords = (s) => str(s).match(/[A-Za-z]{2,}/g) ?? [];
/** The first text a node holds, depth first. */
function firstText(x) {
  if (typeof x === 'string') return x;
  if (Array.isArray(x)) {
    for (const y of x) {
      const s = firstText(y);
      if (s !== null) return s;
    }
    return null;
  }
  if (!isMap(x)) return null;
  if (x.type === 'text' && typeof x.value === 'string') return x.value;
  return firstText(x.children ?? x.content ?? null);
}
/** The first word of a callout's content, or null. */
const contentWord = (c) => asciiWords(firstText(body(c)) ?? '')[0] ?? null;
/** The first word of a callout's body when it opens with a paragraph, or null. */
function bodyWord(c) {
  const first = isMap(c.slots) ? asList(c.slots.body)[0] : undefined;
  return isMap(first) && first.type === 'paragraph' ? (asciiWords(firstText(body(first)) ?? '')[0] ?? null) : null;
}

/**
 * Where `output` shows callout `c`, read from `from`: { misses, after }, `misses` the checks it
 * fails (its tone, any of `marks`; for HTML a role on the tag its tone class is on; its title's
 * words; its content after the tone and title; its body after the content) and `after` where its
 * content ends, from which a callout in its body is read.
 */
function shown(output, c, from, marks, html) {
  const found = marks(calloutTone(c.tone)).map((m) => output.indexOf(m, from)).filter((at) => at >= 0);
  if (!found.length) return { misses: ['tone'], after: from };
  const mark = found.reduce((a, b) => Math.min(a, b));
  const misses = [];
  if (html && !/\srole="[^"]+"/.test(output.slice(output.lastIndexOf('<', mark), output.indexOf('>', mark) + 1))) misses.push('role');
  let at = from;
  for (const w of asciiWords(nonblank(c.title))) {
    const next = output.indexOf(w, at);
    if (next < 0) return { misses: [...misses, 'title'], after: mark + 1 };
    at = next + w.length;
  }
  let after = Math.max(mark + 1, at);
  const word = contentWord(c);
  if (word !== null) {
    const next = output.indexOf(word, after);
    if (next < 0) return { misses: [...misses, 'content after the tone and title'], after };
    after = next + word.length;
  }
  const bw = bodyWord(c);
  if (bw !== null && output.indexOf(bw, after) < 0) misses.push('body after the content');
  return { misses, after };
}

/** The checks `output` fails for the last callout of `chain`, each callout before it read in turn first. */
function failures(output, chain, marks, html) {
  let from = 0;
  for (const c of chain.slice(0, -1)) {
    const outer = shown(output, c, from, marks, html);
    // An outer callout's own misses are its own case's; where it is not found, its inner one is read from here.
    if (!outer.misses.includes('tone')) from = outer.after;
  }
  return shown(output, chain.at(-1), from, marks, html).misses;
}

/** The checks a writer whose output reads back as blocks fails: the last callout's tone and title as data. */
function readBackFailures(readBack, chain) {
  const back = calloutsIn(readBack);
  if (back.length !== chain.length) return ['tone'];
  const [want, got] = [chain.at(-1), back.at(-1).chain.at(-1)];
  if (calloutTone(got.tone) !== calloutTone(want.tone)) return ['tone'];
  return nonblank(got.title) === nonblank(want.title) ? [] : ['title'];
}

const GOLDENS = new URL('../../goldens/blocks/', import.meta.url);
const goldenCases = () =>
  fs
    .readdirSync(GOLDENS)
    .filter((f) => f.endsWith('.golden.json'))
    .sort()
    .map((f) => ({ name: `goldens/blocks/${f}`, blocks: [JSON.parse(fs.readFileSync(new URL(f, GOLDENS), 'utf8')).input] }));

/** Every writer read here as { name, write, marks?, html? }; a writer with no marks is read back. */
function writersRead() {
  const registry = WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)).map((w) => ({ ...w, marks: MARKS[w.name], html: HTML.includes(w.name) }));
  return [...registry, ...EXTRA];
}

test('every writer shows each callout of every case with its tone, then its title, content and body, or the miss is listed', async () => {
  const cases = [{ name: 'the cases above', blocks: OWN_CASES }, ...goldenCases(), ...(await fixtureCases())].filter(({ blocks }) => JSON.stringify(blocks).length <= KEEP_BYTES);
  const writers = writersRead();
  const fails = new Map();
  const checked = new Map();
  let shared = 0;
  for (const { name, blocks } of cases) {
    for (const { doc, chain, inTab } of calloutsIn(blocks)) {
      if (name !== 'the cases above') shared++;
      for (const writer of writers) {
        const { output, lost = [], readBack } = writer.write(doc);
        if (!writer.marks && lost.length) continue;
        const missed = writer.marks ? failures(output, chain, writer.marks, writer.html) : readBackFailures(readBack, chain);
        checked.set(writer.name, (checked.get(writer.name) ?? 0) + 1);
        for (const check of missed) {
          const key = `${writer.name}: ${check}${check === 'tone' && inTab ? ' in a tab' : ''}`;
          if (!fails.has(key)) fails.set(key, `${name}${chain.length > 1 ? ` (${chain.length} callouts deep)` : ''}`);
        }
      }
    }
  }
  // A writer in the registry is read here, or named in UNREAD with why.
  assert.deepEqual(writers.filter((w) => !w.marks && !w.write(OWN_CASES).readBack).map((w) => w.name), [], 'a registry writer with no marks here and no read-back');
  assert.deepEqual(Object.keys(UNREAD).filter((n) => !WRITERS.some((w) => w.name === n)), [], 'UNREAD names a writer the registry does not have');
  // No skip-pass: every writer read the cases above and the shared ones.
  for (const writer of writers) assert.ok((checked.get(writer.name) ?? 0) >= TONES.length * 2 + 6, `${writer.name}: ${checked.get(writer.name) ?? 0} callouts read`);
  assert.ok(shared >= 10, `${shared} callouts in the shared cases and goldens`);
  const unexcused = [...fails].filter(([key]) => !Object.hasOwn(EXCUSED, key)).map(([key, where]) => `${key}, first in ${where}`);
  assert.deepEqual(unexcused, []);
  const stale = Object.keys(EXCUSED).filter((key) => !fails.has(key));
  assert.deepEqual(stale, [], 'excuses no callout needs: take them out');
});

test('a warning titled Back up first with a list in its body reads as a warning, its title before its content, in each text writer', () => {
  const doc = [warning()];
  const write = (name) => [...WRITERS, ...EXTRA].find((w) => w.name === name).write(doc).output;
  assert.equal(write('readable Markdown'), '> **Warning: Back up first**\n>\n> Copy the files.\n>\n> Then run it.\n>\n> - Stop the server\n> - Save a copy\n');
  assert.equal(write('plain text'), 'Warning: Back up first\n\nCopy the files.\n\nThen run it.\n\n- Stop the server\n- Save a copy\n');
  assert.match(write('LaTeX'), /^\\begin\{framed\}\n\\textbf\{Warning: Back up first\}\n\nCopy the files\.\n/);
  assert.match(write('email HTML'), /&nbsp; Warning: Back up first<\/div><p [^>]*>Copy the files\.<\/p>/);
  assert.match(write('Slack Block Kit'), /⚠️ \*Back up first\*\nCopy the files\.\n\nThen run it\./);
  assert.match(write('chat Slack'), /^> \*Warning: Back up first\*\n> Copy the files\.\n> Then run it\./);
  assert.match(write('HTML'), /^<div class="bp-callout bp-callout--warning"><strong>Back up first<\/strong> <span>Copy the files\.<\/span>/);
  assert.match(write('Markdown callouts github'), /^> \[!WARNING\]\n> \*\*Back up first\*\*\n>\n> Copy the files\./);
});

test('one table gives each tone its label, every alias its tone, and anything else info', () => {
  assert.deepEqual(TONE_LABELS, { info: 'Info', success: 'Success', warning: 'Warning', danger: 'Danger', neutral: 'Neutral', loss: 'Loss', peace: 'Peace' });
  for (const [alias, tone] of Object.entries(TONE_ALIASES)) assert.ok(Object.hasOwn(TONE_LABELS, tone), alias);
  assert.deepEqual(['warn', ' Warning ', 'tip', 'odd', undefined, 3].map(calloutTone), ['warning', 'warning', 'success', 'info', 'info', 'info']);
  // Success is Success everywhere a label is written, never Note in one writer and Tip in another.
  const success = [{ type: 'callout', tone: 'success', content: [t('Done.')] }];
  for (const name of ['readable Markdown', 'plain text', 'LaTeX', 'man page', 'wikitext', 'email HTML', 'chat Slack', 'chat Discord']) {
    const out = [...WRITERS, ...EXTRA].find((w) => w.name === name).write(success).output;
    assert.ok(out.includes('Success') && !/\b(?:Note|Tip|Info)\b/.test(out), `${name}: ${out}`);
  }
});
