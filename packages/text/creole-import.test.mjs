// SPDX-License-Identifier: Apache-2.0
// fromCreole: a WikiCreole 1.0 page reads as a doc, every shared case toCreole writes reads back with its
// words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { toCreole } from './creole.js';
import { fromCreole } from './creole-import.js';
import { format } from './formats/creole.js';

const t = (value) => ({ type: 'text', value });
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = `= Field guide

== Set up ==

**Bold //and italic http://example.com/a// done** and [[https://example.com/b|the site]], [[Camp Site]].
Line one\\\\ line two ~** stays ~~ and {{{x**y}}} too.

{{./img/map.png|The map}}

* one
** two
*# three
# first

|= Name |= Count |
| beans | [[Pack|4]] |

{{{
first();
 }}}
}}}

----

__under__ ^^up^^ ,,down,, ##mono## <<TableOfContents>> <<TableOfContents depth=2>>
`;

test('a Creole page reads as a title, headings, marks, links, an image, nested lists, a table, code and a divider', () => {
  const { doc, notices } = fromCreole(PAGE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'image', 'list', 'list', 'table', 'code', 'divider', 'paragraph']);
  const [heading, para, image, bullets, numbers, table, code, , marks] = doc.blocks;
  assert.deepEqual(heading, { type: 'heading', level: 2, content: [t('Set up')] });
  assert.deepEqual(para.content[0], { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic '), { type: 'link', href: 'http://example.com/a', children: [t('http://example.com/a')] }] }, t(' done')] });
  assert.deepEqual(para.content.slice(1, 5), [
    t(' and '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t(', '),
    { type: 'link', href: './Camp%20Site.json', children: [t('Camp Site')] },
  ]);
  assert.deepEqual(para.content.slice(5), [t('. Line one\nline two ** stays ~ and '), { type: 'code', value: 'x**y' }, t(' too.')]);
  assert.deepEqual(image, { type: 'image', src: './img/map.png', alt: 'The map' });
  assert.deepEqual(bullets.items[0].content, [t('one')]);
  assert.deepEqual(bullets.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(numbers, { type: 'list', ordered: true, items: [[t('first')]] });
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [{ type: 'link', href: './Pack.json', children: [t('4')] }]]] });
  assert.deepEqual(code, { type: 'code', value: 'first();\n}}}' });
  assert.deepEqual(marks.content.filter((n) => n.type !== 'text' || n.marks), [
    { type: 'underline', children: [t('under')] },
    { type: 'text', value: 'up', marks: ['sup'] },
    { type: 'text', value: 'down', marks: ['sub'] },
    { type: 'code', value: 'mono' },
  ]);
  assert.ok(plainOf(marks).endsWith('TableOfContents TableOfContents depth=2'), 'a plugin keeps its words');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count, n.line]), [['markup_kept_as_text', 'creole', 'TableOfContents', 2, 25]]);
});
const plainOf = (b) => strings(b.content).join('');

test('an unsafe address, or a page or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromCreole('[[javascript:alert(1)|bad]] [[../secret|up]] {{../x.png|out}} {{/etc/x.png|root}} {{javascript:x.png|js}}\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(plainOf(doc.blocks[0]), 'bad up out root js');
});

