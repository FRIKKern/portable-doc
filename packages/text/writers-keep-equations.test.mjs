// Every writer keeps every equation: as its TeX where the format has math or code (Markdown's
// $`…`$ and ```math, LaTeX's $…$ and equation*, Confluence's latex code macro, a man page's
// example, reStructuredText's .. math:: and :math:), as the symbols plain text writes (E = mc²,
// one path: tex-text.js) where it has neither (plain text, email, chat), or as MathML whose text
// reads as those symbols (HTML). An inline equation stays inline where the format has an inline
// form, and a display one is its own block everywhere. Each equation of the goldens and of the hard cases below is written by each writer
// in the registry (scripts/lib/writers.mjs), the chat messages too, and by the email writer. An equation is a
// block, so it sits at the top, in a list item or in a callout's body; the format has no inline
// equation node, so a heading's or a table cell's words hold none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { WRITERS, ssmlText } from '../../scripts/lib/writers.mjs';
import { toEmailHtml } from './index.js';
import { unsafeMath } from './latex-math.js';
import { texText } from './tex-text.js';
import { typstMath } from './typst.js';
import { codeSpan, isMap, str } from './util.js';

// Writers this test does not read yet, each with why. This list only shrinks.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012) has no equation form: Barkpark writes it, so its equations are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012) has no equation form: Barkpark writes it, so its equations are pinned there first",
  'search chunks': "its JSON lines hold each section's plain text, written by toPlainText as the plain text row is, and an h2's line repeats its h3's blocks, so its equations are read where plain text's are",
  OPML: 'an outline is one line of words: an equation is an outline of its TeX, with no mark of display or inline; the word test holds its words',
};
// The email writer is no registry writer (NOT_A_WRITER), but it writes a doc's equations.
const EXTRA = [{ name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) }];
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];

const t = (value) => ({ type: 'text', value });
const eq = (tex, display) => ({ type: 'equation', tex, ...(display ? { display: true } : {}) });
// Equations every format has a way to lose: each holds one, written alone.
const HARD = {
  'an inline equation': [eq('E = mc^2')],
  'a display fraction': [eq('\\frac{a}{b}', true)],
  'an inline equation in a list item': [{ type: 'list', items: [{ content: [t('a')], children: [eq('\\alpha \\leq \\beta')] }] }],
  "a display fraction in a callout's body": [{ type: 'callout', tone: 'info', content: [t('Mind the gap')], slots: { body: [eq('\\frac{a+b}{2}', true)] } }],
  'sub and superscripts': [eq('x_{i}^{2} + y^{n+1}', true)],
  'Greek letters and relations': [eq('\\alpha + \\beta \\le \\gamma \\neq \\pi')],
  'a matrix': [eq('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', true)],
  'a command outside the allowlist': [eq('\\unknownmacro{x} + 1')],
};
// Equations with no TeX: nothing to keep, and no writer writes math for them.
const EMPTY = { 'an empty equation': [eq('')], 'an equation of spaces': [eq('   ', true)] };

/** Every equation block in `x`, at any depth. */
function equationsIn(x, out = []) {
  if (Array.isArray(x)) x.forEach((y) => equationsIn(y, out));
  else if (isMap(x)) {
    if (x.type === 'equation') out.push(x);
    else Object.values(x).forEach((y) => equationsIn(y, out));
  }
  return out;
}

/** Each equation with TeX in the goldens and the hard cases, as { where, blocks, tex, display }: its doc holds it alone. */
function units() {
  const docs = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their equations only to a valid doc.
      if (isMap(input) && equationsIn(input).length === 1 && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, blocks] of Object.entries(HARD)) docs.push([`this test: ${name}`, blocks]);
  return docs.map(([where, blocks]) => {
    const [e] = equationsIn(blocks);
    return { where, blocks, tex: str(e.tex).trim(), display: e.display === true };
  });
}

/* ── how each format holds an equation ── */

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: '\u00a0' };
const unescapeHtml = (s) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ENTITY[e]);
const textOf = (html) => unescapeHtml(html.replace(/<[^>]*>/g, ''));

/** A line of `text` that is the symbols and nothing else with letters or digits (an indent, a list mark, a quote's >). */
const ownLine = (text, sym) => text.split('\n').some((l) => l.includes(sym) && !/[\p{L}\p{N}]/u.test(l.replace(sym, '')));

