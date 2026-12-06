// toMuse writes a doc as Emacs Muse text for Amusewiki: #title, #author, #date and #lang directives,
// * to ***** headings, *em* **strong** _underline_ =code=, [[url][words]] links and [[src][alt]]
// images, - and 1. lists nested by indent, term :: definitions, || head and | body rows, <src> and
// <example> code, <quote> quotes and callouts, [1] footnotes with their texts at the end and ----.
// Doc text goes through one escape: each run of Muse markup in it is held in <verbatim> </verbatim>.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMuse, writer } from './writers/muse.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  meta: { author: 'Ada Lane', date: '2026-12-06', lang: 'en' },
  blocks: [
    p(t('Read this first.')),
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(', '), t('dry', ['underline']), t(', '), t('old', ['strike']), t(', '), t('2', ['sup']), t(', '), t('pd go', ['code']), t(', '), t('a=b', ['code']), t('; see '), t('the wiki', link('https://example.com/wiki page')), t(' and '), t('bad', link('javascript:alert(1)')), t('.[1]')),
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    h(6, 'Deep'),
    { type: 'code', lang: 'sh', value: 'echo "<x>"\n' },
    { type: 'code', value: 'plain *text*' },
    { type: 'quote', content: [t('Leave no trace.')], cite: 'Trail code' },
    { type: 'callout', tone: 'note', content: [t('Check the forecast')], slots: { body: [p(t('Watch the sky'))] } },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Or a tarp.' }] },
  ],
};

test('a doc with meta, headings, every mark, links, an image, lists, definitions, a table, code, a quote, a note callout, a footnote and a divider writes the expected Muse', () => {
  assert.equal(
    toMuse(GUIDE),
    [
      '#title Field guide',
      '#author Ada Lane',
      '#date 2026-12-06',
      '#lang en',
      '',
      'Read this first.',
      '',
      '* Setup',
      '',
      // Code holding an = is <code>; a refused address is its words; [1] is a marker for the doc's note.
      'Bring **water**, *cold*, _dry_, <del>old</del>, <sup>2</sup>, =pd go=, <code>a=b</code>; see [[https://example.com/wiki%20page][the wiki]] and bad.[1]',
      '',
      '** Packing',
      '',
      ' - Food',
      '   1. bread',
      '   2. cheese',
      ' - Tent',
      '',
      ' Cairn :: A pile of stones',
      ' Blaze :: A painted mark',
      '',
      ' Item || Weight',
      ' Tent | 2 kg',
      ' Stove | 1 kg',
      '',
      // Muse has five heading levels: a sixth is a fifth.
      '***** Deep',
      '',
      '<src lang="sh">',
      'echo "<x>"',
      '</src>',
      '',
      '<example>',
      'plain *text*',
      '</example>',
      '',
      '<quote>',
      'Leave no trace.<br>',
      '— Trail code',
      '</quote>',
      '',
      '<quote>',
      '**Info**',
      '',
      'Check the forecast',
      '',
      'Watch the sky',
      '</quote>',
      '',
      '[[https://example.com/map.png][The map]]',
      '',
      '----',
      '',
      '[1] Or a tarp.',
      '',
    ].join('\n'),
  );
  // render --format muse writes the same; the registry writes the blocks alone, with no directives.
  assert.equal(writer.format.write(GUIDE), toMuse(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toMuse(GUIDE).split('\n').slice(5).join('\n'));
  assert.equal(toMuse({ blocks: [p(t('one'))] }), 'one\n');
});

test('text holding { } < > and Muse markup stays text, through the one escape', () => {
  const v = (s) => `<verbatim>${s}</verbatim>`;
  const out = toMuse([p(t('{x} <script>alert(1)</script> [[Page]] [2] *b* _u_ =c= a::b ~ | </verbatim> ok')), p(t('#title not a directive')), p(t('; not a comment')), p(t('---- not a rule')), h(2, '* not a <b> heading')]);
  assert.equal(
    out,
    `${v('{')}x${v('}')} ${v('<')}script${v('>')}alert(1)${v('<')}/script${v('>')} ${v('[[')}Page${v(']]')} ${v('[2]')} ${v('*')}b${v('*')} ${v('_')}u${v('_')} ${v('=')}c${v('=')} a${v('::')}b ${v('~')} ${v('|')} ${v('<')}/verbatim${v('>')} ok\n\n` +
      `${v('#')}title not a directive\n\n${v(';')} not a comment\n\n${v('-')}--- not a rule\n\n** ${v('*')} not a ${v('<')}b${v('>')} heading\n`,
  );
  // Outside the <verbatim> holds, no { } < > is left: each is text, never a tag or a note.
  assert.doesNotMatch(out.replace(/<verbatim>[^<]*<\/verbatim>/g, '').replace(/<verbatim><<\/verbatim>/g, ''), /[{}<>]/);
  // A link's words, a table cell and the directives are escaped too; a title is one line.
  assert.equal(toMuse([p(t('a <b>', link('https://example.com/a')))]), `[[https://example.com/a][a ${v('<')}b${v('>')}]]\n`);
  assert.equal(toMuse([{ type: 'table', head: [[t('a|b')]], rows: [[[t('{c}')]]] }]), ` a${v('|')}b\n ${v('{')}c${v('}')}\n`);
  assert.equal(toMuse({ title: 'Two\n<lines>', meta: { lang: 'en"><x' }, blocks: [] }), `#title Two ${v('<')}lines${v('>')}\n#lang enx\n`);
  // A </src> in code would end it: a zero-width space parts its < and /.
  assert.equal(toMuse([{ type: 'code', lang: 'html', value: '</src>' }]), `<src lang="html">\n<${String.fromCharCode(0x200b)}/src>\n</src>\n`);
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toMuse(structuredClone(GUIDE)), toMuse(structuredClone(GUIDE)));
});
