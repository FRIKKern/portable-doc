// Every writer says what kind of callout it is and keeps its title. For each callout, in order, a
// writer's output shows its tone in its format's way (readable Markdown's bold label, plain text's
// and a man page's label word, LaTeX's bold label, Confluence's panel, email's styled label, chat's
// bold label, HTML's tone class, a GitHub alert's [!WARNING], an admonition's type), then the
// title's words, then its content, then its body. An alias (warn, tip, caution) is shown as the tone
// it names, and every text writer takes the label from one table, callout-tone.js. Run over each
// writer in the registry (scripts/lib/writers.mjs) and toMarkdown's other callout forms, email and
// chat, for callouts of each tone and alias, with and without a title, at the top, in a list item,
// in a tab, in another callout and collapsible; and over every callout of the shared cases in
// fixtures/ and the block goldens.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { renderPortableDocument } from '@portable-doc/react';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { TONE_ALIASES, TONE_LABELS, calloutTone } from './callout-tone.js';
import { currentNames, toChatMessages, toEmailHtml, toLatex, toMarkdown, toPlainText } from './index.js';

// The writers this test runs that are no registry writers: toMarkdown's other callout forms, email and chat.
const EXTRA = [
  { name: 'GitHub Markdown', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'github' }) }) },
  { name: 'MkDocs Markdown', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'mkdocs' }) }) },
  { name: 'Docusaurus Markdown', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'docusaurus' }) }) },
  { name: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  { name: 'Slack', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'slack' }).join('\n\n') }) },
  { name: 'Discord', write: (blocks) => ({ output: toChatMessages(blocks, { flavor: 'discord' }).join('\n\n') }) },
];

// Registry writers this test does not read, each with why. This list only shrinks.
const SYNCED = "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it";
const UNREAD = {
  'round-trip Markdown': 'it keeps a callout as data import reads back (> [!warn] as written, or a portabledoc fence); round-trip-nesting.test.mjs holds its tone and title',
  'editor export': SYNCED,
  'editor source': SYNCED,
};

// Checks a writer fails today, keyed `<writer>: <check>`, each with why. This list only shrinks:
// an excuse whose check passes fails the test.
const REACT = "React's callout markup mirrors Barkpark's walk.ex (core.ts), so it changes there first (Z9)";
const ALIAS = `an alias tone (warn, tip, caution, error) is drawn as info: ${REACT}`;
const ROLE = `a callout is a <div> or <details> with no role="note": ${REACT}`;
const TAB = 'it writes a tabs block as its text alone, so no block in a tab, a callout neither, is written';
const EXCUSED = {
  'HTML: an alias tone': ALIAS,
  'HTML page: an alias tone': ALIAS,
  'HTML with field and embed blocks: an alias tone': ALIAS,
  'HTML: role': ROLE,
  'HTML page: role': ROLE,
  'HTML with field and embed blocks: role': ROLE,
  'email: a callout in a tab': TAB,
  'Slack: a callout in a tab': TAB,
  'Discord: a callout in a tab': TAB,
};

/* ── where each format shows a callout's tone: a pattern, from its tone and the table's label ── */