/** Markdown: a ```math fence of the TeX, under any indent or quote marks; inline, a $`TeX`$ span. */
function markdownHolds(output, { tex, display }) {
  if (!display) return output.includes(`$${codeSpan(tex)}$`);
  const lines = output.split('\n').map((l) => l.trimEnd());
  return lines.some((l, i) => {
    const m = /^([ \t>]*)(`{3,}|~{3,})math$/.exec(l);
    if (!m) return false;
    const want = [...tex.split('\n'), m[2]].map((x) => (m[1] + x).trimEnd());
    return want.every((w, j) => lines[i + 1 + j] === w);
  });
}

/** LaTeX: $TeX$ inline, an equation* (or \[…\] inside a block it has no form for) displayed; TeX outside the allowlist as text with a notice. */
function latexHolds(output, { tex, display }) {
  if (unsafeMath(tex)) return output.includes('(equation not written as math: ') && !output.includes(`$${tex}$`) && !output.includes('\\begin{equation*}');
  if (!display) return output.includes(`$${tex}$`);
  return output.includes(`\\begin{equation*}\n${tex}\n\\end{equation*}`) || output.includes(`\\[${tex}\\]`);
}

/** Confluence: a latex code macro of the TeX, its own block; inline, a <code> span inside another block's text too. */
function xmlHolds(output, { tex, display }) {
  const cdata = `<![CDATA[${tex.replaceAll(']]>', ']]]]><![CDATA[>')}]]>`;
  if (output.includes(`<ac:parameter ac:name="language">latex</ac:parameter><ac:plain-text-body>${cdata}</ac:plain-text-body>`)) return true;
  return !display && [...output.matchAll(/<code>([\s\S]*?)<\/code>/g)].some(([, inner]) => unescapeHtml(inner) === tex);
}

const unroff = (s) => s.replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\'));
/** roff has no math: the TeX as an example's .nf lines, its own block; inline, in bold inside another block's text too. */
function roffHolds(output, { tex, display }) {
  const runs = [...output.matchAll(/^\.nf\n([\s\S]*?)\n\.fi$/gm)].map(([, body]) => body.split('\n').map((l) => unroff(l.replace(/^\\&/, ''))).join('\n'));
  if (runs.includes(tex)) return true;
  return !display && [...output.matchAll(/\\f\[B\]([\s\S]*?)\\f\[R\]/g)].some(([, inner]) => unroff(inner) === tex);
}

// The symbols as MathML's text reads them: a script as its letter, no spaces, no brackets or
// marks plain text adds (x² is <msup>x 2</msup>, (a+b)/2 an <mfrac> of a+b and 2).
const charMap = (from, to) => Object.fromEntries([...from].map((c, i) => [c, [...to][i]]));
const UNSCRIPT = { ...charMap('⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ', '0123456789+-=()ni'), ...charMap('₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ', '0123456789+-=()aehijklmnoprstuvx') };
const flat = (s) => [...s].map((c) => UNSCRIPT[c] ?? c).join('').replace(/[\s(){}^_/]/g, '');
/** Wikitext: a <math> of the TeX as written, display="block" when displayed. */
const wikitextHolds = (output, { tex, display }) => [...output.matchAll(/<math( display="block")?>([\s\S]*?)<\/math>/g)].some(([, block, inner]) => Boolean(block) === display && inner === tex);
/** Org: \[TeX\] displayed, \(TeX\) inline, the TeX as written. */
const orgHolds = (output, { tex, display }) => output.includes(display ? `\\[${tex}\\]` : `\\(${tex}\\)`);
const XML_TEXT = { amp: '&', lt: '<', gt: '>', quot: '"' };
/** DocBook: an <equation> of a TeX <mathphrase>, displayed; an <inlineequation> of one inline. */
const docbookHolds = (output, { tex, display }) =>
  [...output.matchAll(/<(equation|inlineequation)><mathphrase role="tex">([\s\S]*?)<\/mathphrase>/g)].some(([, tag, inner]) => (tag === 'equation') === display && inner.replace(/&(amp|lt|gt|quot);/g, (_, e) => XML_TEXT[e]) === tex);
/** DITA: an <equation-block> of the TeX, displayed; an <equation-inline> of it inline. */
const ditaHolds = (output, { tex, display }) =>
  [...output.matchAll(/<(equation-block|equation-inline)>([\s\S]*?)<\/\1>/g)].some(([, tag, inner]) => (tag === 'equation-block') === display && inner.replace(/&(amp|lt|gt|quot);/g, (_, e) => XML_TEXT[e]) === tex);
const JIRA_REF = { amp: '&' };
/** Jira: a displayed equation's TeX as written in {noformat}, an inline one's in {{ }}, its escapes and references read. */
const jiraHolds = (output, { tex, display }) =>
  display
    ? output.includes(`{noformat}\n${tex}\n{noformat}`)
    : [...output.matchAll(/\{\{((?:\\.|[^\\}])*)\}\}/g)].some(([, s]) => s.replace(/\\([{}[\]|*_\-+^~!])/g, '$1').replace(/&(?:#(\d+)|(amp));/g, (_, n, e) => (n ? String.fromCodePoint(Number(n)) : JIRA_REF[e])) === tex);
/** Typst: the maths typstMath makes of the TeX, else the TeX as a string, on a line of its own: $ … $ displayed, $…$ inline. */
function typstHolds(output, { tex, display }) {
  const math = typstMath(tex) ?? `"${tex.replace(/\s+/g, ' ').replace(/[\\"]/g, '\\$&')}"`;
  return output.split('\n').some((l) => l.trim() === (display ? `$ ${math} $` : `$${math}$`));
}
/** Textile: a displayed equation's TeX as written after bc. or in <pre>; an inline one's in @ @, or in <code> with its references read. */
const textileHolds = (output, { tex, display }) =>
  display
    ? `\n${output}\n`.includes(`\nbc. ${tex}\n`) || output.includes(`<pre>${tex}</pre>`)
    : [...output.matchAll(/@([^@\n]+)@|<code>([^<]*)<\/code>/g)].some(([, at, code]) => (at ?? code.replace(/&(amp|lt|gt);/g, (_, e) => XML_TEXT[e])) === tex);
