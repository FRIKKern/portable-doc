// toVimwiki writes a doc as a VimWiki page: %title and :tag: lines, = headings =, *bold* _italic_ ~~strike~~
// `code`, [[url|words]] links ([[slug|words]] for another doc, [[#id|words]] for an anchor), {{src|alt}} images,
// - and 1. lists nested by indent with [ ] and [X] boxes, term:: definition, | tables with |---| under the head,
// {{{lang code}}}, quotes four spaces in, a callout led by its tone in bold, and ----. Doc text goes through one
// escape, so { } < > and VimWiki's marks in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keeps, toVimwiki, writer } from './writers/vimwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  meta: { tags: ['hiking', 'gear list'] },
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('dry socks', ['italic']), t(', '), t('old map', ['strike']), t(' and '), t('npm ci', ['code']), t('; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(', '), t('packing', link('#packing')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', task: true, items: [{ content: [t('buy rye')], checked: false }, { content: [t('pack cheese')], checked: true }] }] }, [t('water')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n}}}\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'tip', title: 'Early', content: [t('Start at dawn')] },
    { type: 'divider' },
  ],
};

test('a doc with meta, headings, every mark, each link kind, an image, nested and task lists, a definition list, a table, code, a quote, a tip callout and a divider writes the expected VimWiki', () => {
  const out = toVimwiki(GUIDE);
  assert.equal(
    out,
    [
      '%title Field guide\n:hiking:gear-list:',
      '== Setup ==',
      // Another doc is its slug, an anchor its #id; an address safeUrl refuses is its words.
      'Bring *water*, _dry socks_, ~~old map~~ and `npm ci`; see [[trail|the trail]], [[https://example.com/wiki|the wiki]], [[#packing|packing]] and bad.',
      '====== Packing ======',
      '{{https://example.com/map.png|The map}}',
      '- Food\n  1. bread\n     - [ ] buy rye\n     - [X] pack cheese\n  2. water\n- Tent',
      'Cairn:: A pile of stones\nBlaze:: A painted mark',
      '| Item | Weight |\n|---|---|\n| Tent | 2 kg |\n| Stove | 1 kg |',
      // A code line that would close the block early gets a space before it.
      '{{{sh\necho "{x}"\n }}}\n}}}',
      '    Leave no trace.\n    — The ranger',
      '    *Success — Early*\n    Start at dawn',
      '----',
    ].join('\n\n') + '\n',
  );
  // render --format vimwiki writes the same; the registry writes the blocks alone, with no %title or tags.
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.format.name, 'vimwiki');
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, out.split('\n\n').slice(1).join('\n\n'));
});

test('text holding { } < > and VimWiki marks stays text, through the one escape', () => {
  const out = toVimwiki([p(t('{{x}} <script>alert(1)</script> a*b_c ~~d~~ `e` [[f]] g::h $i$ x^2 a,,b | \\ y')), p(t('= not a heading')), p(t('- not an item')), p(t('| not a row')), p(t('# not numbered')), p(t('%title not a title')), { type: 'heading', level: 1, content: [t('a <b> {c}')] }]);
  assert.equal(
    out,
    [
      '\\{\\{x\\}\\} \\<script\\>alert(1)\\</script\\> a\\*b\\_c \\~\\~d\\~\\~ \\`e\\` \\[\\[f\\]\\] g\\::h \\$i\\$ x\\^2 a\\,,b \\| \\\\ y',
      '\\= not a heading',
      '\\- not an item',
      '\\| not a row',
      '\\# not numbered',
      '\\%title not a title',
      '= a \\<b\\> \\{c\\} =',
    ].join('\n\n') + '\n',
  );
  for (const ch of ['{', '}', '<', '>', '*', '_', '~', '`', '[', ']', '|']) assert.ok(out.split('\n').every((l) => !new RegExp(`(?<!\\\\)\\${ch}`).test(l)), `${ch} is escaped`);
  // Image alt text and link words go through the same escape; code shows as written.
  assert.equal(toVimwiki([{ type: 'image', src: 'a b.png', alt: 'x|y}}' }]), '{{a%20b.png|x\\|y\\}\\}}}\n');
  assert.equal(toVimwiki([p(t('a ]]b', link('https://example.com/?q=<x>')))]), '[[https://example.com/?q=%3Cx%3E|a \\]\\]b]]\n');
  assert.equal(toVimwiki([{ type: 'code', value: '<script>{x}</script>' }]), '{{{\n<script>{x}</script>\n}}}\n');
});

test('the same doc writes the same bytes twice, and the file declares its own keeps', () => {
  assert.equal(toVimwiki(structuredClone(GUIDE)), toVimwiki(structuredClone(GUIDE)));
  // Steps fall back to plain text's numbered lines, which VimWiki reads as its own numbered list.
  const steps = toVimwiki([{ type: 'steps', steps: [{ title: 'Pack', blocks: [p(t('the tent'))] }] }]);
  assert.match(steps, keeps.VimWiki.steps.form);
  assert.deepEqual(Object.keys(keeps), writer.registry.map((w) => w.name));
  // Empty blocks write nothing.
  assert.equal(toVimwiki([{ type: 'code', lang: '', value: '' }, { type: 'table', head: [], rows: [] }, { type: 'heading', level: 2, content: [] }]), '');
});
