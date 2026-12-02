// Every writer says what kind of callout it is and keeps its title: each callout of the goldens,
// of the shared cases (fixtures/) and of the hard cases below (each tone and alias, with and
// without a title, collapsible, in a list item, in a tab, in another callout) is written by each
// writer in the registry (scripts/lib/writers.mjs), by GitHub-flavoured Markdown and by the email
// and chat writers. Each output shows the tone in its format's way, from one table
// (callout-tones.js), then the title's words, the content, then the body, in that order.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { toneOf } from './admonition-import.js';
import { body } from './blocks-prose.js';
import { TONE_ALIASES, TONE_LABELS, calloutTone } from './callout-tones.js';
import { toChatMessages, toEmailHtml, toLatex, toMarkdown, toPlainText } from './index.js';
import { isMap, nonblank, str } from './util.js';

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
const MAIL_AND_CHAT = ['email HTML', 'slack chat', 'discord chat'];
// Formats with no form for tabs: a tabs block is its plain text (heldText in confluence.js).
const TABS_AS_TEXT = ['Confluence', 'man page', 'wikitext', 'reStructuredText', 'Org', 'AsciiDoc'];
// What a writer may lose of a callout, each with why: [writer, where ('*' anywhere), 'tone' |
// 'title' | 'content' | 'body' | 'role' | 'whole', why]. This list only shrinks: each row must
// excuse a callout in this run.
const EXCUSED = [
  ...HTML.map((w) => [w, '*', 'tone', "an alias tone (warn, tip, caution, error) is written as info: the React renderer mirrors Barkpark's walk.ex callout_tone_class/1, which knows only the seven tones; it learns the aliases there first (Z9)"]),
  ...HTML.map((w) => [w, '*', 'role', 'no role: walk.ex writes a callout as a div or a details with its tone in the class only; a role is added there first (Z9)']),
  ...MAIL_AND_CHAT.map((w) => [w, 'tab', 'whole', 'the email and chat writers have no form for tabs yet: the whole tabs block, the callout in it too, is left out']),
  ...TABS_AS_TEXT.map((w) => [w, 'tab', 'tone', "tabs have no form in this format yet: the tabs block is written as plain text, so a callout in a tab shows its tone as plain text's label, not as this format's own"]),
];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'round-trip Markdown': 'a callout is its own > [!tone] quote or its JSON in a portabledoc fence, read back as the same block or listed as lost; round-trip.test.mjs reads each back',
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
};
// Shared-case folders whose callouts this test does not read, each with why.
const FOLDERS_UNREAD = {
  aliases: 'each case holds a field under two names, a callout its words as text and content both; read-aliases.test.mjs pins the one a writer reads',
};
// The writers no registry holds: a format option, and the email and chat writers (NOT_A_WRITER).
const EXTRA = [
  { name: 'GitHub Markdown', writes: 'markdown', write: (blocks) => ({ output: toMarkdown(blocks, { callouts: 'github' }) }) },
  { name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  ...['slack', 'discord'].map((flavor) => ({ name: `${flavor} chat`, writes: 'chat', write: (blocks) => ({ output: toChatMessages(blocks, { flavor }).join('\n\n') }) })),
];
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];

/* ── how each format shows a tone ── */