/** MJML: a displayed equation's TeX in a <pre> of its own, an inline one's in <code>, its references read. */
const mjmlHolds = (output, { tex, display }) =>
  [...output.matchAll(display ? /<pre\b[^>]*>([^<]*)<\/pre>/g : /<code>([^<]*)<\/code>/g)].some(([, inner]) => inner.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => (e === '#39' ? "'" : XML_TEXT[e])) === tex);

/** BBCode: the TeX as written in [code], a displayed one's on a line of its own; a [/code in it gets a zero-width space. */
function bbcodeHolds(output, { tex, display }) {
  const code = `[code]${tex.replace(/\[(?=\/code)/gi, '[\u200b')}[/code]`;
  return display ? `\n${output}\n`.includes(`\n${code}\n`) : output.includes(code);
}
/** Creole: a displayed equation's TeX in a {{{ }}} block of its own (a line opening with }}} one space in), an inline one's in {{{ }}}. */
function creoleHolds(output, { tex, display }) {
  if (display) return `\n${output}\n`.includes(`\n{{{\n${tex.replace(/^(?=[ \t]*\}\}\})/gm, ' ')}\n}}}\n`);
  return [...output.matchAll(/\{\{\{(.*?\}*)\}\}\}/g)].some(([, inner]) => inner === tex);
}
/** AsciiDoc: a [stem] passthrough block of the TeX as written, displayed; stem:[TeX] inline, a ] in it as \]. */
function asciidocHolds(output, { tex, display }) {
  if (!display) return output.includes(`stem:[${tex.replace(/\]/g, '\\]')}]`);
  return [...output.matchAll(/^\[stem\]\n(\+{4,})\n([\s\S]*?)\n\1$/gm)].some(([, , body]) => body === tex);
}

/** reStructuredText: a .. math:: directive of the TeX, its body indented, when displayed; :math:`TeX` inline. */
function rstHolds(output, { tex, display }) {
  if (!display) return [...output.matchAll(/:math:`([^`]*)`/g)].some(([, inner]) => inner === tex);
  return [...output.matchAll(/^( *)\.\. math::\n\n((?:\1 {3}.*\n?|\n)+)/gm)].some(([, at, body]) => body.trimEnd().split('\n').map((l) => l.slice(at.length + 3)).join('\n') === tex);
}

/** HTML: a <math> whose text reads as the symbols, display="block" when displayed and inline when not. */
function htmlHolds(output, { tex, display }) {
  return [...output.matchAll(/<math( display="block")?>([\s\S]*?)<\/math>/g)].some(([, block, inner]) => Boolean(block) === display && flat(textOf(inner)) === flat(texText(tex)));
}

/** Email: the symbols as a paragraph of their own. */
const emailHolds = (output, { tex }) => [...output.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].some(([, inner]) => unescapeHtml(inner) === texText(tex));
// Each chat platform's escapes, read back.
const UNCHAT = {
  slack: (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'),
  discord: (s) => s.replace(/\\([\\*_~`|[\]<>])/g, '$1'),
};

