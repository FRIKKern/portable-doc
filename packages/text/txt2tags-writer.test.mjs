// toTxt2tags writes a doc as txt2tags markup (.t2t): three header lines, = headings with [anchor],
// **bold** //italic// __underline__ --strike-- ``mono``, [words address] links, [src] images, - + and :
// lists closed by an empty item, || and | table rows, ``` code areas, tab-indented quotes and callouts
// and 20 dashes for a divider. Doc text goes through one escape, so txt2tags marks in it (and { } < >)
// stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keeps, toTxt2tags, writer } from './writers/txt2tags.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
// The blocks alone, with no header lines, as the registry row writes them.
const bare = (blocks) => toTxt2tags(blocks, { body: true });
const h = (level, text, id) => ({ type: 'heading', level, content: [t(text)], ...(id ? { id } : {}) });

const GUIDE = {
  title: 'Field guide',
  meta: { author: 'The rangers', date: '2026-12-06' },
  blocks: [
    h(1, 'Setup', 'setup'),
    p(t('Bring '), t('water', ['strong']), t(', '), t('cold', ['em']), t(', '), t('dry', ['underline']), t(', '), t('old', ['strike']), t(' and '), t('pd go', ['code']), t('; see '), t('the trail', [{ type: 'link', href: 'https://example.com/trail' }]), t('.')),
    { type: 'image', src: 'maps/ridge.png', alt: 'The ridge' },
    h(2, 'Packing'),
    { type: 'list', items: [{ content: [t('Food')], children: [{ type: 'list', ordered: true, items: [[t('bread')], [t('cheese')]] }] }, [t('Tent')]] },
    { type: 'list', ordered: true, items: [[t('Pack')], [t('Walk')]] },
    { type: 'list', items: [{ content: [t('Cairn', ['strong'])], children: [p(t('A pile of stones'))] }] },
    h(3, 'Weights'),
    { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('Tent')], [t('2 kg')]], [[t('Stove')], [t('1 kg')]]] },
    { type: 'code', lang: 'sh', value: 'echo "{x}"\n```\n' },
    { type: 'blockquote', content: [t('Leave no trace.')], cite: 'The ranger' },
    { type: 'callout', tone: 'info', title: 'Maps', content: [t('Carry two')] },
    { type: 'divider' },
  ],
};

const EXPECTED = `Field guide
The rangers
2026-12-06

= Setup =[setup]

Bring **water**, //cold//, __dry__, --old-- and \`\`pd go\`\`; see [the trail https://example.com/trail].

[maps/ridge.png]

The ridge

== Packing ==

- Food
  + bread
  + cheese
- Tent
-

+ Pack
+ Walk
+

: Cairn
A pile of stones
:

=== Weights ===

|| Item | Weight |
| Tent | 2 kg |
| Stove | 1 kg |

\`\`\`
echo "{x}"
 \`\`\`
\`\`\`

\tLeave no trace.
\t— The ranger

\t**Info — Maps**
\tCarry two

--------------------
`;

test('a doc with meta, headings with an anchor, every mark, a link, an image, each list kind, a table, code, a quote, a callout and a divider writes the expected .t2t', () => {
  assert.equal(toTxt2tags(GUIDE), EXPECTED);
  // The same twice: no state is carried from one call to the next.
  assert.equal(toTxt2tags(GUIDE), EXPECTED);
  assert.equal(writer.format.write(GUIDE), EXPECTED);
});

test('{ } < > and txt2tags marks in doc text stay text: each run of marks inside "" raw marks, in every place doc text goes', () => {
  const odd = "a {b} <c> **d** //e// [f] | ''g'' %%h";
  const escaped = `a {b} <c> ""**""d""**"" ""//""e""//"" ""[""f""]"" ""|"" ""''""g""''"" ""%%""h`;
  const out = toTxt2tags({
    title: odd,
    meta: { author: odd },
    blocks: [h(1, odd), p(t(odd)), p(t(odd, ['strong'])), p(t(odd, [{ type: 'link', href: 'https://example.com/x' }])), { type: 'callout', tone: 'info', title: odd, content: [t(odd)] }, { type: 'image', src: 'a.png', alt: odd }, { type: 'table', head: [[t(odd)]], rows: [[[t(odd)]]] }],
  });
  const lines = out.split('\n');
  assert.equal(lines[0], escaped);
  assert.equal(lines[1], escaped);
  for (const place of [`= ${escaped} =`, `\n${escaped}\n`, `**${escaped}**`, `[${escaped} https://example.com/x]`, `\t**Info — ${escaped}**`, `|| ${escaped} |\n| ${escaped} |`]) {
    assert.ok(out.includes(place), `${place}\n---\n${out}`);
  }
  // { } < > are never marks here: they stay as written, and no '' tagged run (passed to the target as is) is left bare.
  assert.ok(out.includes('a {b} <c>'), out);
  assert.doesNotMatch(out.replace(/""''""/g, ''), /''/);
  // A line that would open a title, a list, a comment or a table row stays a line of words.
  assert.equal(bare([p(t('- not a list')), p(t('+ not a step')), p(t(': not a term')), p(t('% not a comment')), p(t('= not a title ='))]), '""-"" not a list\n\n""+"" not a step\n\n"":"" not a term\n\n""%"" not a comment\n\n""="" not a title =\n');
  // An address in text stays whole, so its doubled dashes and slashes are not read as marks.
  assert.equal(bare([p(t('See https://example.com/a--b//c here'))]), 'See ""https://example.com/a--b//c"" here\n');
});

test('the registry row writes the body without the header; with no title the first line is empty; keeps hold this one writer; empty blocks write nothing', () => {
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.ok(output.startsWith('= Setup =[setup]\n'), output);
  assert.equal(toTxt2tags({ blocks: [p(t('Hello'))] }), '\nHello\n');
  assert.deepEqual(Object.keys(keeps), ['txt2tags']);
  assert.equal(writer.format.name, 'txt2tags');
  assert.equal(writer.format.ending, 't2t');
  assert.equal(bare([{ type: 'heading', level: 2, content: [] }, { type: 'list', items: [] }, { type: 'code', value: '' }]), '');
  // Levels past five stay at =====; a heading inside an item is its words in bold; an id that is no anchor name is left off.
  assert.equal(bare([h(6, 'Deep', 'a b')]), '===== Deep =====\n');
  assert.equal(bare([{ type: 'list', items: [{ content: [t('One')], children: [h(2, 'Inner')] }] }]), '- One\n  **Inner**\n-\n');
});
