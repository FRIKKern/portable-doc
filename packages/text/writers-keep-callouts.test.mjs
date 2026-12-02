// Every writer keeps what makes a callout a callout: its tone, shown as its format shows one
// (readable Markdown's bold label or the chosen callouts flavour's marker, plain text's label word,
// LaTeX's bold label, a man page's bold label, Confluence's panel macro, email's styled label,
// chat's bold label, HTML's tone class and role), then its title's words, then its content, then
// its body, in that order. Each callout of the shared cases (fixtures/) and the goldens is written
// alone, and the hard cases below write each tone and alias, with and without a title, at the top,
// in a list item, in a tab, nested in another callout and collapsible, by every writer in the
// registry (scripts/lib/writers.mjs), each callouts flavour of toMarkdown, email and chat. Every
// text writer reads one tone table (callout-tone.js), so success is never Note in one and Tip in another.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { body, LIST_TYPES } from './blocks-prose.js';
import { calloutTone, TONE_ALIASES, TONES } from './callout-tone.js';
import { itemContent } from './confluence.js';
import { toChatMessages, toEmailHtml, toLatex, toMarkdown, toPlainText } from './index.js';
import { asList, isMap, nonblank, str } from './util.js';

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
const Z9 = "Barkpark's walk.ex is the React renderer's source (Z9), so it comes there first";
// What a writer may lose of a callout, each with why: [writer, kind, why]. Kinds: 'alias' (an
// alias tone written as info), 'role' (no role on the HTML element), 'tab' (a callout in a tab
// written without its tone or words). This list only shrinks: each row must excuse a callout in this run.
const EXCUSED = [
  ...HTML.map((w) => [w, 'alias', `the React renderer writes an alias tone (warn, tip, caution, …) as info; ${Z9}`]),
  ...HTML.map((w) => [w, 'role', `the React renderer's callout element carries no role; ${Z9}`]),
  ['Confluence', 'tab', 'it has no tabs form yet: a tabs block is written as its plain text, the callout with no panel macro'],
  ['man page', 'tab', 'it has no tabs form yet: a tabs block is written as its plain text, the callout with no bold label'],
  ['email HTML', 'tab', 'it has no tabs form yet: a tabs block writes none of its blocks'],
  ['slack chat', 'tab', 'it has no tabs form yet: a tabs block writes none of its blocks'],
  ['discord chat', 'tab', 'it has no tabs form yet: a tabs block writes none of its blocks'],
];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callouts are pinned there first",
};
// The callouts flavours of toMarkdown, email and chat: no registry writers, but each writes callouts.
const EXTRA = [
  ...['github', 'mkdocs', 'docusaurus'].map((callouts) => ({ name: `${callouts} Markdown`, writes: callouts, write: (blocks) => ({ output: toMarkdown(blocks, { callouts }) }) })),
  { name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  ...['slack', 'discord'].map((flavor) => ({ name: `${flavor} chat`, writes: flavor, write: (blocks) => ({ output: toChatMessages(blocks, { flavor }).join('\n\n') }) })),
];
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];

/* ── how each format shows a tone ── */

const LABELS = Object.values(TONES).map((r) => r.label).join('|');
const BY_LABEL = Object.fromEntries(Object.entries(TONES).map(([tone, r]) => [r.label, tone]));
const byLabel = (word, tone) => BY_LABEL[word] === tone;
const column = (key) => (word, tone) => word === TONES[tone][key];
// Each format's tone marks: a pattern whose one matched group is a tone's word, and whether that word is the tone.
const MARKS = {
  // Readable Markdown's **Label; round-trip Markdown's own > [!tone] quote.
  markdown: { re: new RegExp(`\\*\\*(${LABELS})\\b|\\[!(\\w+)\\]`, 'g'), is: (word, tone) => (BY_LABEL[word] ?? calloutTone(word)) === tone },
  github: { re: /\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/g, is: column('github') },
  mkdocs: { re: /(?:!!!|\?\?\?\+?) (\w+)/g, is: column('admonition') },
  docusaurus: { re: /:{3,}(\w+)/g, is: column('admonition') },
  text: { re: new RegExp(`\\b(${LABELS})\\b`, 'g'), is: byLabel },
  latex: { re: new RegExp(`\\\\textbf\\{(${LABELS})\\b`, 'g'), is: byLabel },
  roff: { re: new RegExp(`\\\\f\\[B\\](${LABELS})\\b`, 'g'), is: byLabel },
  xml: { re: /<ac:structured-macro ac:name="(info|tip|note|warning)"/g, is: column('confluence') },
  html: { re: /\bbp-callout--([\w-]+)/g, is: (word, tone) => word === tone },
  email: { re: new RegExp(`&nbsp; (${LABELS})\\b`, 'g'), is: byLabel },
  slack: { re: new RegExp(`\\*(${LABELS})\\b`, 'g'), is: byLabel },
  discord: { re: new RegExp(`\\*\\*(${LABELS})\\b`, 'g'), is: byLabel },
};

