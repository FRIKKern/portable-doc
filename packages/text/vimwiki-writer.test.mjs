// toVimwiki writes a doc as a VimWiki page: %title, %date and a :tag: line, = headings = with matching
// closers, *bold* _italic_ ~~strike~~ ^sup^ ,,sub,, and `code`, [[links]] to an address, another doc and
// a heading, {{images}}, - and 1. lists nested by indent with [ ] and [X] boxes, term:: definitions,
// | tables with a |---| line, {{{lang code}}}, indented quotes, a callout as one with its label in bold
// and ----. Doc text goes through one escape, so { } < > and VimWiki markup in it stay text; the
// VimWiki reader reads the page back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromVimwiki } from './vimwiki-import.js';
import { toVimwiki, writer } from './writers/vimwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const a = (href, value) => ({ type: 'link', href, children: [t(value)] });

const DOC = {
  title: 'Trip Notes',
  meta: { date: '2026-12-01', tags: ['travel', 'plans'] },
  blocks: [
    h(1, 'Packing'),
    p(t('Bring '), t('water', ['bold']), t(', '), t('maps', ['italic']), t(', '), t('old', ['strike']), t(', '), t('npm i', ['code']), t(', H'), t('2', ['sub']), t('O and m'), t('2', ['sup']), t('.')),
    p(a('https://example.com/a b', 'the site'), t(', '), a('./guide.json', 'the guide'), t(' and '), a('#packing', 'the top')),
    { type: 'image', src: 'map.png', alt: 'The map' },
    h(2, 'Lists'),
    { type: 'list', items: [{ content: [t('Bags')], children: [{ type: 'list', task: true, items: [{ content: [t('Book train')], checked: false }, { content: [t('Pack')], checked: true }] }] }, [t('Food')]] },
    { type: 'list', ordered: true, items: [[t('Wake')], [t('Go')]] },
    { type: 'list', items: [{ content: [t('Pass', ['bold'])], children: [p(t('A ticket for the train'))] }] },
    { type: 'table', head: [[t('Day')], [t('Place')]], rows: [[[t('Mon')], [t('Oslo')]]] },
    { type: 'code', lang: 'sh', value: 'echo hi' },
    { type: 'quote', content: [t('Go far.')], cite: 'A friend' },
    { type: 'callout', tone: 'tip', content: [t('Travel light.')] },
    { type: 'divider' },
  ],
};

test('a doc with meta, headings, every mark, each link kind, an image, lists, a table, code, a quote, a tip callout and a divider writes the expected VimWiki', () => {
  const out = toVimwiki(DOC);
  assert.equal(
    out,
    [
      '%title Trip Notes\n%date 2026-12-01\n:travel:plans:',
      '= Packing =',
      'Bring *water*, _maps_, ~~old~~, `npm i`, H,,2,,O and m^2^.',
      '[[https://example.com/a%20b|the site]], [[guide|the guide]] and [[#packing|the top]]',
      '{{map.png|The map}}',
      '== Lists ==',
      '- Bags\n    - [ ] Book train\n    - [X] Pack\n- Food',
      '1. Wake\n2. Go',
      'Pass:: A ticket for the train',
      '| Day | Place |\n|---|---|\n| Mon | Oslo |',
      '{{{sh\necho hi\n}}}',
      '    Go far.\n    — A friend',
      '    *Success*\n    Travel light.',
      '----',
    ].join('\n\n') + '\n',
  );
  // Output is the same bytes run after run.
  assert.equal(toVimwiki(DOC), out);
  // The VimWiki reader reads it back: the header, the headings, the links, the task boxes, the table's head and the code.
  const { doc } = fromVimwiki(out);
  assert.equal(doc.title, 'Trip Notes');
  assert.deepEqual(doc.meta.tags, ['travel', 'plans']);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((b) => b.level), [1, 2]);
  const links = doc.blocks[2].content.filter((n) => n.type === 'link').map((n) => n.href);
  assert.deepEqual(links, ['https://example.com/a%20b', './guide.json', '#packing']);
  const tasks = doc.blocks.find((b) => b.type === 'list').items[0].children[0];
  assert.deepEqual(tasks.items.map((i) => i.checked), [false, true]);
  assert.deepEqual(doc.blocks.find((b) => b.type === 'table').head, [[t('Day')], [t('Place')]]);
  assert.deepEqual(doc.blocks.find((b) => b.type === 'code'), { type: 'code', value: 'echo hi', lang: 'sh' });
});

test('text holding { } < > and VimWiki markup stays text, a line that would open a block too', () => {
  const out = toVimwiki([
    p(t('Keep {x} <b>y</b> a*b snake_case *no* [[no]] {{no}} ~~no~~ term:: def x^2 `tick` a | b')),
    p(t('= not a heading =')),
    p(t('- not a list')),
    p(t('1. not numbered')),
    { type: 'code', value: 'a\n}}}\nb' },
  ]);
  assert.equal(
    out,
    [
      'Keep {x} `<`b>y`<`/b> a*b snake_case `*`no`*` [\u200b[no]\u200b] {\u200b{no}\u200b} ~\u200b~no~\u200b~ term:\u200b: def x`^`2 {{{`}}}tick{{{`}}} a `|` b',
      '`=` not a heading =',
      '`-` not a list',
      '`1.` not numbered',
      '{{{\na\n}\u200b}}\nb\n}}}',
    ].join('\n\n') + '\n',
  );
  const { doc } = fromVimwiki(out);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'paragraph', 'paragraph', 'paragraph', 'code']);
  // No mark, link or image is read from the doc's own text: only its escapes are code.
  const kinds = doc.blocks.slice(0, 4).flatMap((b) => b.content.map((n) => n.type));
  assert.ok(kinds.every((k) => k === 'text' || k === 'code'), kinds.join(', '));
  assert.equal(doc.blocks[0].content.map((n) => n.value).join(''), 'Keep {x} <b>y</b> a*b snake_case *no* [\u200b[no]\u200b] {\u200b{no}\u200b} ~\u200b~no~\u200b~ term:\u200b: def x^2 `tick` a | b');
  assert.equal(doc.blocks[4].value, 'a\n}\u200b}}\nb');
});

test('the registry writes the blocks alone, and an empty doc writes nothing', () => {
  const [row] = writer.registry;
  assert.equal(row.write(DOC.blocks).output.startsWith('= Packing =\n'), true);
  assert.equal(toVimwiki({ blocks: [] }), '');
  assert.equal(toVimwiki([{ type: 'heading', level: 2, content: [] }]), '');
  assert.equal(writer.format.write(DOC), toVimwiki(DOC));
});