// Each tone's kind, for the formats that have four: a note, a tip, a warning, a danger.
const KIND = { info: 0, neutral: 0, peace: 0, success: 1, warning: 2, danger: 3, loss: 3 };
const RST = ['note', 'tip', 'warning', 'danger'];
const UPPER = ['NOTE', 'TIP', 'WARNING', 'CAUTION'];
const PANEL = ['info', 'tip', 'note', 'warning'];
const ALERT = ['NOTE', 'TIP', 'WARNING', 'CAUTION'];
const label = (tone) => TONE_LABELS[tone];
// A format with admonitions of its own may keep the word the doc wrote (caution, important).
const kinds = (list, tone, raw) => [list[KIND[tone]], ...(/^\w+$/.test(raw) ? [list === RST ? raw : raw.toUpperCase()] : [])];
const htmlTone = (out, tone) => out.includes(`bp-callout--${tone}"`) || out.includes(`bp-callout--${tone} `);
/** Whether `out` shows the callout's tone (`tone` one of the seven, `raw` as the doc wrote it) in the writer's own way. */
const SHOWS = {
  'readable Markdown': (out, tone) => out.includes(`**${label(tone)}`),
  'plain text': (out, tone) => out.includes(label(tone)),
  LaTeX: (out, tone) => out.includes(`\\textbf{${label(tone)}`),
  Confluence: (out, tone) => out.includes(`ac:name="${PANEL[KIND[tone]]}"`),
  'man page': (out, tone) => out.includes(`\\f[B]${label(tone)}`),
  wikitext: (out, tone) => out.includes(`pd-callout-${tone}"`) && (out.includes(`'''${label(tone)}`) || out.includes(`<b>${label(tone)}`)),
  reStructuredText: (out, tone, raw) => kinds(RST, tone, raw).some((k) => out.includes(`.. ${k}::`)),
  Org: (out, tone, raw) => kinds(UPPER, tone, raw).some((k) => out.includes(`#+BEGIN_${k}`)),
  AsciiDoc: (out, tone, raw) => kinds(UPPER, tone, raw).some((k) => out.includes(`[${k}]`) || out.includes(`${k}: `)),
  ...Object.fromEntries(HTML.map((w) => [w, htmlTone])),
  'GitHub Markdown': (out, tone) => out.includes(`[!${ALERT[KIND[tone]]}]`),
  'email HTML': (out, tone) => out.includes(`&nbsp; ${label(tone)}`),
  'slack chat': (out, tone) => out.includes(`*${label(tone)}`),
  'discord chat': (out, tone) => out.includes(`**${label(tone)}`),
};
// A role on the callout's own element, which a screen reader announces.
const ROLE = /<(?:div|details)\b[^>]*\bclass="bp-callout\b[^"]*"[^>]*\brole="|<(?:div|details)\b[^>]*\brole="[^"]*"[^>]*\bclass="bp-callout\b/;

/* ── the callouts ── */

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const box = (tone, title, more = {}) => ({ type: 'callout', tone, ...(title && { title }), content: [t('Snapshots stay a week.')], slots: { body: [p('Restore from the newest one.')] }, ...more });
const WARNING = box('warning', 'Back up first', { slots: { body: [p('Then run it.'), { type: 'list', items: [{ content: [t('Stop the app')] }, { content: [t('Copy the folder')] }] }] } });
// Callouts every writer has a way to lose: each written as the block that holds it, `at` that callout.
const HARD = {
  ...Object.fromEntries(Object.keys(TONE_LABELS).flatMap((tone) => [[`a titled ${tone}`, { block: box(tone, 'Back up first') }], [`an untitled ${tone}`, { block: box(tone) }]])),
  ...Object.fromEntries(Object.keys(TONE_ALIASES).map((alias) => [`a titled ${alias}`, { block: box(alias, 'Mind the tide') }])),
  'a collapsible, open': { block: box('success', 'Release notes', { collapsible: true }) },
  'a collapsible, folded, untitled': { block: box('danger', '', { collapsible: true, collapsed: true }) },
  'a warning with a list in its body': { block: WARNING },
  'in a list item': { where: 'list item', block: { type: 'list', items: [{ content: [t('Before you start')], children: [WARNING] }] }, at: WARNING },
  'in a tab': { where: 'tab', block: { type: 'tabs', tabs: [{ label: 'Linux', blocks: [WARNING] }] }, at: WARNING },
  'in another callout': { where: 'callout', block: box('info', 'Outer words', { slots: { body: [WARNING] } }), at: WARNING },
};

const wordsOf = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
/** The first word of inline content: its first text node's, or the string's. */
function firstWord(content) {
  if (typeof content === 'string') return wordsOf(content)[0];
  for (const n of Array.isArray(content) ? content : []) if (isMap(n) && n.type === 'text' && typeof n.value === 'string' && wordsOf(n.value).length) return wordsOf(n.value)[0];
  return undefined;
}

/** A unit: `blocks` written, and the parts of the callout `c` in them that each output owes. */
function unit(where, place, blocks, c) {
  const bodyBlocks = isMap(c.slots) && Array.isArray(c.slots.body) ? c.slots.body : [];
  const para = bodyBlocks.find((k) => isMap(k) && k.type === 'paragraph' && firstWord(body(k)));
  return {
    where,
    place,
    blocks,
    raw: str(c.tone).trim().toLowerCase(),
    tone: calloutTone(c.tone),
    title: typeof c.title === 'string' ? wordsOf(nonblank(c.title)) : [],
    content: firstWord(body(c)),
    body: para && firstWord(body(para)),
    collapsible: c.collapsible === true,
  };
}

