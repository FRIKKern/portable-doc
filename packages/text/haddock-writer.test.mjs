// toHaddock writes a doc as Haddock markup: = headings, /emphasis/ __strong__ @monospace@, <url words>
// links, "#id" anchor links, #id# anchors, <<src alt>> images, * and (1) lists nested by indent,
// [term]: definitions, > bird-track code, quotes four spaces in, callouts under their tone label,
// \( \) and \[ \] maths and grid tables. Doc text goes through one escape, so Haddock markup in it
// (and { } < >) stays text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { fromHaddock } from './haddock-import.js';
import { keeps, toHaddock, writer } from './writers/haddock.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, text, id) => ({ type: 'heading', level, content: [t(text)], ...(id ? { id } : {}) });
const a = (href) => [{ type: 'link', href }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    h(1, 'Setup', 'setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('old', ['strike']), t(' and '), t('pd go', ['code']), t('.')),
    p(t('See '), t('the trail', a('https://example.com/trail')), t(' and '), t('packing', a('#packing')), t('.')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge' },
    h(2, 'Packing', 'packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Weights'),
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'haskell', value: 'main = print "{x}"\n\nputStrLn x\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', content: [t('Mind the cliff')] },
    { type: 'equation', tex: 'E = mc^2' },
    { type: 'equation', tex: '\\sum_i x_i', display: true },
    { type: 'divider' },
    p(t('Done.')),
  ],
};

const EXPECTED = `#setup#
= Setup

Bring __water__, /cold/, old and @pd go@.

See <https://example.com/trail the trail> and "#packing".

<<maps/ridge.png The ridge>>

#packing#
== Packing

* Food
    (1) bread
    (2) cheese
* Tent

[Cairn]: A pile of stones

=== Weights

+-------+--------+
| Item  | Weight |
+=======+========+
| Tent  | 2 kg   |
+-------+--------+
| Stove | 1 kg   |
+-------+--------+

> main = print "{x}"
>
> putStrLn x

    Leave no trace.

    — The ranger

__Warning__

Mind the cliff

\\(E = mc^2\\)

\\[\\sum_i x_i\\]

Done.
`;

test('a doc with headings, every mark, a link, an anchor link, an image, nested lists of each kind, code, a quote, a warning callout, maths and a table writes the expected Haddock', () => {
  assert.equal(toHaddock(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toHaddock(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, EXPECTED);
});

test('{ } < > and Haddock markup in doc text stay text: a \\ before each mark, in every place doc text goes', () => {
  const odd = 'a {b} <c> /d/ __e__ @f@ \'g\' "h" #i# *j* [k] | l & m \\ n';
  const escaped = 'a {b} \\<c\\> \\/d\\/ \\_\\_e\\_\\_ \\@f\\@ \\\'g\\\' \\"h\\" \\#i\\# \\*j\\* \\[k] \\| l \\& m \\\\ n';
  const out = toHaddock([h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t('x', ['code'])), p(t(odd, a('https://example.com/x'))), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'image', src: 'a.png', alt: odd }, { type: 'table', head: [[t(odd)]], rows: [[[t(odd)]]] }]);
  for (const place of [`= ${escaped}\n`, `\n${escaped}\n`, `__${escaped}__`, `${escaped} <https://example.com/x>`, `__Info — ${escaped}__`, `<<a.png>>\n${escaped}`, `| ${escaped} |`]) {
    assert.ok(out.includes(place), `${place}\n---\n${out}`);
  }
  // With each \ escape read back, the doc's text is there as written; no < or > is left unescaped but the link's and the image's.
  assert.ok(out.replace(/\\(.)/g, '$1').includes(odd), out);
  assert.doesNotMatch(out.replace(/\\./g, '').replace('<https://example.com/x>', '').replace('<<a.png>>', ''), /[<>]/);
  // A line that would open code, a list, a heading, a table, a definition or an anchor stays a line of words.
  assert.equal(
    toHaddock([p(t('> not code')), p(t('- not a list')), p(t('* not one')), p(t('(1) not numbered')), p(t('1. not numbered')), p(t('= not a heading')), p(t('+---+ not a table')), p(t('[term]: not one')), p(t('#a# not an anchor'))]),
    '\\> not code\n\n\\- not a list\n\n\\* not one\n\n(\\1) not numbered\n\n1\\. not numbered\n\n\\= not a heading\n\n\\+---+ not a table\n\n\\[term]: not one\n\n\\#a\\# not an anchor\n',
  );
  // In code the source is as written: bird tracks are literal.
  assert.equal(toHaddock([{ type: 'code', lang: 'html', value: '<p>{x} @y@</p>' }]), '> <p>{x} @y@</p>\n');
});

