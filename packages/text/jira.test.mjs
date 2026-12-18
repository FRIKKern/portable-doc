// toJira writes a doc as Jira wiki markup for an issue or a comment: h1. to h6. headings, nested
// * and # lists, (/) and (x) checklists, ||head|| tables, {code:lang} or {noformat}, a callout as
// a panel with its title, !url! images, ---- and the notes as a # list at the end. Every piece of
// the doc's text Jira would read as markup is escaped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromJira, toJira } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const p = (...content) => ({ type: 'paragraph', content });

test('a runbook with two heading levels, a nested list, a checklist, a table, python, a titled warning and an image writes the expected Jira markup', () => {
  const doc = {
    title: 'Release runbook',
    blocks: [
      h(1, 'Deploy'),
      p(t('Run '), t('make ship', ['code']), t(' with '), t('care', ['bold']), t(', see '), t('the docs', [{ type: 'link', attrs: { href: 'https://example.com/docs' } }]), t(' and '), t('setup', [{ type: 'link', attrs: { href: '#setup' } }]), t('.')),
      h(2, 'Steps'),
      { type: 'list', ordered: true, items: [{ content: [t('Build')], children: [{ type: 'list', items: [[t('lint')], [t('test')]] }] }, [t('Ship')]] },
      { type: 'list', task: true, items: [{ content: [t('Back up')], checked: true }, { content: [t('Tell the team')] }] },
      { type: 'table', head: [[t('Env')], [t('Host')]], rows: [[[t('prod')], [t('')]]] },
      { type: 'code', lang: 'py', value: 'print("shipped")\n' },
      { type: 'callout', tone: 'danger', title: 'Back up first', content: [t('Copy the folder')], slots: { body: [{ type: 'list', items: [[t('the photos')]] }] } },
      { type: 'image', src: 'https://example.com/a b.png', alt: 'A chart, by week', width: 300 },
      { type: 'divider' },
      p(t('Tested on Friday[1].')),
      { type: 'footnote', notes: [{ text: 'By the release crew.' }] },
    ],
  };
  assert.equal(
    toJira(doc),
    [
      '*Release runbook*',
      'h1. Deploy',
      'Run {{make ship}} with *care*, see [the docs|https://example.com/docs] and setup.',
      'h2. Steps',
      '# Build\n#* lint\n#* test\n# Ship',
      '* (/) Back up\n* (x) Tell the team',
      '||Env||Host||\n|prod| |',
      '{code:python}\nprint("shipped")\n{code}',
      '{warning:title=Back up first}\nCopy the folder\n\n* the photos\n{warning}',
      '!https://example.com/a%20b.png|alt=A chart&#44; by week, width=300!',
      '----',
      'Tested on Friday\\[1\\].',
      '# By the release crew.',
    ].join('\n\n') + '\n',
  );
});

test('a warning is a {note} panel, an unknown language {noformat}, and code holding {code} a {noformat}', () => {
  assert.equal(toJira([{ type: 'callout', tone: 'warning', content: [t('Mind the gap')] }]), '{note}\nMind the gap\n{note}\n');
  assert.equal(toJira([{ type: 'code', lang: 'brainfuck', value: '+[>+<-]' }]), '{noformat}\n+[>+<-]\n{noformat}\n');
  assert.equal(toJira([{ type: 'code', lang: 'python', value: 'x = "{code}"' }]), '{noformat}\nx = "{code}"\n{noformat}\n');
});

test('text holding *stars*, {braces}, |pipes| and the other markup is escaped, in text, cells, titles and alts', () => {
  const words = '*stars*, {braces} and |pipes| [x|y] _u_ -s- +p+ ^h^ ~b~ !i! a\\b (x) :) ??c?? &amp;';
  const out = toJira([
    p(t(words)),
    p(t('# not a list\nh1. not a heading\nbq. not a quote')),
    { type: 'table', head: [[t('|a|')]], rows: [[[t('*b*')]]] },
    { type: 'callout', tone: 'info', title: 'a|b}c=d', content: [t('x')] },
    { type: 'image', src: 'https://example.com/i.png', alt: 'a!b|c,d' },
  ]);
  const [text, lines, table, callout, image] = out.trimEnd().split('\n\n');
  assert.equal(text, '\\*stars\\*, \\{braces\\} and \\|pipes\\| \\[x\\|y\\] \\_u\\_ \\-s\\- \\+p\\+ \\^h\\^ \\~b\\~ \\!i\\! a&#92;b &#40;x) &#58;) &#63;?c&#63;? &amp;amp;');
  assert.equal(lines, '\\# not a list\n​h1. not a heading\n​bq. not a quote');
  assert.equal(table, '||\\|a\\|||\n|\\*b\\*|');
  assert.equal(callout, '{info:title=a&#124;b&#125;c&#61;d}\nx\n{info}');
  assert.equal(image, '!https://example.com/i.png|alt=a&#33;b&#124;c&#44;d!');
  // A web address in text stays as written, so Jira links it.
  assert.equal(toJira([p(t('see https://example.com/a_b-c now'))]), 'see https://example.com/a_b-c now\n');
});