const ALERT = { info: 'NOTE', success: 'TIP', warning: 'WARNING', danger: 'CAUTION', neutral: 'NOTE', loss: 'CAUTION', peace: 'NOTE' };
const ADMONITION = { info: 'note', success: 'tip', warning: 'warning', danger: 'danger', neutral: 'note', loss: 'danger', peace: 'note' };
// Confluence's panels: its note is the yellow caution, its warning the red one. A callout in a block
// Confluence writes as its plain text (a tab) shows the label word instead.
const PANEL = { info: 'info', success: 'tip', warning: 'note', danger: 'warning', neutral: 'info', loss: 'warning', peace: 'info' };
const html = (tone) => `class="bp-callout bp-callout--${tone}"`;
const MARK = {
  'readable Markdown': (tone, label) => `\\*\\*${label}\\b`,
  'plain text': (tone, label) => `\\b${label}\\b`,
  LaTeX: (tone, label) => `\\\\textbf\\{${label}\\b`,
  Confluence: (tone, label) => `ac:name="${PANEL[tone]}"|\\b${label}\\b`,
  'man page': (tone, label) => `\\b${label}\\b`,
  HTML: html,
  'HTML page': html,
  'HTML with field and embed blocks': html,
  'GitHub Markdown': (tone) => `\\[!${ALERT[tone]}\\]`,
  'MkDocs Markdown': (tone) => `(?:!!!|\\?\\?\\?\\+?) ${ADMONITION[tone]}\\b`,
  'Docusaurus Markdown': (tone) => `:{3,}${ADMONITION[tone]}\\b`,
  email: (tone, label) => `&nbsp; ${label}\\b`,
  Slack: (tone, label) => `\\*${label}\\b`,
  Discord: (tone, label) => `\\*\\*${label}\\b`,
};
// The writers whose callout element should carry role="note".
const ROLE_NOTE = ['HTML', 'HTML page', 'HTML with field and embed blocks'];

/* ── what each callout must show ── */

// Words of plain ASCII letters and digits: each is written as is by every format, so it is found as is.
const ASCII = /^[A-Za-z][A-Za-z0-9]*$/;
const wordsOf = (s) => (typeof s === 'string' ? (s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? []).filter((w) => ASCII.test(w)) : []);

/** The first word of the first text node in `x` that has one, else null. */
function firstWord(x) {
  if (Array.isArray(x)) {
    for (const y of x) {
      const w = firstWord(y);
      if (w) return w;
    }
    return null;
  }
  if (!x || typeof x !== 'object') return null;
  if (x.type === 'text') return wordsOf(x.value)[0] ?? null;
  for (const [k, v] of Object.entries(x)) {
    if (k === 'type') continue;
    const w = firstWord(v);
    if (w) return w;
  }
  return null;
}

/** Every callout in `x`, in the order a writer writes them: each before the callouts of its body. */
function calloutsIn(x, out = []) {
  if (Array.isArray(x)) for (const y of x) calloutsIn(y, out);
  else if (x && typeof x === 'object') {
    if (x.type === 'callout') {
      out.push(x);
      if (x.slots && typeof x.slots === 'object') calloutsIn(x.slots.body, out);
    } else for (const v of Object.values(x)) calloutsIn(v, out);
  }
  return out;
}

/** What a callout must show: its tone and label, whether its tone is an alias, its title's words and its content's and body's first words. */
function owed(b) {
  const tone = calloutTone(b.tone);
  const raw = typeof b.tone === 'string' ? b.tone.trim() : '';
  const body = b.slots && typeof b.slots === 'object' ? b.slots.body : undefined;
  return { tone, label: TONE_LABELS[tone], alias: Object.hasOwn(TONE_ALIASES, raw), title: wordsOf(b.title), content: firstWord(b.content), body: firstWord(body) };
}

/* ── reading an output ── */

/** Where `word` stands in `out` at or after `from`, any case, not inside a longer word; -1 when it does not. */
function find(out, word, from) {
  const r = new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, 'giu');
  r.lastIndex = from;
  const m = r.exec(out);
  return m ? m.index : -1;
}

/** Past the last of `words` found in order from `from`, or -1 when one is missing. */
function past(out, words, from) {
  let at = from;
  for (const w of words) {
    const i = find(out, w, at);
    if (i === -1) return -1;
    at = i + w.length;
  }
  return at;
}

/**
 * What `writer` gets wrong for the callouts of `blocks`, as [check, why]. Each callout is looked for
 * after the one before it: its tone's mark, then its title's words, its content's first word and its
 * body's first word, each after the last.
 */