test('a [ ] in doc text reads back as its words, never as \\[ \\] display maths', () => {
  // \[ ... \] is Haddock's display maths: a ] after an escaped [ stays as written, or the words between are an equation.
  for (const words of ['[draft]', 'See [1] and [2].', 'list[i] = xs[j]', '[term]: not one', 'a [b\\] c', 'x \\[y] z', '[[x]] and ]['] ) {
    const out = toHaddock([p(t(words))]);
    assert.doesNotMatch(out.replace(/\\\\/g, ''), /\\\]/, out);
    const { doc } = fromHaddock(out);
    assert.ok(validate(doc).ok, out);
    assert.deepEqual(doc.blocks, [p(t(words))], out);
  }
  // Marked, linked, in a heading or an item, and beside a displayed and an inline equation, which stay maths.
  const doc = [
    { type: 'heading', level: 2, content: [t('Step [1]')] },
    p(t('Pick [one]', ['strong']), t(' or '), t('[two]', ['em']), t(', see '), t('docs [v2]', a('https://example.com/v2')), t('.')),
    { type: 'list', items: [[t('[x] done')], [t('[ ] open')]] },
    { type: 'equation', tex: 'a_{[i]}', display: true },
    p(t('[a] and [b]')),
    { type: 'equation', tex: 'f[x]' },
  ];
  const back = fromHaddock(toHaddock(doc)).doc;
  assert.ok(validate(back).ok);
  assert.deepEqual(back.blocks, [
    doc[0],
    p({ type: 'strong', children: [t('Pick [one]')] }, t(' or '), { type: 'em', children: [t('[two]')] }, t(', see '), { type: 'link', href: 'https://example.com/v2', children: [t('docs [v2]')] }, t('.')),
    { type: 'list', ordered: false, items: [[t('[x] done')], [t('[ ] open')]] },
    doc[3],
    doc[4],
    doc[5],
  ]);
});

test('keeps hold this one writer; empty blocks write nothing; deep levels and headings in items', () => {
  assert.deepEqual(Object.keys(keeps), ['Haddock']);
  assert.equal(writer.format.name, 'haddock');
  assert.equal(toHaddock([{ type: 'heading', level: 2, content: [] }, { type: 'list', items: [] }, { type: 'code', value: '' }, p(), { type: 'divider' }]), '');
  assert.equal(toHaddock([h(7, 'Deep')]), '====== Deep\n');
  assert.equal(toHaddock([{ type: 'list', items: [{ content: [t('One')], children: [h(2, 'Inner')] }] }]), '* One\n    __Inner__\n');
  // A refused address is its words alone; an anchor link with its own words keeps them before it.
  assert.equal(toHaddock([p(t('bad', a('javascript:alert(1)')), t(' and '), t('the top', a('#top')))]), 'bad and the top "#top"\n');
});

test('code holding a long run of blank lines is written in linear time, each line kept', () => {
  // 100,000 newlines between two lines of code. Cutting the last newlines with /\n+$/ tried each one as a start.
  const value = `first${'\n'.repeat(100_000)}last\n\n`;
  const out = underBudget(250, () => toHaddock([{ type: 'code', lang: 'text', value }]));
  assert.equal(out, `> first${'\n>'.repeat(99_999)}\n> last\n`);
});