// A callout larger than this is read through its smaller ones (a generated 2 MB nest).
const MAX_CHARS = 20_000;
// At most this many callouts of a case, in the order they are found, of five times as many met: a nest of
// thousands reads as its first.
const PER_CASE = 20;

/** Every callout in `blocks`, each as a unit written alone, up to PER_CASE. */
function calloutsIn(blocks, where, out) {
  let found = 0;
  let met = 0;
  const stack = [blocks];
  while (stack.length && found < PER_CASE && met < PER_CASE * 5) {
    const x = stack.pop();
    if (Array.isArray(x)) for (let i = x.length - 1; i >= 0; i--) stack.push(x[i]);
    else if (isMap(x)) {
      if (x.type === 'callout') met++;
      if (x.type === 'callout' && JSON.stringify(x).length <= MAX_CHARS && validate({ blocks: [x] }).ok) {
        out.push(unit(where, 'alone', [x], x));
        found++;
      }
      for (const v of Object.values(x).reverse()) if (v && typeof v === 'object') stack.push(v);
    }
  }
}

/** Every unit of the goldens, the shared cases and the hard cases, each once. */
async function allUnits() {
  const out = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) calloutsIn([input], `goldens/${dir}/${file}`, out);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) if (!Object.hasOwn(FOLDERS_UNREAD, folder)) calloutsIn(blocks, `${folder} ${name}`, out);
  for (const [name, { where = 'alone', block, at = block }] of Object.entries(HARD)) {
    assert.ok(validate({ blocks: [block] }).ok, name);
    out.push(unit(`this test: ${name}`, where, [block], at));
  }
  const seen = new Set();
  return out.filter((u) => {
    const key = `${u.place} ${JSON.stringify(u.blocks)}`;
    return !seen.has(key) && seen.add(key);
  });
}

/** Where in `out`, from `from`, the words end when found in order; -1 when one is not. */
function endOf(out, words, from) {
  let at = from;
  for (const w of words) {
    const i = out.indexOf(w, at);
    if (i < 0) return -1;
    at = i + w.length;
  }
  return at;
}

/** What `writer` loses of the unit's callout: its tone, its title, its content or body (each after the one before), its role, or the whole of it. */
function losses(writer, u) {
  const out = writer.write(u.blocks).output;
  const lost = [];
  if (!SHOWS[writer.name](out, u.tone, u.raw)) lost.push('tone');
  let at = 0;
  for (const part of ['title', 'content', 'body']) {
    const words = part === 'title' ? u.title : u[part] ? [u[part]] : [];
    if (!words.length) continue;
    const end = endOf(out, words, at);
    if (end < 0) lost.push(part);
    else at = end;
  }
  const owed = ['tone', ...['title', 'content', 'body'].filter((part) => (part === 'title' ? u.title.length : u[part]))];
  if (owed.every((part) => lost.includes(part))) lost.splice(0, lost.length, 'whole');
  if (HTML.includes(writer.name) && !ROLE.test(out)) lost.push('role');
  return lost;
}