/** An HTML page's body: no head, style or script, whose class names are no callout's. */
const pageBody = (html) => html.replace(/<head\b[\s\S]*?<\/head>/gi, '').replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '');
/** Whether the element whose start tag holds `at` carries a role. */
const roleAt = (html, at) => /\srole="[\w ]+"/.test(html.slice(html.lastIndexOf('<', at), html.indexOf('>', at)));

/** Whether `words` are in `s`, each after the one before, the first after `from`. */
function inOrder(s, from, words) {
  let at = from;
  for (const w of words) {
    const i = s.indexOf(w, at);
    if (i < 0) return false;
    at = i + w.length;
  }
  return true;
}

/* ── the callouts ── */

const t = (value) => ({ type: 'text', value });
const ascii = (s) => s.match(/[A-Za-z]{2,}/g) ?? [];
/** The words of inline nodes' text, as each writer writes them: an equation, a chip or a mention's are not text. */
function inlineWords(x, out = []) {
  if (typeof x === 'string') out.push(...ascii(x));
  else if (Array.isArray(x)) x.forEach((y) => inlineWords(y, out));
  else if (isMap(x)) {
    if (x.type === 'text') out.push(...ascii(str(x.value ?? x.text)));
    else for (const k of ['children', 'content']) if (Array.isArray(x[k])) inlineWords(x[k], out);
  }
  return out;
}
/** The first word of the first paragraph or list of a callout's body, else none (a man page sets a heading in capitals). */
function bodyWord(b) {
  for (const k of isMap(b.slots) ? asList(b.slots.body) : []) {
    if (!isMap(k)) continue;
    const words = k.type === 'paragraph' ? inlineWords(body(k)) : LIST_TYPES.includes(k.type) ? inlineWords(asList(k.items).map(itemContent)) : [];
    if (words.length) return [words[0]];
  }
  return [];
}

/** A callout as a unit: where it is from, the doc that holds it, its tone, title and the words to find in order. */
function unit(where, blocks, callout, place = 'alone') {
  const title = nonblank(callout.title);
  const content = inlineWords(body(callout)).slice(0, 1);
  return { where, blocks, place, tone: calloutTone(callout.tone), alias: Object.hasOwn(TONE_ALIASES, str(callout.tone).trim().toLowerCase()), title, words: [...ascii(title).slice(0, 6), ...content, ...bodyWord(callout)] };
}

const list = (...items) => ({ type: 'list', ordered: false, items: items.map((s) => [t(s)]) });
const say = (tone, title) => ({ type: 'callout', tone, ...(title && { title }), content: [t('Mind the gap')], slots: { body: [list('Keep a copy', 'Then restart')] } });
// Where a callout sits: each holds `c` and words of its own.
const PLACES = {
  'at the top': (c) => [c],
  'in a list item': (c) => [{ type: 'list', ordered: false, items: [{ content: [t('Around it')], children: [c] }] }],
  'in a tab': (c) => [{ type: 'tabs', tabs: [{ label: 'Linux', blocks: [c] }, { label: 'Mac', blocks: [{ type: 'paragraph', text: 'Other words.' }] }] }],
  'nested in another callout': (c) => [{ type: 'callout', tone: 'neutral', title: 'Outer box', content: [t('Around it')], slots: { body: [c] } }],
  collapsible: (c) => [{ ...c, collapsible: true, collapsed: true }],
};