const HOLDS = {
  markdown: markdownHolds,
  text: (output, { tex }) => ownLine(output, texText(tex)),
  latex: latexHolds,
  xml: xmlHolds,
  roff: roffHolds,
  wikitext: wikitextHolds,
  rst: rstHolds,
  org: orgHolds,
  asciidoc: asciidocHolds,
  docbook: docbookHolds,
  dita: ditaHolds,
  jira: jiraHolds,
  typst: typstHolds,
  textile: textileHolds,
  bbcode: bbcodeHolds,
  creole: creoleHolds,
  // SSML: the symbols plain text writes, a sentence or paragraph of their own.
  ssml: (output, { tex }) => ownLine(ssmlText(output), texText(tex)),
  mjml: mjmlHolds,
  // reveal.js: the MJML writer's equations.
  revealjs: mjmlHolds,
  html: htmlHolds,
  email: emailHolds,
  slack: (output, { tex }) => ownLine(UNCHAT.slack(output), texText(tex)),
  discord: (output, { tex }) => ownLine(UNCHAT.discord(output), texText(tex)),
};

/** Whether `writer` keeps the unit's equation: in its output as its format holds one, or in the blocks the output reads back as. */
function keeps(writer, unit) {
  const { output, readBack } = writer.write(unit.blocks);
  if (HOLDS[writer.writes](output, unit)) return true;
  return Boolean(readBack) && equationsIn(readBack).some((e) => str(e.tex).trim() === unit.tex && (e.display === true) === unit.display);
}

// What each format writes as math, which an equation with no TeX must not get.
const MATH = { markdown: /```+math|\$`/, latex: /\$|equation\*/, xml: /ac:name="code"/, roff: /^\.EX$/m, wikitext: /<math/, rst: /math::/, org: /\\[[[(]/, asciidoc: /stem:\[|\[stem\]/, docbook: /<mathphrase/, dita: /<equation-/, jira: /\{noformat\}|\{\{/, typst: /(?<!\\)\$/, textile: /^bc\. |<pre>|@[^@\n]+@/m, bbcode: /\[code\]/, creole: /\{\{\{/, mjml: /<pre\b|<code>/, revealjs: /<pre\b|<code>/, html: /<math/ };

test('every writer keeps each equation as TeX, symbols or MathML as its format allows, inline ones inline and display ones as their own block', () => {
  const all = units();
  // The golden's equation and each hard case's (Z8: no skip-pass).
  assert.ok(all.length >= Object.keys(HARD).length + 1, `${all.length} equations`);
  assert.ok(all.some((u) => u.display) && all.some((u) => !u.display), 'both inline and display equations');
  assert.ok(all.some((u) => unsafeMath(u.tex)) && all.some((u) => !unsafeMath(u.tex)), 'TeX LaTeX writes as math and TeX it does not');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const wrong = [];
  for (const writer of ALL) {
    assert.ok(HOLDS[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    for (const unit of all) if (!keeps(writer, unit)) wrong.push(`${writer.name} loses the ${unit.display ? 'display' : 'inline'} equation ${unit.tex} of ${unit.where}`);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} equations lost`);
});

test('an equation with no TeX is written as no math by any writer', () => {
  for (const writer of ALL) {
    for (const [name, blocks] of Object.entries(EMPTY)) {
      const { output } = writer.write(blocks);
      if (MATH[writer.writes]) assert.doesNotMatch(output, MATH[writer.writes], `${writer.name}: ${name}`);
    }
  }
});

test('an inline α ≤ β in a list item and a display fraction read so in each kind of writer', () => {
  const by = (name) => ALL.find((w) => w.name === name);
  const item = HARD['an inline equation in a list item'];
  assert.ok(ownLine(by('plain text').write(item).output, 'α ≤ β'), 'plain text');
  assert.ok(by('email HTML').write(item).output.includes('>α ≤ β</p>'), 'email');
  assert.ok(ownLine(by('Slack messages').write(item).output, 'α ≤ β'), 'chat');
  assert.ok(by('readable Markdown').write(item).output.includes('$`\\alpha \\leq \\beta`$'), 'Markdown');
  assert.ok(by('LaTeX').write(item).output.includes('$\\alpha \\leq \\beta$'), 'LaTeX');
  assert.match(by('HTML').write(item).output, /<math><mi>α<\/mi><mi>≤<\/mi><mi>β<\/mi><\/math>/);

  const frac = HARD['a display fraction'];
  assert.equal(by('plain text').write(frac).output, 'a/b\n');
  assert.equal(by('readable Markdown').write(frac).output, '```math\n\\frac{a}{b}\n```\n');
  assert.ok(by('LaTeX').write(frac).output.includes('\\begin{equation*}\n\\frac{a}{b}\n\\end{equation*}'));
  assert.match(by('HTML').write(frac).output, /<math display="block"><mfrac>/);
});