function wrongs(writer, blocks) {
  const { output } = writer.write(blocks);
  const out = typeof output === 'string' ? output : '';
  const found = [];
  let cursor = 0;
  for (const [i, b] of calloutsIn(currentNames(blocks)).entries()) {
    const want = owed(b);
    const at = `callout ${i + 1} (${want.tone})`;
    const mark = new RegExp(MARK[writer.name](want.tone, want.label), 'g');
    mark.lastIndex = cursor;
    const m = mark.exec(out);
    if (!m) {
      found.push([want.alias ? 'an alias tone' : 'tone', `${at}: its tone is not shown as /${mark.source}/`]);
      continue;
    }
    cursor = m.index + m[0].length;
    if (ROLE_NOTE.includes(writer.name)) {
      const tag = out.slice(out.lastIndexOf('<', m.index), out.indexOf('>', m.index) + 1);
      if (!/\srole="note"/.test(tag)) found.push(['role', `${at}: ${tag} has no role="note"`]);
    }
    const title = past(out, want.title, m.index);
    if (title === -1) {
      found.push(['title', `${at}: its title "${want.title.join(' ')}" is not shown after its tone`]);
      continue;
    }
    const content = want.content ? find(out, want.content, title) : title;
    if (content === -1) {
      found.push(['content', `${at}: its content's "${want.content}" is not after its title`]);
      continue;
    }
    if (want.body && find(out, want.body, content + (want.content?.length ?? 0)) === -1) found.push(['body', `${at}: its body's "${want.body}" is not after its content`]);
  }
  return found;
}

/* ── the callouts ── */

const t = (value) => [{ type: 'text', value }];
const TITLE = 'Back up first';
const callout = (tone, extra = {}) => ({
  type: 'callout',
  tone,
  ...extra,
  content: t('Keep a copy'),
  slots: { body: [{ type: 'list', ordered: false, items: [t('Folders'), t('Settings')] }] },
});
const PLACES = {
  'at the top': (b) => [b],
  'in a list item': (b) => [{ type: 'list', ordered: false, items: [{ content: t('Item'), children: [b] }] }],
  'in a tab': (b) => [{ type: 'tabs', tabs: [{ label: 'Linux', blocks: [b] }] }],
  'in another callout': (b) => [{ type: 'callout', tone: 'neutral', content: t('Around it'), slots: { body: [b] } }],
  collapsible: (b) => [{ ...b, collapsible: true }],
};
const TONES = [...Object.keys(TONE_LABELS), ...Object.keys(TONE_ALIASES)];
/** Every made callout doc as [name, blocks]: each tone and alias, titled and not, in each place. */
const MADE = Object.entries(PLACES).flatMap(([where, place]) =>
  TONES.flatMap((tone) => [
    [`${where}, ${tone}`, where, place(callout(tone))],
    [`${where}, ${tone}, titled`, where, place(callout(tone, { title: TITLE }))],
  ]),
);

const big = (blocks) => JSON.stringify(blocks).length > KEEP_BYTES;
/** Every shared case and block golden that holds a callout, as [name, blocks]. The few over KEEP_BYTES (callouts 1000 deep) are left out: the 100-deep nesting case holds that shape. */
async function shared() {
  const goldens = new URL('../../goldens/blocks/', import.meta.url);
  const golden = fs
    .readdirSync(goldens)
    .filter((f) => f.endsWith('.golden.json'))
    .sort()
    .map((f) => [`goldens/blocks/${f}`, [JSON.parse(fs.readFileSync(new URL(f, goldens), 'utf8')).input]]);
  const cases = (await fixtureCases()).map(({ name, blocks, input }) => [name, input ?? blocks]);
  return [...cases, ...golden].filter(([, blocks]) => !big(blocks) && calloutsIn(blocks).length > 0);
}