test('words ending in ~ keep their mark, link or code: ~~ before a closer is an escaped ~, not an escaped closer', () => {
  const para = (content) => fromCreole(toCreole({ blocks: [{ type: 'paragraph', content }] })).doc.blocks;
  const one = (value, marks) => para([{ type: 'text', value, marks }]);
  assert.deepEqual(one('a~', ['italic']), [{ type: 'paragraph', content: [{ type: 'em', children: [t('a~')] }] }]);
  assert.deepEqual(one('x~~', ['bold']), [{ type: 'paragraph', content: [{ type: 'strong', children: [t('x~~')] }] }]);
  assert.deepEqual(one('a~', ['sup']), [{ type: 'paragraph', content: [{ type: 'text', value: 'a~', marks: ['sup'] }] }]);
  assert.deepEqual(one('go ~', [{ type: 'link', attrs: { href: 'https://example.com/' } }]), [{ type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/', children: [t('go ~')] }] }]);
  // {{{ }}} holds its words as written: a ~ there escapes nothing.
  assert.deepEqual(one('a~', ['code']), [{ type: 'paragraph', content: [{ type: 'code', value: 'a~' }] }]);
  // An odd run still escapes the closer.
  assert.deepEqual(fromCreole('//a~~~// b').doc.blocks, [{ type: 'paragraph', content: [t('//a~// b')] }]);
});

test("a heading's closing = run goes after an even ~ run, and keeps one = after an odd one, which escapes it", () => {
  const heading = (s) => fromCreole(`p\n\n${s}\n`).doc.blocks[1];
  for (const [creole, words] of [['= a~=', 'a='], ['= a~~=', 'a~'], ['= a~~~=', 'a~='], ['= a~~~~=', 'a~~'], ['== a~~===', 'a~'], ['== a~===', 'a='], ['= ~~=', '~'], ['= ~=', '='], ['= a~~ =', 'a~'], ['= a~~', 'a~']]) {
    assert.deepEqual(heading(creole)?.content, [t(words)], creole);
  }
  // Every one of them as toCreole writes it reads back with its words.
  for (const words of ['a~', 'a~~', 'a=', 'a~=', '~', '=', 'a~==']) {
    assert.deepEqual(fromCreole(toCreole({ blocks: [{ type: 'paragraph', content: [t('p')] }, { type: 'heading', level: 2, content: [t(words)] }] })).doc.blocks[1].content, [t(words)], words);
  }
});

test("words ending in : keep their italics, before or inside them, and an address's // is still never italic", () => {
  const para = (content) => fromCreole(toCreole({ blocks: [{ type: 'paragraph', content }] })).doc.blocks[0].content;
  assert.deepEqual(para([{ type: 'text', value: 'Note:', marks: ['italic'] }, t(' then')]), [{ type: 'em', children: [t('Note:')] }, t(' then')]);
  assert.deepEqual(para([t('see:'), { type: 'text', value: 'this', marks: ['italic'] }]), [t('see:'), { type: 'em', children: [t('this')] }]);
  assert.deepEqual(fromCreole('a //b~:// c\n').doc.blocks[0].content, [t('a '), { type: 'em', children: [t('b:')] }, t(' c')]);
  // An even ~ run is an escaped ~, so the : and the // after it stay an address's.
  assert.deepEqual(fromCreole('//a~~:// b\n').doc.blocks[0].content, [t('//a~:// b')]);
  assert.deepEqual(fromCreole('//go to http://x.io// now\n').doc.blocks[0].content, [{ type: 'em', children: [t('go to '), { type: 'link', href: 'http://x.io', children: [t('http://x.io')] }] }, t(' now')]);
});

test('a table cell ends a [[ ]], {{ }} or << >> where a paragraph does: an escaped closer keeps it open past a |', () => {
  const cell = (s) => fromCreole(`|${s}|x|\n`).doc.blocks[0].rows[0];
  const para = (s) => fromCreole(`${s}\n`).doc.blocks[0];
  assert.deepEqual(cell('[[a|x~]]|y]]'), [para('[[a|x~]]|y]]').content, [t('x')]]);
  assert.deepEqual(cell('<<p x~>>|y>>'), [para('<<p x~>>|y>>').content, [t('x')]]);
  assert.deepEqual(cell('{{a.png|x~}}|y}}'), [[t('x}}|y')], [t('x')]]);
  // An even ~ run before the closer is an escaped ~: the pair ends there, as in a paragraph.
  assert.deepEqual(cell('[[a|x~~]]|y'), [[{ type: 'link', href: './a.json', children: [t('x~')] }], [t('y')], [t('x')]]);
  // {{{ }}} holds its words as written: a ~ there escapes nothing.
  assert.deepEqual(cell('{{{a~}}}|y'), [[{ type: 'code', value: 'a~' }], [t('y')], [t('x')]]);
  // A {{{ with no }}} is as written, all three {: the {{ in it opens nothing, so the | still parts the cells.
  assert.deepEqual(cell('{{{a~}}|b}}'), [[t('{{{a}}')], [t('b}}')], [t('x')]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'list']);
  assert.deepEqual(format.ends, ['creole']);
});

test('every shared case written by toCreole imports back with every word the Creole holds', async () => {
  let seen = 0;
  for (const { name, blocks } of await fixtureCases()) {
    seen++;
    const out = toCreole({ blocks });
    const written = new Set(wordsIn(out));
    const { doc } = fromCreole(out);
    assert.equal(validate(doc).ok, true, name);
    const back = new Set(wordsIn(strings(doc).join(' ')));
    const lost = [...new Set(wordsIn(strings(blocks).join(' ')))].filter((w) => written.has(w) && !back.has(w));
    assert.deepEqual(lost, [], name);
  }
  assert.ok(seen > 100, 'no shared cases');
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list markers', `* top\n${'*'.repeat(60_000)} word\n${Array.from({ length: 60_000 }, (_, i) => `${'*'.repeat(1 + (i % 100))} word`).join('\n')}`, undefined, 'word'],
    ['100,000 unclosed ** runs', `${'**word '.repeat(50_000)}\n\n${'**word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed {{{ of 1 MB', `{{{\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
    ['an unclosed inline {{{ of 1 MB', `a {{{${' word'.repeat(200_000)}`, { budget: 500_000 }, 'word'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromCreole(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['**a ', '//a ', '[[a ', '{{a ', '{{{a ', '<<a ', '~', 'http:// ', '|[[', '|{{{', '{{{\n', '* **a\n', '~://', '//a~:// ', '|[[~]]', '|<<~>>', '=~', '= a~~=\n']) {
    const { doc } = underBudget(1000, () => fromCreole(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '=======', '*', '#', '|', '|=', '||', '{{{', '}}}', '[[]]', '[[|]]', '{{}}', '{{|}}', '<<>>', '~', '\\\\', '----', '**', '////', 'http://', '[[#]]', '~http://x.com']) {
    assert.equal(validate(fromCreole(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test('a bare address stops before a mark that closes after it, and keeps a mark run that closes nowhere', () => {
  const read = (s) => fromCreole(`${s}\n`).doc.blocks[0].content;
  const url = (href) => ({ type: 'link', href, children: [t(href)] });
  const em = (...children) => ({ type: 'em', children });
  // A mark right after the address is the mark's, never the address's.
  assert.deepEqual(read('http://x.io//em//'), [url('http://x.io'), em(t('em'))]);
  assert.deepEqual(read('http://x.io^^sup^^'), [url('http://x.io'), { type: 'text', value: 'sup', marks: ['sup'] }]);
  assert.deepEqual(read('http://x.io,,sub,,'), [url('http://x.io'), { type: 'text', value: 'sub', marks: ['sub'] }]);
  assert.deepEqual(read('http://x.io__u__'), [url('http://x.io'), { type: 'underline', children: [t('u')] }]);
  assert.deepEqual(read('http://x.io##m##'), [url('http://x.io'), { type: 'code', value: 'm' }]);
  assert.deepEqual(read('http://x.io**bold**'), [url('http://x.io'), { type: 'strong', children: [t('bold')] }]);
  assert.deepEqual(read('http://x.io{{{code}}}'), [url('http://x.io'), { type: 'code', value: 'code' }]);
  assert.deepEqual(read('see http://x.io/a//b// now'), [t('see '), url('http://x.io/a'), em(t('b')), t(' now')]);
  // A mark run with no closer after it, or with nothing between, is the address's.
  assert.deepEqual(read('http://x.io/a//b'), [url('http://x.io/a//b')]);
  assert.deepEqual(read('http://x.io/a__b and c'), [url('http://x.io/a__b'), t(' and c')]);
  assert.deepEqual(read('http://x.io/a,,b, c'), [url('http://x.io/a,,b'), t(', c')]);
  assert.deepEqual(read('http://x.io/a,,b ,,'), [url('http://x.io/a'), { type: 'text', value: 'b', marks: ['sub'] }]);
  assert.deepEqual(read('http://x.io/?u=http://a//b'), [url('http://x.io/?u=http://a//b')]);
  // An italic around an address still closes at its own //; one of punctuation only is its words.
  assert.deepEqual(read('//see http://x.io/a//'), [em(t('see '), url('http://x.io/a'))]);
  assert.deepEqual(read('//https://a.b/c//'), [em(url('https://a.b/c'))]);
  assert.deepEqual(read('http://... //ok//'), [t('http://... '), em(t('ok'))]);
  // The sentence's stop is the sentence's, before a mark too.
  for (const stop of ['.', ',', ':', ';', '!', '?']) {
    assert.deepEqual(read(`http://x.io/a${stop}`), [url('http://x.io/a'), t(stop)], stop);
    assert.deepEqual(read(`http://x.io/a${stop}__b__`), [url('http://x.io/a'), t(stop), { type: 'underline', children: [t('b')] }], stop);
    // A // after the : is an address's, never italic; after any other stop it is.
    if (stop !== ':') assert.deepEqual(read(`http://x.io/a${stop}//b//`), [url('http://x.io/a'), t(stop), em(t('b'))], stop);
  }
  assert.deepEqual(read('http://x.io/a://b//'), [url('http://x.io/a://b//')]);
  // In a link's words an address is its words, marks and all.
  assert.deepEqual(read('[[x|see http://a.b/c//d//]]'), [{ type: 'link', href: './x.json', children: [t('see http://a.b/c'), em(t('d'))] }]);
  assert.deepEqual(read('[[http://a.b/c|http://d.e/f]]'), [{ type: 'link', href: 'http://a.b/c', children: [t('http://d.e/f')] }]);
});

test('an address in text written by toCreole reads back as its link and words, before a mark or holding a mark run', () => {
  const para = (content) => fromCreole(toCreole({ blocks: [{ type: 'paragraph', content }] })).doc.blocks[0].content;
  const marked = (value, mark) => ({ type: 'text', value, marks: [mark] });
  const url = (href) => ({ type: 'link', href, children: [t(href)] });
  const em = (...children) => ({ type: 'em', children });
  const cases = [
    // A mark right after the address: the address is linked whole and the mark kept.
    [[t('see http://x.io'), marked('em', 'italic')], [t('see '), url('http://x.io'), em(t('em'))]],
    [[t('see http://x.io'), marked('u', 'underline')], [t('see '), url('http://x.io'), { type: 'underline', children: [t('u')] }]],
    [[t('see http://x.io'), marked('up', 'sup')], [t('see '), url('http://x.io'), marked('up', 'sup')]],
    [[t('see http://x.io'), marked('down', 'sub')], [t('see '), url('http://x.io'), marked('down', 'sub')]],
    [[t('see http://x.io'), marked('b', 'bold')], [t('see '), url('http://x.io'), { type: 'strong', children: [t('b')] }]],
    [[t('http://x.io/a.'), marked('b', 'italic')], [url('http://x.io/a'), t('.'), em(t('b'))]],
    // An address's / and the italic's // read as // and /: the words and the italic are kept.
    [[t('see http://x.io/'), marked('x', 'italic'), t(':y')], [t('see '), url('http://x.io'), em(t('/x')), t(':y')]],
    // A mark run in the address that closes nowhere stays the address's, linked whole.
    [[t('see http://x.io/a//b ok')], [t('see '), url('http://x.io/a//b'), t(' ok')]],
    [[t('see http://x.io/a//b'), marked('c', 'bold')], [t('see '), url('http://x.io/a//b'), { type: 'strong', children: [t('c')] }]],
    [[t('see http://x.io/a__b ok')], [t('see '), url('http://x.io/a__b'), t(' ok')]],
    // One that would close after it is escaped: the address is linked up to it, the rest its words.
    [[t('see http://x.io/__init__ ok')], [t('see '), url('http://x.io/'), t('__init__ ok')]],
    [[t('see http://x.io/a//b'), marked('c', 'italic')], [t('see '), url('http://x.io/a'), t('//b'), em(t('c'))]],
    [[t('a http://x.io/a//b then '), marked('x', 'italic')], [t('a '), url('http://x.io/a'), t('//b then '), em(t('x'))]],
    [[t('http://x/a//b see:'), marked('a:', 'italic')], [url('http://x/a'), t('//b see:'), em(t('a:'))]],
    [[t('http://x.io/a^^b,,c##d'), marked('e', 'sup')], [url('http://x.io/a'), t('^^b,,c##d'), marked('e', 'sup')]],
  ];
  for (const [content, want] of cases) assert.deepEqual(para(content), want, content.map((n) => n.value).join(''));
});

test('a page of bare addresses beside marks, read at every budget, is a valid doc keeping every word', () => {
  for (const page of ['http://x.io//em//', 'see http://x.io/a//b// now', '//see http://x.io/a//', 'http://x.io__u__ b', '|http://x.io^^s^^|x|', '* http://x.io,,s,, y', '= http://x.io##c## =', 'http://... //ok//']) {
    const words = [...new Set(wordsIn(page))];
    for (let budget = 1; budget < 120; budget++) {
      const r = fromCreole(page, { budget });
      assert.equal(validate(r.doc).ok, true, `${page} at ${budget}`);
      const back = new Set(wordsIn(strings(r.doc).join(' ')));
      assert.deepEqual(words.filter((w) => !back.has(w)), [], `${page} at ${budget}`);
    }
  }
});

test('300 kB of addresses beside marks reads in under 1 s', () => {
  for (const unit of ['http://a//b// ', 'http://a//b', 'http://a__b', 'http://a.//b//', '.http://a//', ' http://a//b//c', 'http://.', 'http://a,,', ' http://x/' + '.'.repeat(40) + '//', '//x http://a/b//', 'http://a^^b^^', ' http://a##', '//http://a//b ']) {
    const { doc } = underBudget(1000, () => fromCreole(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('a mark closes past a {{{ }}}, [[ ]], {{ }} or << >> opened inside it, which inline reads whole', () => {
  const para = (s) => fromCreole(s).doc.blocks[0].content;
  const code = (value) => ({ type: 'code', value });
  const link = (href, ...children) => ({ type: 'link', href, children });
  const cases = [
    ['**see {{{a**b}}}**', [{ type: 'strong', children: [t('see '), code('a**b')] }]],
    ['//{{{x // y}}}// z', [{ type: 'em', children: [code('x // y')] }, t(' z')]],
    ['__{{{a__b}}}}__', [{ type: 'underline', children: [code('a__b}')] }]],
    ['^^{{{a^^b}}}^^', [{ type: 'text', value: 'a^^b', marks: ['sup'] }]],
    ['//[[https://e.co/a//b|w]]//', [{ type: 'em', children: [link('https://e.co/a//b', t('w'))] }]],
    ['**[[https://e.co/a**b|w]]**', [{ type: 'strong', children: [link('https://e.co/a**b', t('w'))] }]],
    ['**<<p**>>>**', [{ type: 'strong', children: [t('p**')] }]],
    // A {{{ or [[ that closes nowhere is as written, and the mark closes at its run after it.
    ['**a {{{ b** c', [{ type: 'strong', children: [t('a {{{ b')] }, t(' c')]],
    ['**a [[ b** c', [{ type: 'strong', children: [t('a [[ b')] }, t(' c')]],
    // No closer past the {{{ }}}: the ** is as written.
    ['**{{{a**b}}}', [t('**'), code('a**b')]],
  ];
  for (const [s, want] of cases) {
    const { doc } = fromCreole(s);
    assert.equal(validate(doc).ok, true, s);
    assert.deepEqual(para(s), want, s);
  }
});

test('a mark round code or a link whose address holds its run reads back as toCreole writes it', () => {
  const docs = [
    [{ type: 'strong', children: [t('see '), { type: 'code', value: 'a**b' }] }],
    [{ type: 'em', children: [{ type: 'code', value: 'x // y' }] }, t(' then '), { type: 'em', children: [t('z')] }],
    [{ type: 'underline', children: [{ type: 'code', value: '__init__' }] }],
    [{ type: 'em', children: [{ type: 'link', href: 'https://e.co/a//b', children: [t('w')] }] }],
    [{ type: 'strong', children: [{ type: 'link', href: 'https://e.co/a**b', children: [t('w')] }, t(' and '), { type: 'code', value: '**' }] }],
  ];
  for (const content of docs) {
    const creole = toCreole({ blocks: [{ type: 'paragraph', content }] });
    const { doc } = fromCreole(creole);
    assert.equal(validate(doc).ok, true, creole);
    assert.deepEqual(doc.blocks, [{ type: 'paragraph', content }], creole);
  }
});

test('300 kB of marks round {{{ }}} and pairs holding their run reads in under 1 s', () => {
  for (const unit of ['**{{{a**b}}} ', '** {{{x}}} ', '**[[a ', '**[[x|y**]] ', '//[[http://a//b|c]] ', '** // __ {{{ [[ << ', '//{{{', '**<<a**>> ', '__{{x__|y}}']) {
    const { doc } = underBudget(1000, () => fromCreole(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('a checklist toCreole writes with ☐ and ☒ reads back as that checklist, nested and ordered too', () => {
  const docs = [
    [{ type: 'list', ordered: false, task: true, items: [{ content: [t('pack')], checked: true }, { content: [t('go')], checked: false }] }],
    [{ type: 'list', ordered: true, task: true, items: [{ content: [t('first')], checked: false }, { content: [], checked: true }] }],
    [{ type: 'list', ordered: false, task: true, items: [{ content: [t('pack')], checked: true, children: [{ type: 'list', ordered: false, task: true, items: [{ content: [t('water')], checked: false }] }] }] }],
    [{ type: 'list', ordered: false, task: true, items: [{ content: [t('tent')], checked: false, children: [{ type: 'list', ordered: true, items: [[t('poles')], [t('pegs')]] }] }] }],
  ];
  for (const blocks of docs) {
    const creole = toCreole({ blocks });
    const { doc } = fromCreole(creole);
    assert.equal(validate(doc).ok, true, creole);
    assert.deepEqual(doc.blocks, blocks, creole);
  }
  // A list with an item that opens with no box is no checklist, and ~☐ is the words ☐.
  assert.deepEqual(fromCreole('* ☐ a\n* b\n\n* ~☐ c\n').doc.blocks, [
    { type: 'list', ordered: false, items: [[t('☐ a')], [t('b')]] },
    { type: 'list', ordered: false, items: [[t('☐ c')]] },
  ]);
  assert.deepEqual(fromCreole('* ☐x\n').doc.blocks, [{ type: 'list', ordered: false, items: [[t('☐x')]] }]);
});

test('300 kB of checklist items, boxed and not, reads in under 1 s', () => {
  for (const unit of ['* ☐ a\n', '* ☒ a\n** ☐ b\n', '* ☐ a\n* b\n', '# ☒\n', '* ☐ **a\n']) {
    const { doc } = underBudget(1000, () => fromCreole(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});