test('text marked sup or sub is written ^raised^ and ~lowered~, so fromJira reads its mark back', () => {
  const blocks = [
    p(t('E = mc'), t('2', ['sup']), t(', H'), t('2', ['sub']), t('O and the 1'), t('st', ['superscript']), t(' x'), t('i + 1', ['subscript']), t('.')),
    p({ type: 'strong', children: [t('bold '), t('n', ['sup'])] }, t(' and a '), t('^', ['sup']), t(' raised')),
  ];
  const out = toJira(blocks);
  assert.equal(out, 'E = mc^2^, H~2~O and the 1^st^ x~i \\+ 1~.\n\n*bold ^n^* and a ^\\^^ raised\n');
  assert.deepEqual(fromJira(out).doc.blocks, [
    p(t('E = mc'), t('2', ['sup']), t(', H'), t('2', ['sub']), t('O and the 1'), t('st', ['sup']), t(' x'), t('i + 1', ['sub']), t('.')),
    p({ type: 'strong', children: [t('bold '), t('n', ['sup'])] }, t(' and a '), t('^', ['sup']), t(' raised')),
  ]);
  // Inline code keeps its {{ }}: Jira reads a raised run as its plain words, so code is not raised.
  assert.equal(toJira([p(t('x'), t('n', ['code', 'sup']))]), 'x{{n}}\n');
});

test('a 2 MB doc of markup, headings, lists and footnote markers is written in under 1 s of CPU', () => {
  const evil = '*a* {b} |c| [d] _e_ -f- h1. # ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 200) {
    blocks.push(h((i % 6) + 1, `${evil}${i}`), p(t(`${evil.repeat(3)} w${i}[1]`)), { type: 'list', items: [[t(`${evil}${i}`)]] });
  }
  blocks.push({ type: 'footnote', notes: [{ text: evil }] });
  const out = underBudget(1000, () => toJira(blocks));
  assert.equal(out.match(/^h[1-6]\. /gm).length, (blocks.length - 1) / 3);
  assert.ok(!/(?<!\\)[*{}|[\]_]/.test(out.replace(/^(?:h[1-6]\. |\* |# )/gm, '')), 'every markup character of the text is escaped');
});

test('a mark against a word is written with braced markers, {*}, and reads back as that mark', () => {
  const para = (...content) => [{ type: 'paragraph', content }];
  const back = (blocks) => fromJira(toJira(blocks)).doc.blocks[0].content;
  const strong = (value) => ({ type: 'strong', children: [t(value)] });
  assert.equal(toJira(para(t('a'), t('b', ['bold']), t('c'))), 'a{*}b{*}c\n');
  assert.deepEqual(back(para(t('a'), t('b', ['bold']), t('c'))), [t('a'), strong('b'), t('c')]);
  assert.deepEqual(back(para(t('a'), t('b', ['bold']))), [t('a'), strong('b')]);
  assert.deepEqual(back(para(t('b', ['bold']), t('c'))), [strong('b'), t('c')]);
  for (const [mark, type] of [['italic', 'em'], ['strike', 'strike'], ['underline', 'underline']]) {
    assert.deepEqual(back(para(t('a'), t('b', [mark]), t('c'))), [t('a'), { type, children: [t('b')] }, t('c')], mark);
  }
  // Nested: only the outer marker touches the word, and a mark node braces as a marked text run does.
  assert.equal(toJira(para(t('x'), t('y', ['bold', 'italic']), t('z'))), 'x{*}_y_{*}z\n');
  assert.deepEqual(back(para(t('x'), t('y', ['bold', 'italic']), t('z'))), [t('x'), { type: 'strong', children: [{ type: 'em', children: [t('y')] }] }, t('z')]);
  assert.deepEqual(back(para(t('x'), { type: 'strong', children: [t('y')] }, t('z'))), [t('x'), strong('y'), t('z')]);
  // Beside a space or a stop the plain marker stays, and text holding {*} is escaped, so it reads as text.
  assert.equal(toJira(para(t('see '), t('b', ['bold']), t('.'))), 'see *b*.\n');
  assert.deepEqual(back(para(t('a{*}b{*}c'))), [t('a{*}b{*}c')]);
});

test('braced markers on a long line of marked words are written and read in linear time', () => {
  const content = [];
  for (let i = 0; i < 40_000; i++) content.push(t('w'), t('b', [i % 2 ? 'bold' : 'italic']));
  content.push(t('w'));
  const out = underBudget(1000, () => toJira([{ type: 'paragraph', content }]));
  assert.equal(out.match(/\{\*\}/g).length, 40_000);
  const back = underBudget(1000, () => fromJira(out, { budget: 1e9 }));
  assert.equal(back.doc.blocks[0].content.filter((n) => n.type === 'strong').length, 20_000);
});

test('a braced marker that opens or closes no mark keeps its braces as text', () => {
  const words = (jira) => fromJira(jira).doc.blocks[0].content;
  assert.deepEqual(words('a {*} b'), [t('a {*} b')]);
  assert.deepEqual(words('{*}{*}'), [t('{*}{*}')]);
  assert.deepEqual(words('x {_} y {-} z {+}'), [t('x {_} y {-} z {+}')]);
  assert.deepEqual(words('{{{*}}}'), [{ type: 'code', value: '{*}' }]);
});
