// toXWiki writes a doc as XWiki 2.1 syntax: = headings =, ** // __ -- ## ^^ ,, marks, [[words>>url]],
// [[words>>slug]] and [[words>>||anchor="id"]] links, [[image:src||alt="alt"]], * and 1. lists nested by
// repeat, ; term and : words, |= and | tables, {{code}}, > quotes, {{warning}} and {{info}} callouts, {{toc/}}
// and ----. Doc text goes through one escape, a ~ before each character XWiki reads as markup, so
// {{groovy}}, { } < > and XWiki's marks in it stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromXWiki } from './xwiki-import.js';
import { toXWiki, writer } from './writers/xwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];

const GUIDE = {
  title: 'Field guide',
  blocks: [
    { type: 'toc' },
    { type: 'heading', level: 2, content: [t('Setup')] },
    p(t('Bring '), t('water', ['bold']), t(', '), t('cold', ['italic']), t(', '), t('wet', ['underline']), t(', '), t('old', ['strike']), t(', '), t('rake', ['code']), t(', x'), t('2', ['sup']), t(' and H'), t('2', ['sub']), t('O; see '), t('the trail', link('./trail.json')), t(', '), t('the wiki', link('https://example.com/wiki')), t(', '), t('setup', link('#setup')), t(' and '), t('bad', link('javascript:alert(1)')), t('.')),
    { type: 'heading', level: 6, content: [t('Packing')] },
    { type: 'image', src: 'https://example.com/map.png', alt: 'The map' },
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [{ content: [t('bread')], children: [{ type: 'list', items: [[t('rye')]] }] }, [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['bold'])], children: [p(t('A pile of stones'))] }, { content: [t('Blaze', ['bold'])], children: [p(t('A painted mark'))] }] },
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'ruby', value: 'puts "{x}"\n\nexit\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'warning', title: 'Bears', content: [t('Hang your food')] },
    { type: 'callout', tone: 'tip', content: [t('Start at dawn')] },
    { type: 'divider' },
  ],
};

test('a doc with headings, every mark, each link kind, an image, nested and term lists, a table, code, a quote, a warning and a tip, a contents block and a divider writes the expected XWiki', () => {
  const out = toXWiki(GUIDE);
  assert.equal(
    out,
    [
      '= Field guide =',
      '{{toc/}}',
      '== Setup ==',
      // An address safeUrl refuses is its words alone.
      'Bring **water**, //cold//, __wet__, --old--, ##rake##, x^^2^^ and H,,2,,O; see [[the trail>>trail]], [[the wiki>>https://example.com/wiki]], [[setup>>||anchor="setup"]] and bad.',
      '====== Packing ======',
      '[[image:https://example.com/map.png||alt="The map"]]',
      '* Food\n*1. bread\n*1* rye\n*1. cheese\n* Tent',
      '; Cairn\n: A pile of stones\n; Blaze\n: A painted mark',
      '|= Item |= Weight\n| Tent | 2 kg\n| Stove | 1 kg',
      '{{code language="ruby"}}\nputs "{x}"\n\nexit\n{{/code}}',
      '> Leave no trace.\n> — The ranger',
      '{{warning}}\n**Warning — Bears**\n\nHang your food\n{{/warning}}',
      // A tip is an info box; its label still says the tone.
      '{{info}}\n**Success**\n\nStart at dawn\n{{/info}}',
      '----',
    ].join('\n\n') + '\n',
  );
  // render --format xwiki writes the same; the registry writes the blocks, with no title.
  assert.equal(writer.format.write(GUIDE), out);
  assert.equal(writer.registry[0].write(GUIDE.blocks).output, out.split('\n\n').slice(1).join('\n\n'));
  // The XWiki reader takes the title, contents, headings, marks, links, image, lists, table, code, callouts and divider back.
  const { doc } = fromXWiki(out);
  assert.equal(doc.title, 'Field guide');
  const back = doc.blocks;
  assert.deepEqual(back.map((b) => b.type), ['toc', 'heading', 'paragraph', 'heading', 'image', 'list', 'paragraph', 'table', 'code', 'blockquote', 'callout', 'callout', 'divider']);
  assert.deepEqual(back.filter((b) => b.type === 'heading').map((b) => b.level), [2, 6]);
  assert.deepEqual(back[2].content.filter((n) => n.type !== 'text').map((n) => n.type), ['strong', 'em', 'underline', 'strikethrough', 'code', 'link', 'link', 'link']);
  assert.deepEqual(back[2].content.filter((n) => n.type === 'link').map((n) => n.href), ['./trail.json', 'https://example.com/wiki', '#setup']);
  assert.deepEqual(back[2].content.filter((n) => n.marks).map((n) => n.marks), [['sup'], ['sub']]);
  assert.deepEqual(back[4], { type: 'image', src: 'https://example.com/map.png', alt: 'The map' });
  assert.equal(back[5].items[0].children[0].ordered, true);
  assert.equal(back[5].items[0].children[0].items[0].children[0].ordered, false);
  assert.deepEqual(back[8], { type: 'code', value: 'puts "{x}"\n\nexit', lang: 'ruby' });
  assert.deepEqual(back.filter((b) => b.type === 'callout').map((b) => b.tone), ['warning', 'info']);
});

