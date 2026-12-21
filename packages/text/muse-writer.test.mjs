// toMuse writes a doc as Emacs Muse text, as Amusewiki publishes books from: #title, #author, #date
// and #lang directives, * headings, *emphasis* **strong** _underline_ =code=, [[address][words]] links,
// [[src][alt]] images, - and 1. lists nested by indent, term :: definition, || head and | body rows,
// <src> and <example> code, <quote> for quotes and callouts, [n] footnotes at the end and ---- for a
// divider. Doc text goes through one escape, so Muse markup in it (and { } < >) stays text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMuse } from './muse-import.js';
import { keeps, toMuse, writer } from './writers/muse.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text) => ({ type: 'heading', level, content: [t(text)] });

const GUIDE = {
  title: 'Field guide',
  meta: { author: 'The rangers', date: '2026-12-06', lang: 'en' },
  blocks: [
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('dry', ['underline']), t(' and '), t('pd go', ['code']), t('; see '), t('the trail', [{ type: 'link', href: 'https://example.com/trail' }]), t(' and the rules[1].')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge' },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Weights'),
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n' },
    { type: 'code', value: 'plain <b>\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'info', title: 'Maps', content: [t('Carry two')] },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Posted at the gate.' }] },
  ],
};

const EXPECTED = `#title Field guide
#author The rangers
#date 2026-12-06
#lang en

* Setup

Bring **water**, *cold*, _dry_ and =pd go=; see [[https://example.com/trail][the trail]] and the rules[1].

[[maps/ridge.png][The ridge]]

** Packing

 - Food
   1. bread
   2. cheese
 - Tent

 Cairn :: A pile of stones

*** Weights

 Item || Weight
 Tent | 2 kg
 Stove | 1 kg

<src lang="sh">
echo "{x}"
</src>

<example>
plain <b>
</example>

<quote>
Leave no trace.

— The ranger
</quote>

<quote>
**Info — Maps**

Carry two
</quote>

----

[1] Posted at the gate.
`;

