import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

// toMarkdown's style options: the markers, heading form, fence and numbering a repo's Markdown linter asks for.
const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const DOC = [
  { type: 'heading', level: 1, content: [t('Install '), t('fast', 'em')] },
  { type: 'paragraph', content: [t('Some '), t('bold', 'strong'), t(' and '), t('slanted', 'em'), t(' words, un'), t('believ', 'em'), t('able, '), t('half', 'em'), t('way, a snake_case name, a _ and a * alone, '), t('both', 'strong', 'em'), t('.')] },
  { type: 'heading', level: 2, content: [t('1. Setup')] },
  { type: 'list', items: [{ content: [t('one')] }, { content: [t('two')], children: [{ type: 'list', items: [{ content: [t('inner')] }] }] }] },
  { type: 'list', items: [{ content: [t('second list')] }] },
  { type: 'heading', level: 3, content: [t('Deeper')] },
  { type: 'list', ordered: true, items: [{ content: [t('first')] }, { content: [t('second')] }, { content: [t('third')] }] },
  { type: 'list', ordered: true, start: 4, items: [{ content: [t('fourth')] }, { content: [t('fifth')] }] },
  { type: 'code', lang: 'md', value: '```\nticks\n```\n~~~\ntildes\n~~~~\n' },
  { type: 'code', lang: 'js', value: 'let a = 1;' },
  { type: 'list', task: true, items: [{ content: [t('done')], checked: true }, { content: [t('todo')] }] },
  { type: 'quote', content: [t('A '), t('quoted', 'em'), t(' line.')] },
];

// What toMarkdown wrote for DOC before it took style options, byte for byte.
const BEFORE = `# Install *fast*

Some **bold** and *slanted* words, un*believ*able, *half*way, a snake_case name, a \\_ and a \\* alone, ***both***.

## 1. Setup

- one
- two
  - inner

* second list

### Deeper

1. first
2. second
3. third

4) fourth
5) fifth

\`\`\`\`md
\`\`\`
ticks
\`\`\`
~~~
tildes
~~~~
\`\`\`\`

\`\`\`js
let a = 1;
\`\`\`

- [x] done
- [ ] todo

> A *quoted* line.
`;

const STYLES = { bullet: ['-', '*', '+'], emphasis: ['*', '_'], strong: ['**', '__'], headingStyle: ['atx', 'setext'], fence: ['```', '~~~'], orderedNumbering: ['increment', 'one'] };
const DEFAULTS = Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, v[0]]));
const lines = (md) => md.split('\n');

test('defaults are byte-identical to the Markdown before style options', () => {
  assert.equal(toMarkdown(DOC), BEFORE);
  assert.equal(toMarkdown(DOC, DEFAULTS), BEFORE);
});

test('bullet * and emphasis _ write those markers; a mark touching a letter keeps *', () => {
  const md = toMarkdown(DOC, { bullet: '*', emphasis: '_' });
  assert.ok(lines(md).includes('* one'));
  assert.ok(lines(md).includes('  * inner'));
  // The next list switches marker so the two stay apart.
  assert.ok(lines(md).includes('- second list'));
  assert.match(md, /^# Install _fast_$/m);
  assert.match(md, / _slanted_ /);
  assert.match(md, /un\*believ\*able/);
  assert.match(md, / \*half\*way/);
  assert.match(md, /^> A _quoted_ line\.$/m);
  assert.ok(lines(toMarkdown(DOC, { bullet: '+' })).includes('+ two'));
});

test('strong __ writes __; with * emphasis, emphasis opens first', () => {
  const md = toMarkdown(DOC, { strong: '__' });
  assert.match(md, / __bold__ /);
  assert.match(md, / \*__both__\*\./);
  assert.match(toMarkdown(DOC, { strong: '__', emphasis: '_' }), / ___both___\./);
});

test('setext writes === under level 1 and --- under level 2; level 3 stays #', () => {
  const md = lines(toMarkdown(DOC, { headingStyle: 'setext' }));
  assert.deepEqual(md.slice(0, 2), ['Install *fast*', '==============']);
  const at = md.indexOf('1\\. Setup');
  assert.equal(md[at + 1], '---------');
  assert.ok(md.includes('### Deeper'));
});

test('fence ~~~ is used, and lengthened when the code holds ~~~', () => {
  const md = lines(toMarkdown(DOC, { fence: '~~~' }));
  assert.ok(md.includes('~~~~~md'));
  assert.equal(md.filter((l) => l === '~~~~~').length, 1);
  assert.ok(md.includes('~~~js'));
  assert.ok(!md.some((l) => l.startsWith('```js')));
});

test('orderedNumbering one writes 1. for every item; a list from 4 writes 4.', () => {
  const md = lines(toMarkdown(DOC, { orderedNumbering: 'one' }));
  assert.ok(['1. first', '1. second', '1. third'].every((l) => md.includes(l)));
  assert.ok(['4) fourth', '4) fifth'].every((l) => md.includes(l)));
});

test('every option combination imports back to the same blocks', () => {
  let combos = [{}];
  for (const [k, vs] of Object.entries(STYLES)) combos = combos.flatMap((c) => vs.map((v) => ({ ...c, [k]: v })));
  assert.equal(combos.length, 96);
  const want = fromMarkdown(BEFORE);
  for (const c of combos) assert.deepEqual(fromMarkdown(toMarkdown(DOC, c)), want, JSON.stringify(c));
});

test('a value not among the choices is a TypeError; round-trip mode refuses all but the defaults', () => {
  assert.throws(() => toMarkdown(DOC, { bullet: '#' }), { name: 'TypeError', message: "toMarkdown: bullet must be '-', '*' or '+'" });
  assert.throws(() => toMarkdown(DOC, { headingStyle: 'Setext' }), TypeError);
  assert.throws(() => toMarkdown(DOC, { mode: 'round-trip', fence: '~~~' }), { message: "toMarkdown: round-trip mode cannot take fence: '~~~'" });
  assert.equal(toMarkdown(DOC, { mode: 'round-trip', ...DEFAULTS }).markdown, toMarkdown(DOC, { mode: 'round-trip' }).markdown);
});