test('doc text holding {{groovy}} stays escaped text, and never opens a macro', () => {
  const out = toXWiki([p(t('{{groovy}}println "hi"{{/groovy}} and {{html}}<b>x</b>{{/html}}'))]);
  assert.equal(out, '~{~{groovy~}~}println "hi"~{~{/groovy~}~} and ~{~{html~}~}~<b~>x~</b~>~{~{/html~}~}\n');
  assert.ok(!/(?<!~)[{}]/.test(out), 'no { or } stands unescaped');
  const { doc, notices } = fromXWiki(out);
  assert.deepEqual(doc.blocks, [p(t('{{groovy}}println "hi"{{/groovy}} and {{html}}<b>x</b>{{/html}}'))]);
  assert.deepEqual(notices, []);
});

test('text holding { } < > and XWiki marks stays text, through the one escape', () => {
  const words = '{x} <script>alert(1)</script> a**b //c// __d-- ##e## ^^f,, ~g [[h]] i|j \\\\ (% k %) https://example.com/a?q=1';
  const out = toXWiki([p(t(words)), p(t('= not a heading')), p(t('* not an item')), p(t('1. not a step')), p(t('; not a term')), p(t('----')), { type: 'heading', level: 1, content: [t('a <b> {c} =')] }]);
  assert.equal(
    out,
    [
      '~{x~} ~<script~>alert(1)~</script~> a~*~*b ~/~/c~/~/ ~_~_d~-~- ~#~#e~#~# ~^~^f~,~, ~~g ~[~[h~]~] i~|j ~\\~\\ ~(% k ~%) https://example.com/a?q=1',
      '~= not a heading',
      '~* not an item',
      '~1. not a step',
      '~; not a term',
      '~-~-~-~-',
      '= a ~<b~> ~{c~} ~= =',
    ].join('\n\n') + '\n',
  );
  // Read back, each is the text it was; the address in the words is a link to itself.
  const back = fromXWiki(out).doc.blocks;
  const text = (b) => b.content.map((n) => (n.type === 'link' ? n.children.map((k) => k.value).join('') : n.value)).join('');
  assert.deepEqual(back.map(text), [words, '= not a heading', '* not an item', '1. not a step', '; not a term', '----', 'a <b> {c} =']);
  // Code is written as written inside {{code}}; code holding {{/code}} is escaped text instead.
  assert.equal(toXWiki([{ type: 'code', value: '<script>{x}</script>' }]), '{{code}}\n<script>{x}</script>\n{{/code}}\n');
  assert.equal(toXWiki([{ type: 'code', value: 'a {{/code}}\n= b' }]), 'a ~{~{/code~}~}\\\\\n~= b\n');
  // Inline code holding markup is verbatim; image alt text and anchor ids are quoted parameters.
  assert.equal(toXWiki([p(t('a**b', ['code']))]), '{{{a**b}}}\n');
  assert.equal(toXWiki([{ type: 'image', src: './a b.png', alt: 'say "hi"' }]), '[[image:a%20b.png||alt="say \\"hi\\""]]\n');
});

test('the same doc writes the same bytes twice', () => {
  assert.equal(toXWiki(GUIDE), toXWiki(structuredClone(GUIDE)));
  assert.equal(toXWiki([]), '');
});