test('inline code holding Haddock markup or a \\ reads back as written: the \\ toHaddock puts before each mark is dropped', () => {
  const codes = ['a@b', 'x\\y', 'x\\', '/p/', '__init__', "f'", '"M"', '<x>', '{y}', '\\\\'];
  for (const value of codes) {
    const out = toHaddock([p(t('Run '), t(value, ['code']), t(' now.'))]);
    assert.deepEqual(fromHaddock(out).doc.blocks, [p(t('Run '), { type: 'code', value }, t(' now.'))], out);
  }
  // A \ at the end of bold or emphasised words is kept, and the mark still closes.
  const out = toHaddock([p(t('x\\', ['strong']), t(' and '), t('y\\', ['em']))]);
  assert.deepEqual(fromHaddock(out).doc.blocks, [p({ type: 'strong', children: [t('x\\')] }, t(' and '), { type: 'em', children: [t('y\\')] })], out);
});

test('a long run of \\ before many @ is read in linear time', () => {
  const source = `@${'\\'.repeat(100_000)}${'@ '.repeat(50_000)}`;
  underBudget(250, () => fromHaddock(source));
});

test('a link in emphasis is written beside the emphasis, never in it, so its address holds and it reads back a link', () => {
  const href = 'https://example.com/p';
  const link = { type: 'link', href, children: [t('boka')] };
  const em = (value) => ({ type: 'em', children: [t(value)] });
  const cases = [
    [p(t('Se '), t('boka', ['em', ...a(href)]), t(' her')), `Se <${href} boka> her\n`, p(t('Se '), link, t(' her'))],
    [p({ type: 'em', children: [t('les '), link, t(' nå')] }), `/les/ <${href} boka> /nå/\n`, p(em('les'), t(' '), link, t(' '), em('nå'))],
    [p(t('boka', ['strong', 'em', ...a(href)])), `__<${href} boka>__\n`, p({ type: 'strong', children: [link] })],
    [p(t('og/eller', ['em'])), '/og\\/eller/\n', p(em('og/eller'))],
  ];
  for (const [block, haddock, back] of cases) {
    assert.equal(toHaddock([block]), haddock);
    const { doc, notices } = importText('a.haddock', haddock);
    assert.ok(validate(doc).ok, haddock);
    assert.deepEqual(notices, [], haddock);
    assert.deepEqual(doc.blocks, [back], haddock);
  }
});

test('in a text with a link, emphasis that touches a letter outside it is written without its mark, so no address after it breaks', () => {
  const href = 'https://example.com/p';
  const link = (words) => ({ type: 'link', href, children: [t(words)] });
  const em = (...children) => ({ type: 'em', children });
  const cases = [
    [p(t('ord'), em(t('les:'), link('boka'))), `ordles:<${href} boka>\n`],
    [p(t('ord'), em(t('les '), link('boka'), t(' nå'))), `ordles <${href} boka> /nå/\n`],
    [p(em(t('les '), link('boka'), t(' nå')), t('ord og '), link('mer')), `/les/ <${href} boka> nåord og <${href} mer>\n`],
    [p(t('ord '), em(t('les '), link('boka'), t(' nå')), t('.')), `ord /les/ <${href} boka> /nå/.\n`],
    [p(em(t('les')), t('ord, og '), em(link('boka'))), `lesord, og <${href} boka>\n`],
    [p(t('les', ['em']), t('ord, og '), t('boka', ['em', ...a(href)])), `lesord, og <${href} boka>\n`],
    [p(em(t('les')), t('ord')), '/les/ord\n'],
    [p(t('ord'), { type: 'underline', children: [em(t('les:'), link('boka'), t('nå'))] }, t('9')), `ordles:<${href} boka>nå9\n`],
  ];
  for (const [block, haddock] of cases) {
    assert.equal(toHaddock([block]), haddock);
    const back = JSON.stringify(importText('a.haddock', haddock).doc.blocks);
    assert.equal(back.split(`"href":"${href}"`).length - 1, haddock.split(href).length - 1, back);
    assert.equal(back.includes('https:"'), false, back);
  }
});