/** Each tone and alias with and without a title at the top, and a warning and a tip in every place. */
function hardUnits() {
  const out = [];
  for (const tone of [...Object.keys(TONES), ...Object.keys(TONE_ALIASES)]) {
    for (const title of ['Back up first', '']) out.push(unit(`this test: ${tone}${title ? ' titled' : ''}`, [say(tone, title)], say(tone, title)));
  }
  for (const [place, put] of Object.entries(PLACES)) {
    for (const tone of ['warning', 'tip']) {
      const c = say(tone, 'Back up first');
      const blocks = put(c);
      out.push(unit(`this test: a ${tone} ${place}`, blocks, place === 'collapsible' ? blocks[0] : c, place === 'in a tab' ? 'tab' : place));
    }
  }
  return out;
}

/** Every callout in `x`, at most `deep` callouts down, as [path, callout]. */
function calloutsIn(x, path = '', out = [], deep = 4) {
  if (Array.isArray(x)) x.forEach((y, i) => calloutsIn(y, `${path}/${i}`, out, deep));
  else if (isMap(x)) {
    const own = x.type === 'callout';
    if (own) out.push([path, x]);
    if (!own || deep > 1) for (const [k, v] of Object.entries(x)) calloutsIn(v, `${path}/${k}`, out, own ? deep - 1 : deep);
  }
  return out;
}

/** Each valid callout of the shared cases and the goldens, written alone, once. */
async function sharedUnits() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`fixtures/${folder}: ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) docs.push([`goldens/${dir}/${file}`, [JSON.parse(fs.readFileSync(new URL(file, at), 'utf8')).input]]);
  }
  const seen = new Set();
  const out = [];
  for (const [where, blocks] of docs) {
    // A generated input over KEEP_BYTES (callouts 1000 deep) takes round-trip Markdown seconds per callout.
    if (JSON.stringify(blocks ?? null).length > KEEP_BYTES) continue;
    for (const [path, c] of calloutsIn(blocks)) {
      const key = JSON.stringify(c);
      // A callout past a limit fails validation; writers owe their callouts only to a valid doc.
      if (seen.has(key) || !validate({ blocks: [c] }).ok) continue;
      seen.add(key);
      out.push(unit(`${where} at ${path}`, [c], c));
    }
  }
  return out;
}

/* ── reading a writer's callout ── */

/** Every callout in some blocks read back. */
const readBackCallouts = (x) => calloutsIn(x, '', [], Infinity).map(([, c]) => c);

/** What `writer` loses of the unit's callout: none, or kinds of loss ('tone', 'alias', 'role', 'order', 'tab'). */
function losses(writer, u) {
  const { output: raw, readBack } = writer.write(u.blocks);
  // A writer that carries the callout as data (round-trip Markdown's fence) keeps it when its blocks read back with it.
  if (readBack && readBackCallouts(readBack).some((c) => calloutTone(c.tone) === u.tone && nonblank(c.title) === u.title)) return [];
  const output = writer.writes === 'html' ? pageBody(raw) : raw;
  const { re, is } = MARKS[writer.writes];
  const marks = [...output.matchAll(re)].map((m) => ({ at: m.index, end: m.index + m[0].length, word: m.slice(1).find((g) => g !== undefined) }));
  const out = [];
  if (marks.length === 0) out.push('tone', 'order');
  else {
    // The callout's mark is the last before its first word: a callout around it shows its own first.
    const first = u.words.length ? output.indexOf(u.words[0], marks[0].end) : -1;
    const mark = first < 0 ? marks[0] : marks.filter((m) => m.at < first).at(-1);
    if (!is(mark.word, u.tone)) out.push(writer.writes === 'html' && u.alias && mark.word === 'info' ? 'alias' : 'tone');
    if (writer.writes === 'html' && !roleAt(output, mark.at)) out.push('role');
    if (!inOrder(output, mark.end, u.words)) out.push('order');
  }
  // A callout in a tab that a writer with no tabs form loses: one kind, the tab's.
  return u.place === 'tab' ? [...new Set(out.map((k) => (k === 'tone' || k === 'order' ? 'tab' : k)))] : out;
}

test('every writer shows each callout tone, then its title, content and body in order, or lists why not', async () => {
  const hard = hardUnits();
  const shared = await sharedUnits();
  const all = [...hard, ...shared];
  // Z8: no skip-pass. The shared cases hold callouts with and without a title, and an alias tone.
  assert.ok(shared.length >= 5, `${shared.length} shared callouts`);
  assert.ok(shared.some((u) => u.title) && shared.some((u) => !u.title) && shared.some((u) => u.alias), 'shared callouts titled, untitled and with an alias tone');
  assert.ok(hard.every((u) => u.words.length >= 2) && shared.filter((u) => u.words.length >= 2).length >= 3, 'callouts with words to find in order');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  assert.deepEqual(EXCUSED.filter(([w]) => !ALL.some((x) => x.name === w)).map(([w]) => w), [], 'EXCUSED names a writer this test does not run');
  const excused = new Map(EXCUSED.map(([w, kind]) => [`${w}: ${kind}`, 0]));
  const wrong = [];
  for (const writer of ALL) {
    assert.ok(MARKS[writer.writes], `${writer.name}: no tone reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    for (const u of all) {
      for (const kind of losses(writer, u)) {
        const key = `${writer.name}: ${kind}`;
        if (excused.has(key)) excused.set(key, excused.get(key) + 1);
        else wrong.push(`${key}: the ${u.tone} callout${u.title ? ` "${u.title}"` : ''} of ${u.where}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} callouts lost their tone, title or order`);
  assert.deepEqual([...excused].filter(([, n]) => n === 0).map(([key]) => key), [], 'EXCUSED rows that excuse nothing: take them out');
});

