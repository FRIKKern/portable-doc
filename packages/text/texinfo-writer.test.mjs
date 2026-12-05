// toTexinfo writes a doc as a Texinfo manual: a \input texinfo header with @setfilename from the slug
// and @settitle from the title, a @titlepage and the Top node, then a @node with @chapter, @section or
// @subsection for each heading by its depth, an @menu of each node's children, @strong @emph @code
// marks, @uref links, @image, @itemize and @enumerate nested, @table @asis, @multitable with
// @headitem, @example, @quotation for quotes and callouts, @footnote and @sp 1. Doc text goes through
// one escape, so @ { } in it are @@ @{ @} and < > stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toTexinfo } from './texinfo.js';
import { writer } from './writers/texinfo.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  meta: { author: 'A. Ranger' },
  blocks: [
    p(t('Read this first.')),
    h(1, 'Setup'),
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' and '), t('pd go', ['code']), t('; see '), t('the wiki', link('https://example.com/wiki')), t(' and '), t('bad', link('javascript:alert(1)')), t(' twice[1].')),
    h(2, 'Packing'),
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map, folded' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Weights'),
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]]] },
    h(2, 'Cooking'),
    { type: 'code', lang: 'sh', value: 'echo "{x}" @end example\n' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'divider' },
    { type: 'footnote', notes: [{ text: 'Or {more}.' }, { text: 'Never placed' }] },
  ],
};

test('a doc with three heading levels, marks, a link, an image, nested and definition lists, a table, code, a callout, a quote and a footnote writes the expected manual', () => {
  assert.equal(
    toTexinfo(GUIDE),
    [
      '\\input texinfo\n@setfilename field-guide.info\n@documentencoding UTF-8\n@settitle Field guide\n\n@titlepage\n@title Field guide\n@author A. Ranger\n@end titlepage\n\n@node Top\n@top Field guide',
      'Read this first.',
      '@menu\n* Setup::\n@end menu',
      '@node Setup\n@chapter Setup',
      // The note's first marker is its @footnote; an unsafe address is its words.
      'Bring @strong{water}, @emph{cold} and @code{pd go}; see @uref{https://example.com/wiki, the wiki} and bad twice@footnote{Or @{more@}.}.',
      '@menu\n* Packing::\n* Cooking::\n@end menu',
      '@node Packing\n@section Packing',
      '@image{https://example.com/map,,,The map@comma{} folded,.png}',
      '@itemize @bullet\n@item Food\n@enumerate\n@item bread\n@item cheese\n@end enumerate\n@item Tent\n@end itemize',
      '@table @asis\n@item Cairn\nA pile of stones\n@end table',
      '@menu\n* Weights::\n@end menu',
      '@node Weights\n@subsection Weights',
      '@multitable @columnfractions 0.50 0.50\n@headitem Item @tab Weight\n@item Tent @tab 2 kg\n@end multitable',
      '@node Cooking\n@section Cooking',
      // A line of @end example in the code is text: its @ is escaped.
      '@example\n@c sh\necho "@{x@}" @@end example\n@end example',
      '@quotation Warning — Storms\nTurn back early\n@end quotation',
      '@quotation\nLeave no trace.\n@author The ranger\n@end quotation',
      '@sp 1',
      // A note no marker placed stays where the footnote block stands.
      '[2] Never placed',
      '@bye',
    ].join('\n\n') + '\n',
  );
  // render --format texinfo writes the same; the registry writes the blocks alone, with no Top menu.
  assert.equal(writer.format.write(GUIDE), toTexinfo(GUIDE));
  const bare = writer.registry[0].write(GUIDE.blocks).output;
  assert.ok(bare.startsWith('Read this first.\n\n@node Setup\n@chapter Setup\n') && !bare.includes('@node Top') && !bare.includes('@bye'), bare);
  // No title: the manual is still whole, its file named manual.
  assert.equal(toTexinfo({ blocks: [] }), '\\input texinfo\n@setfilename manual.info\n@documentencoding UTF-8\n@settitle Untitled\n\n@titlepage\n@title Untitled\n@end titlepage\n\n@node Top\n@top Untitled\n\n@bye\n');
});

test('a heading past the fourth depth is an unnumbered @subsubheading, and a repeated heading gets its own node name', () => {
  const out = toTexinfo([h(1, 'A'), h(2, 'B'), h(3, 'C'), h(4, 'D'), h(5, 'Deep: one, two.'), h(1, 'A')], { body: true });
  assert.equal(out, '@node A\n@chapter A\n\n@menu\n* B::\n@end menu\n\n@node B\n@section B\n\n@menu\n* C::\n@end menu\n\n@node C\n@subsection C\n\n@menu\n* D::\n@end menu\n\n@node D\n@subsubsection D\n\n@subsubheading Deep: one, two.\n\n@node A 2\n@chapter A\n');
  // A node name drops what Texinfo reads in one: , : . ( ) @ { }.
  assert.match(toTexinfo([h(2, 'Why (and how): x, y.')], { body: true }), /^@node Why and how x y\n@chapter Why \(and how\): x, y\.\n$/);
});

test('text holding @ { } < > writes @@ @{ @} and keeps < > as text, through the one escape', () => {
  const out = toTexinfo([p(t('@bye {x} <script>alert(1)</script> @end quotation')), h(2, 'a <b> {c} @d'), p(t('x}, y', link('https://example.com/a{b}')))], { body: true });
  assert.equal(
    out,
    '@@bye @{x@} <script>alert(1)</script> @@end quotation\n\n@node a <b> c d\n@chapter a <b> @{c@} @@d\n\n@uref{https://example.com/a@{b@}, x@}@comma{} y}\n',
  );
  // Every @ in the output opens a command this writer wrote, or is an escape: no doc text is a command.
  for (const m of out.matchAll(/@([a-z]+)/g)) assert.ok(['node', 'chapter', 'uref', 'comma'].includes(m[1]) || out[m.index - 1] === '@', m[0]);
  assert.ok(out.includes('<script>') && out.includes('<b>'), '< > stay text');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toTexinfo(structuredClone(GUIDE)), toTexinfo(structuredClone(GUIDE)));
});