test('a doc with meta, headings, every mark, a link, an image, lists, a table, code, a quote, a callout, a footnote and a divider writes the expected Muse', () => {
  assert.equal(toMuse(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toMuse(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
});

test('{ } < > and Muse markup in doc text stay text: each run inside <verbatim>, in every place doc text goes', () => {
  const odd = 'a {b} <c> *d* [[e]] =f= #g | h';
  const out = toMuse({
    title: odd,
    blocks: [h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t(odd, [{ type: 'link', href: 'https://example.com/x' }])), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'image', src: 'a.png', alt: odd }, { type: 'table', head: [[t(odd)]], rows: [[[t(odd)]]] }],
  });
  const v = (s) => `<verbatim>${s}</verbatim>`;
  const escaped = `a ${v('{')}b${v('}')} ${v('<')}c${v('>')} ${v('*')}d${v('*')} ${v('[[')}e${v(']]')} ${v('=')}f${v('=')} ${v('#')}g ${v('|')} h`;
  assert.match(out, new RegExp(`^#title ${escaped.replace(/[[\]{}()*+?.\\^$|]/g, '\\$&')}$`, 'm'));
  for (const place of [`* ${escaped}`, `\n${escaped}\n`, `**${escaped}**`, `[[https://example.com/x][${escaped}]]`, `**Info — ${escaped}**`, `[[a.png][${escaped}]]`, ` ${escaped}\n ${escaped}\n`]) {
    assert.ok(out.includes(place), `${place}\n---\n${out}`);
  }
  // With each <verbatim> run read back, the doc's text is there as written; no bare { } < > is left.
  assert.ok(out.replace(/<verbatim>(.*?)<\/verbatim>/g, '$1').includes(odd), out);
  assert.doesNotMatch(out.replace(/<verbatim>.*?<\/verbatim>/g, '').replace(/<\/?(?:quote)>/g, ''), /[{}<>]/);
  // A line that would open a list, a comment or a directive stays a line of words.
  assert.equal(toMuse([p(t('- not a list')), p(t('; not a comment')), p(t('#not a directive')), p(t('1. not a step'))]), `${v('-')} not a list\n\n${v(';')} not a comment\n\n${v('#')}not a directive\n\n${v('1.')} not a step\n`);
  // In code the source is as written, but for a closing tag that would end the block.
  assert.equal(toMuse([{ type: 'code', lang: 'html', value: '<p>{x}</p></src>' }]), '<src lang="html">\n<p>{x}</p></src >\n</src>\n');
});

test('the registry row writes the body without directives; keeps hold this one writer; empty blocks write nothing', () => {
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.doesNotMatch(output, /^#(?:title|author|date|lang)\b/m);
  assert.match(output, /^\* Setup$/m);
  assert.deepEqual(Object.keys(keeps), ['Muse']);
  assert.equal(writer.format.name, 'muse');
  assert.equal(toMuse([{ type: 'heading', level: 2, content: [] }, { type: 'list', items: [] }, { type: 'code', value: '' }]), '');
  // Levels past five stay at *****; a heading inside an item is its words in bold.
  assert.equal(toMuse([h(6, 'Deep')]), '***** Deep\n');
  assert.equal(toMuse([{ type: 'list', items: [{ content: [t('One')], children: [h(2, 'Inner')] }] }]), ' - One\n   **Inner**\n');
});

test('code that =code= cannot hold goes in <code> as written, no <verbatim> in it, and reads back as the same code', () => {
  const codes = ['a=b', '<b>{x}</b>', 'x[1] [[y]]', '<verbatim>=</verbatim>', 'x</code>y', 'end <', '</'];
  for (const value of codes) {
    const doc = { blocks: [p(t('Run '), t(value, ['code']), t(' now.')), { type: 'blockquote', content: [t(value, ['code']), t(' and </quote> words')] }] };
    const out = toMuse(doc);
    // No escape goes inside <code>: Muse reads no markup there, so it would show.
    if (!value.includes('verbatim')) assert.doesNotMatch(out.split('\n\n')[0], /verbatim/, value);
    const back = fromMuse(out).doc;
    assert.equal(validate(back).ok, true, value);
    assert.deepEqual(back.blocks, [
      { type: 'paragraph', content: [t('Run '), { type: 'code', value }, t(' now.')] },
      { type: 'blockquote', content: [{ type: 'code', value }, t(' and </quote> words')] },
    ], `${value}\n---\n${out}`);
  }
  assert.equal(toMuse([p(t('a=b', ['code']))]), '<code>a=b</code>\n');
  assert.equal(toMuse([p(t('x</code>y', ['code']))]), '<code>x<</code><code>/code>y</code>\n');
});

test('a mark around <code> closes after it, and a | or :: in code makes no table row or term, so each reads back as written', () => {
  const cases = [
    [t('a**=b', ['bold', 'code']), [{ type: 'strong', children: [{ type: 'code', value: 'a**=b' }] }]],
    [t('a*=b', ['italic', 'code']), [{ type: 'em', children: [{ type: 'code', value: 'a*=b' }] }]],
    [t('a_=b', ['underline', 'code']), [{ type: 'underline', children: [{ type: 'code', value: 'a_=b' }] }]],
    [t('a=b | c', ['code']), [{ type: 'code', value: 'a=b | c' }]],
    [t('a=b :: c', ['code']), [{ type: 'code', value: 'a=b :: c' }]],
    [t('ls || grep x', ['code']), [{ type: 'code', value: 'ls || grep x' }]],
  ];
  for (const [node, want] of cases) {
    const out = toMuse([p(t('Run '), node, t(' now.'))]);
    const back = fromMuse(out).doc;
    assert.equal(validate(back).ok, true, out);
    assert.deepEqual(back.blocks, [{ type: 'paragraph', content: [t('Run '), ...want, t(' now.')] }], out);
  }
  assert.equal(toMuse([p(t('a=b | c', ['code']))]), '<code>a=b </code><code>| c</code>\n');
  // In a table cell too: the | in the code parts no cells.
  const table = { type: 'table', head: [[t('A')], [t('B')]], rows: [[[t('ls | grep', ['code'])], [t('x :: y', ['code'])]]] };
  const back = fromMuse(toMuse([table])).doc;
  assert.equal(validate(back).ok, true);
  assert.deepEqual(back.blocks, [{ type: 'table', head: [[t('A')], [t('B')]], rows: [[[{ type: 'code', value: 'ls | grep' }], [{ type: 'code', value: 'x :: y' }]]] }]);
});

test('code or a paragraph holding a long run of line ends or spaces is written in linear time', () => {
  // /\n+$/ on code and /^\n+|\s+$/g on each block tried again from every line end or space of a run that
  // something follows, a square in the run's length: 50,000 took seconds.
  const N = 50_000;
  const gap = `a${' '.repeat(N)}b`;
  const cases = [
    [{ type: 'code', value: `${'\n'.repeat(N)}x\n\n` }, `<example>\n${'\n'.repeat(N)}x\n</example>\n`],
    [{ type: 'code', lang: 'sh', value: gap }, `<src lang="sh">\n${gap}\n</src>\n`],
    [p(t(gap)), `${gap}\n`],
  ];
  for (const [b, want] of cases) assert.equal(underBudget(250, () => toMuse({ blocks: [b] })), want);
});

test('a * mark at the edge of another * mark, or beside one, is parted from it, so both read back', () => {
  // **_Note:_ this** was ***Note:* this**: Muse meets *** and reads strong emphasis that closes nowhere,
  // so the words came back as asterisks. An empty <verbatim> parts the runs; ***both*** stays as it was.
  const em = (...children) => ({ type: 'em', children });
  const strong = (...children) => ({ type: 'strong', children });
  const cases = [
    [strong(em(t('Note:')), t(' this')), '**<verbatim></verbatim>*Note:* this**'],
    [strong(t('this '), em(t('note'))), '**this *note*<verbatim></verbatim>**'],
    [em(strong(t('Note:')), t(' this')), '*<verbatim></verbatim>**Note:** this*'],
    [em(t('this '), strong(t('note'))), '*this **note**<verbatim></verbatim>*'],
    [strong(t('Note:', ['em']), t(' this')), '**<verbatim></verbatim>*Note:* this**', strong(em(t('Note:')), t(' this'))],
    [[em(t('a')), em(t('b'))], '*a*<verbatim></verbatim>*b*'],
    [[strong(em(t('a'))), strong(em(t('b')))], '***a***<verbatim></verbatim>***b***'],
    [strong(em(t('both'))), '***both***'],
  ];
  for (const [node, written, read = node] of cases) {
    const out = toMuse([p(t('Read '), ...[node].flat(), t(' now.'))]);
    assert.equal(out, `Read ${written} now.\n`);
    const back = fromMuse(out).doc;
    assert.equal(validate(back).ok, true, out);
    assert.deepEqual(back.blocks, [p(t('Read '), ...[read].flat(), t(' now.'))], out);
  }
  // A mark inside its own kind is written once: Muse has no way to mark words twice with one mark.
  assert.equal(toMuse([p(strong(strong(t('x')), t(' y')))]), '**x y**\n');
});

test('a leaf in strong, em and code stays ***=code=***, so a * in the code ends no mark', () => {
  // Parted as **<verbatim></verbatim>*=a*b=*<verbatim></verbatim>**, the * in a*b closed the em.
  const out = toMuse([p(t('Run '), t('a*b', ['strong', 'em', 'code']), t(' now.'))]);
  assert.equal(out, 'Run ***=a*b=*** now.\n');
  const back = fromMuse(out).doc;
  assert.equal(validate(back).ok, true, out);
  assert.deepEqual(back.blocks, [p(t('Run '), { type: 'strong', children: [{ type: 'em', children: [{ type: 'code', value: 'a*b' }] }] }, t(' now.'))], out);
});

test('a long run of * marks side by side is parted in linear time', () => {
  // Each piece's last character is kept as pieces are joined, so no joined text is looked at again.
  const N = 40_000;
  const nodes = Array.from({ length: N }, () => ({ type: 'em', children: [t('a')] }));
  const want = `${Array.from({ length: N }, () => '*a*').join('<verbatim></verbatim>')}\n`;
  assert.equal(underBudget(500, () => toMuse([p(...nodes)])), want);
});