test('a warning titled "Back up first" with a list in its body reads as a warning, its title before its content, in each kind of writer', () => {
  const doc = [say('warning', 'Back up first')];
  const order = (s, ...words) => assert.ok(inOrder(s, 0, words), s);
  const md = toMarkdown(doc);
  assert.match(md, /^> \*\*Warning — Back up first:\*\* Mind the gap\n>\n> [-*+] Keep a copy$/m);
  const text = toPlainText(doc);
  assert.ok(text.startsWith('Warning — Back up first: Mind the gap\n\n'), text);
  order(text, 'Mind the gap', 'Keep a copy');
  const latex = toLatex(doc, { body: true });
  assert.ok(latex.includes('\\textbf{Warning — Back up first:} Mind the gap'), latex);
  order(latex, 'Mind the gap', 'Keep a copy');
  const email = toEmailHtml(doc);
  assert.ok(email.includes('&nbsp; Warning — Back up first</div>'), email);
  order(email, 'Warning — Back up first', 'Mind the gap', 'Keep a copy');
  const slack = toChatMessages(doc, { flavor: 'slack' }).join('\n');
  order(slack, '*Warning — Back up first*', 'Mind the gap', 'Keep a copy');
  const html = ALL.find((w) => w.name === 'HTML').write(doc).output;
  order(html, 'bp-callout--warning', '<strong>Back up first</strong>', 'Mind the gap', 'Keep a copy');
  // The GitHub alert and the admonitions name the tone their way, the title after it.
  order(toMarkdown(doc, { callouts: 'github' }), '[!WARNING]', '**Back up first**', 'Mind the gap');
  order(toMarkdown(doc, { callouts: 'mkdocs' }), '!!! warning "Back up first"', 'Mind the gap');
});

test('one tone table: each tone and alias is written with its one label by every text writer', () => {
  for (const tone of [...Object.keys(TONES), ...Object.keys(TONE_ALIASES)]) {
    const { label } = TONES[calloutTone(tone)];
    const doc = [{ type: 'callout', tone, content: [t('Hi')] }];
    assert.equal(toPlainText(doc), `${label}: Hi\n`, tone);
    assert.equal(toMarkdown(doc), `> **${label}:** Hi\n`, tone);
    assert.ok(toLatex(doc, { body: true }).includes(`\\textbf{${label}:} Hi`), tone);
    assert.ok(toEmailHtml(doc).includes(`&nbsp; ${label}</div>`), tone);
    assert.ok(toChatMessages(doc, { flavor: 'slack' }).join('').includes(`*${label}*`), tone);
  }
  assert.deepEqual([calloutTone('tip'), calloutTone(' Warn '), calloutTone('caution'), calloutTone('nonsense'), calloutTone(undefined)], ['success', 'warning', 'danger', 'info', 'info']);
  // No writer keeps a tone list of its own beside the table.
  for (const file of ['blocks-prose.js', 'callout-flavors.js', 'latex.js', 'man.js', 'confluence.js', 'email-html.js', 'chat.js']) {
    const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source, /from '\.\/callout-tone\.js'/, file);
    assert.doesNotMatch(source, /'success',\s*'warning'|\bsuccess:\s*'[A-Za-z]/, file);
  }
});
