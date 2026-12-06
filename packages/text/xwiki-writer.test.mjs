// toXWiki writes a doc as XWiki 2.1 syntax: = headings = with matching closers, ** // __ -- ## ^^ ,,
// marks, [[words>>url]], [[words>>slug]] and [[words>>||anchor="id"]] links, [[image:src||alt="alt"]]
// images, * and 1. lists nested by repeat, ; and : terms, |= and | tables, {{code}}, > quotes,
// {{warning}} and {{info}} callouts, {{toc/}} and ---- dividers. Doc text goes through one escape, so
// {{groovy}} and { } < > in it stay text and never open a macro.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toXWiki, writer } from './writers/xwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(' '), t('under', ['underline']), t(' '), t('old', ['strike']), t(' '), t('pd go', ['code']), t(', x'), t('2', ['sup']), t(' and H'), t('2', ['sub']), t('O; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(', '), t('packing', link('#packing')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 4, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The "big" map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], { content: [t('cheese')], children: [{ type: 'list', ordered: true, items: [[t('brie')]] }] }] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('=1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{{x}}"\n**not bold**\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back early')] },
    { type: 'callout', tone: 'tip', content: [t('Pack light')] },
    { type: 'toc' },
    { type: 'divider' },
  ],
};

test('a doc with headings, every mark, each link kind, an image, nested and definition lists, a table, code, a quote, two callouts, contents and a divider writes the expected XWiki 2.1', () => {
  assert.equal(
    toXWiki(GUIDE),
    [
      '**Field guide**',
      '== Setup ==',
      'Bring **water**, //cold// __under__ --old-- ##pd go##, x^^2^^ and H,,2,,O; see [[the trail>>trail]], [[the wiki>>https://example.com/wiki]], [[packing>>||anchor="packing"]] and bad.',
      '==== Packing ====',
      '[[image:https://example.com/map.png||alt="The ~"big~" map"]]',
      '* Food\n*1. bread\n*1. cheese\n*11. brie\n* Tent',
      '; Cairn\n: A pile of stones\n; Blaze\n: A painted mark',
      // A cell's own opening = is escaped, as XWiki would read it as a head cell.
      '|=Item|=Weight\n|Tent|2 kg\n|Stove|~=1 kg',
      // Nothing inside {{code}} is read: the source is as written.
      '{{code language="sh"}}\necho "{{x}}"\n**not bold**\n{{/code}}',
      '> Leave no trace.\n> — The ranger',
      '{{warning}}\n**Warning — Storms**\n\nTurn back early\n{{/warning}}',
      // A tip is an info box.
      '{{info}}\n**Success**\n\nPack light\n{{/info}}',
      '{{toc/}}',
      '----',
    ].join('\n\n') + '\n',
  );
  // render --format xwiki and the registry write the same.
  assert.equal(writer.format.write(GUIDE), toXWiki(GUIDE));
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, toXWiki(GUIDE.blocks));
  // A checklist: a one-line block under an item continues its line after \\, any other follows the list so far.
  const tasks = { type: 'list', task: true, items: [{ content: [t('Pack')], checked: true, children: [p(t('Today'))] }, { content: [t('Go')], children: [{ type: 'code', value: 'x' }] }] };
  assert.equal(toXWiki([tasks]), '* ☒ Pack \\\\ Today\n* ☐ Go\n\n{{code}}\nx\n{{/code}}\n');
  // A contents block that lists its entries keeps them as links to their sections.
  assert.equal(toXWiki([{ type: 'toc', numbered: true, items: [{ anchor: 'a', level: 2, text: 'Start' }, { anchor: 'b', level: 3, text: 'More' }] }]), '1. [[Start>>||anchor="a"]]\n11. [[More>>||anchor="b"]]\n');
});

test('doc text holding {{groovy}} or other XWiki markup stays escaped text, through the one escape', () => {
  const out = toXWiki([
    p(t('{{groovy}}println "hi"{{/groovy}} [[x>>y]] ~ \\\\ (% a %) ** // __ -- ## ^^ ,, ==')),
    p(t('1. not a list')),
    p(t('= not a heading')),
    p(t('* not an item')),
    { type: 'heading', level: 2, content: [t('a {{b}}')] },
  ]);
  assert.equal(
    out,
    '~{~{groovy~}~}println "hi"~{~{/groovy~}~} ~[~[x~>~>y~]~] ~~ ~\\~\\ ~(~% a ~%~) ~*~* ~/~/ ~_~_ ~-~- ~#~# ~^~^ ~,~, ~=~=\n\n' +
      '~1. not a list\n\n~= not a heading\n\n~* not an item\n\n== a ~{~{b~}~} ==\n',
  );
  // No {{ is left whole to open a macro.
  assert.ok(!out.replace(/~./g, '').includes('{{'), out);
  // Code holding {{/ could close its macro early: it is escaped text instead.
  assert.equal(toXWiki([{ type: 'code', value: 'a\n{{/code}}\n{{groovy}}x{{/groovy}}' }]), 'a\n~{~{/code~}~}\n~{~{groovy~}~}x~{~{/groovy~}~}\n');
  // A link's words, an image's alt and a doc name are escaped too.
  assert.equal(toXWiki([p(t('a {{b}} ]]', link('https://example.com/"q]]')))]), '[[a ~{~{b~}~} ~]~]>>https://example.com/%22q%5D%5D]]\n');
  assert.equal(toXWiki([{ type: 'image', src: 'https://example.com/a b.png', alt: 'x]] {{y}}' }]), '[[image:https://example.com/a%20b.png||alt="x~]~] ~{~{y~}~}"]]\n');
});

test('text holding { } < > stays text', () => {
  const out = toXWiki([p(t('if (a < b) { c > d }'))]);
  assert.equal(out, 'if (a ~< b) ~{ c ~> d ~}\n');
  // Each of { } < > is written after a ~, which XWiki shows as the character itself.
  for (const ch of ['{', '}', '<', '>']) assert.ok(out.includes(`~${ch}`), ch);
  assert.equal(out.replace(/~(.)/g, '$1'), 'if (a < b) { c > d }\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toXWiki(structuredClone(GUIDE)), toXWiki(structuredClone(GUIDE)));
});