test("every writer shows each callout's tone in its format's way, then its title, content and body in order, or a listed row excuses it", async () => {
  const units = await allUnits();
  // No skip-pass (Z8): the goldens' callout, the shared cases' and every hard case.
  assert.ok(units.length >= Object.keys(HARD).length + 10, `${units.length} callouts`);
  for (const tone of [...Object.keys(TONE_LABELS), ...Object.keys(TONE_ALIASES)]) assert.ok(units.some((u) => u.raw === tone && u.title.length), `no titled ${tone} callout to write`);
  for (const place of ['alone', 'list item', 'tab', 'callout']) assert.ok(units.some((u) => u.place === place && u.title.length && u.content && u.body), `no callout ${place} with a title, content and body`);
  assert.ok(units.some((u) => u.collapsible && u.title.length) && units.some((u) => u.collapsible && !u.title.length), 'no collapsible callout with and without a title');
  assert.ok(units.some((u) => !u.where.startsWith('this test:')), 'no callout of a golden or a shared case');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  assert.deepEqual(ALL.filter((w) => !Object.hasOwn(SHOWS, w.name)).map((w) => w.name), [], 'a writer with no way to show a tone here: give it one in SHOWS');
  const used = new Set();
  const wrong = [];
  for (const writer of ALL) {
    for (const u of units) {
      for (const what of losses(writer, u)) {
        const row = EXCUSED.find(([w, place, a]) => w === writer.name && (place === '*' || place === u.place) && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses the ${what} of the ${u.tone} callout (${u.place}) at ${u.where}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} callouts lose a part`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, place, a]) => `${w} ${place} ${a}`), [], 'excused rows no callout needs: take them out');
});

/** Each of `parts` in `out`, each after the one before. */
function inOrder(out, parts) {
  let at = 0;
  for (const part of parts) {
    const i = out.indexOf(part, at);
    assert.ok(i >= 0, `${JSON.stringify(part)} after ${at} in:\n${out}`);
    at = i + part.length;
  }
}

test('a warning titled "Back up first" with a list in its body reads as a warning, its title before its content, in Markdown, text, LaTeX, email, Slack and HTML', () => {
  const doc = [WARNING];
  inOrder(toMarkdown(doc), ['> **Warning — Back up first:** Snapshots stay a week.', '> Then run it.', '> - Stop the app', '> - Copy the folder']);
  inOrder(toMarkdown(doc, { callouts: 'github' }), ['> [!WARNING]', '> **Back up first**', '> Snapshots stay a week.', '> - Stop the app']);
  inOrder(toPlainText(doc), ['Warning — Back up first: Snapshots stay a week.', 'Then run it.', '- Stop the app']);
  inOrder(toLatex(doc, { body: true }), ['\\begin{framed}', '\\textbf{Warning --- Back up first:} Snapshots stay a week.', 'Then run it.', '\\item Stop the app', '\\end{framed}']);
  inOrder(toEmailHtml(doc), ['&#9679;</span>&nbsp; Warning — Back up first</div>', 'Snapshots stay a week.', 'Then run it.', 'Stop the app']);
  inOrder(toChatMessages(doc, { flavor: 'slack' }).join('\n\n'), ['> *Warning — Back up first*', '> Snapshots stay a week.', '> Then run it.', 'Stop the app']);
  const html = WRITERS.find((w) => w.name === 'HTML').write(doc).output;
  inOrder(html, ['class="bp-callout bp-callout--warning"', '<strong>Back up first</strong>', 'Snapshots stay a week.', 'Then run it.', 'Stop the app']);
});

test('the tone table is the one source: each text writer reads callout-tones.js, import reads its aliases, and a tone has one label everywhere', () => {
  for (const file of ['blocks-prose.js', 'latex.js', 'email-html.js', 'chat.js', 'man.js', 'wikitext.js', 'confluence.js', 'admonition-import.js']) {
    const src = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(src, /from '\.\/callout-tones\.js'/, `${file} does not read callout-tones.js`);
    assert.doesNotMatch(src, /capitalize\([^)]*tone|tone\[0\]\.toUpperCase\(\)|CALLOUT_TONES/, `${file} makes a tone's label of its own`);
  }
  for (const [alias, tone] of Object.entries(TONE_ALIASES)) assert.equal(toneOf(alias), tone, `import reads ${alias} as ${toneOf(alias)}, the writers as ${tone}`);
  const labels = Object.values(TONE_LABELS);
  for (const [tone, word] of Object.entries(TONE_LABELS)) {
    const doc = [{ type: 'callout', tone, content: [t('Go.')] }];
    const outs = {
      'readable Markdown': toMarkdown(doc),
      'plain text': toPlainText(doc),
      LaTeX: toLatex(doc, { body: true }),
      'man page': WRITERS.find((w) => w.name === 'man page').write(doc).output,
      wikitext: WRITERS.find((w) => w.name === 'wikitext').write(doc).output,
      'email HTML': toEmailHtml(doc),
      'slack chat': toChatMessages(doc, { flavor: 'slack' }).join('\n\n'),
    };
    for (const [name, out] of Object.entries(outs)) {
      assert.ok(out.includes(word), `${name} does not write ${tone} as ${word}:\n${out}`);
      assert.deepEqual(labels.filter((l) => l !== word && out.includes(l)), [], `${name} writes ${tone} with another tone's label:\n${out}`);
    }
  }
});