test('every writer shows each callout tone and title before its content, and its body after, with only the listed excuses', async () => {
  const read = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];
  const names = new Set([...WRITERS, ...EXTRA].map((w) => w.name));
  assert.deepEqual(Object.keys(UNREAD).filter((n) => !names.has(n)), [], 'UNREAD names a writer there is none of');
  assert.deepEqual(Object.keys(EXCUSED).filter((k) => !read.some((w) => k.startsWith(`${w.name}: `))), [], 'EXCUSED names a writer this test does not read');
  const cases = await shared();
  assert.ok(cases.length >= 20, `${cases.length} shared cases hold a callout`);
  const bad = [];
  const used = new Set();
  let checked = 0;
  for (const writer of read) {
    assert.ok(MARK[writer.name], `${writer.name}: say in MARK how its format shows a callout's tone, or name it in UNREAD with why`);
    // The shared cases run through the registry's writers; the made callouts through every one.
    const all = EXTRA.includes(writer) ? MADE : [...MADE, ...cases.map(([name, blocks]) => [name, 'shared', blocks])];
    for (const [name, where, blocks] of all) {
      checked += calloutsIn(blocks).length;
      for (const [check, why] of wrongs(writer, blocks)) {
        // A check's own excuse, else, for a callout in a tab, the writer's excuse for tabs.
        const key = [`${writer.name}: ${check}`, ...(where === 'in a tab' ? [`${writer.name}: a callout in a tab`] : [])].find((k) => Object.hasOwn(EXCUSED, k));
        if (key) used.add(key);
        else bad.push(`${writer.name}, ${name}: ${why}`);
      }
    }
  }
  bad.push(...Object.keys(EXCUSED).filter((k) => !used.has(k)).map((k) => `${k}: passes now; take its excuse out of EXCUSED`));
  assert.deepEqual(bad, []);
  // 156 made callouts through 14 writers, and the shared cases' through 8.
  assert.ok(checked > 2000, `${checked} callouts checked`);
});

test('a warning titled "Back up first" with a list in its body reads as a warning, its title before its content, in each format', () => {
  const doc = [{ type: 'callout', tone: 'warning', title: TITLE, content: t('Keep a copy.'), slots: { body: [{ type: 'list', ordered: false, items: [t('the folder'), t('the settings')] }] } }];
  assert.equal(toMarkdown(doc), '> **Warning — Back up first:** Keep a copy.\n>\n> - the folder\n> - the settings\n');
  assert.equal(toPlainText(doc), 'Warning — Back up first: Keep a copy.\n\n- the folder\n- the settings\n');
  assert.ok(toLatex(doc, { body: true }).startsWith('\\begin{framed}\n\\textbf{Warning --- Back up first:} Keep a copy.\n'), toLatex(doc, { body: true }));
  const email = toEmailHtml(doc);
  const order = (s, parts) => parts.map((p) => s.indexOf(p)).every((at, i, all) => at !== -1 && (i === 0 || at > all[i - 1]));
  assert.ok(order(email, ['<span style="color:#8a6420">&#9679;</span>&nbsp; Warning — Back up first</div>', 'Keep a copy.', 'the folder']), email);
  const slack = toChatMessages(doc, { flavor: 'slack' });
  assert.equal(slack.length, 1, slack.join('\n\n'));
  assert.ok(slack[0].startsWith('> *Warning — Back up first*\n> Keep a copy.\n') && slack[0].includes('the folder'), slack[0]);
  assert.match(renderPortableDocument(doc), /^<div class="bp-callout bp-callout--warning"><strong>Back up first<\/strong> <span>Keep a copy\.<\/span><div class="bp-callout__body"><ul><li><span>the folder<\/span>/);
});

test('an alias reads as the tone it names, and no writer keeps a label table of its own', () => {
  const said = (tone) => toPlainText([{ type: 'callout', tone, content: t('Hi') }]);
  for (const [alias, tone] of Object.entries(TONE_ALIASES)) assert.equal(said(alias), said(tone), alias);
  assert.equal(said('odd'), 'Info: Hi\n');
  // Each file that writes a callout reads its label from callout-tone.js, and none makes one of a tone's own word.
  for (const file of ['blocks-prose.js', 'latex.js', 'confluence.js', 'man.js', 'email-html.js', 'chat.js']) {
    const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source, /from '\.\/callout-tone\.js'/, file);
    assert.doesNotMatch(source, /capitalize\([^)]*tone|toUpperCase\(\)\s*\+\s*tone/, file);
  }
});
