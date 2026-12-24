// SPDX-License-Identifier: Apache-2.0
// lint's link-empty: a link to no address, "#", "#!" or javascript:void(0), and one with only zero-width
// characters for words; on by default in every profile, lint --fix unwraps the placeholder ones keeping their
// words, a link with no words (empty, spaces or zero-width) is told only, a link around an image with alt text has words, and MCP lint gives the same.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { RULES, lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';
import { fixEmptyLinks, linkEmptyProblems } from './lint-link-empty.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const link = (href, words) => ({ type: 'link', href, children: words === '' ? [] : [text(words)] });
const ours = (problems) => problems.filter((p) => p.rule === 'link-empty');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** The CLI's lint in a temp git root holding doc.json of `blocks`: { problems, doc } after `args`. */
async function cli(blocks, args = [], config = undefined) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'link-empty-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify({ blocks }));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', ...args], io);
    assert.ok(r.status < 2, r.stderr);
    const doc = JSON.parse(fs.readFileSync('doc.json', 'utf8'));
    return { problems: args.includes('--json') ? ours(JSON.parse(r.stdout)) : null, doc, stdout: r.stdout };
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
}

const placeholders = [
  para(text('See the '), link('', 'tide tables'), text('.')),
  para(text('See the '), link('#', 'harbour map'), text('.')),
  para(text('See the '), link('javascript:void(0)', 'fuel prices'), text('.')),
  para(text('See the '), text('weather', [{ type: 'link', href: '#!' }, 'bold']), text('.')),
];

test('links to "", "#", "javascript:void(0)" and "#!" are flagged, on by default, each once', async () => {
  assert.ok(RULES.includes('link-empty'));
  assert.ok(LINT_FIXABLE.has('link-empty'));
  const { problems } = await cli(placeholders, ['--json']);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/1', '/blocks/2', '/blocks/3']);
  assert.match(problems[0].message, /^the link "tide tables" goes to \(no address\), a placeholder that leads nowhere/);
  assert.match(problems[1].message, /^the link "harbour map" goes to "#", a placeholder/);
  assert.match(problems[2].message, /^the link "fuel prices" goes to "javascript:void\(0\)", a placeholder/);
  // link-self leaves "#" to link-empty: one problem a link, not two.
  assert.deepEqual(lint(structuredClone(placeholders)).map((p) => p.rule), ['link-empty', 'link-empty', 'link-empty', 'link-empty']);
  assert.deepEqual(ours(lint([para(link('javascript: void(0);', 'Fuel'))])).length, 1);
  assert.deepEqual(await cli(placeholders, ['--json'], { lint: { severity: { 'link-empty': 'off' } } }).then((r) => r.problems), []);
});

test('lint --fix unwraps each placeholder link, its words left as plain text with their other marks', async () => {
  const { doc } = await cli(placeholders, ['--fix', '--write']);
  assert.deepEqual(doc.blocks, [
    para(text('See the '), text('tide tables'), text('.')),
    para(text('See the '), text('harbour map'), text('.')),
    para(text('See the '), text('fuel prices'), text('.')),
    para(text('See the '), text('weather', ['bold']), text('.')),
  ]);
  assert.deepEqual(ours(lint(doc.blocks)), []);
  // Run again, nothing more to do.
  const again = structuredClone(doc.blocks);
  assert.deepEqual(fixDoc(again).fixes.filter((f) => f.rule === 'link-empty'), []);
  assert.deepEqual(again, doc.blocks);
});

test('a link with no visible words is flagged and not fixed: zero-width words by link-empty, empty or spaces by link-words; an image with alt has words', async () => {
  const blocks = [
    para(text('Read '), link('https://example.com/tides', '\u200b'), text('.')),
    para(text('Read '), link('#', '\u200b\u2060'), text('.')),
    para(link('https://example.com/harbour', '')),
    para(text('Read '), link('https://example.com/fuel', '   '), text('.')),
    para({ type: 'link', href: 'https://example.com/harbour', children: [text('\u200b'), { type: 'image', src: 'harbour.jpg', alt: 'The harbour at dawn' }] }),
    { type: 'image', src: 'harbour.jpg', alt: 'The harbour at dawn', href: 'https://example.com/harbour' },
  ];
  const problems = ours(lint(structuredClone(blocks)));
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/1']);
  assert.match(problems[0].message, /^the link to https:\/\/example\.com\/tides has only invisible characters for words, so there is nothing to click/);
  assert.match(problems[1].message, /^the link goes to "#", a placeholder/);
  assert.deepEqual(lint(structuredClone(blocks)).filter((p) => p.rule === 'link-words').map((p) => p.path), ['/blocks/2', '/blocks/3']);
  const fixed = structuredClone(blocks);
  assert.deepEqual(fixDoc(fixed).fixes.filter((f) => f.rule === 'link-empty'), []);
  assert.deepEqual(fixed, blocks);
});

test('a card\'s own href "#" is told and left; a placeholder around an image with alt is unwrapped to the image', () => {
  const image = { type: 'image', src: 'harbour.jpg', alt: 'The harbour at dawn' };
  const blocks = [{ type: 'card', title: 'Harbour', href: '#' }, para({ type: 'link', href: '#', children: [image] })];
  assert.deepEqual(ours(lint(structuredClone(blocks))).map((p) => [p.path, p.message.slice(0, 30)]), [['/blocks/0', 'the card block\'s link goes to '], ['/blocks/1', 'the link goes to "#", a placeh']]);
  const fixed = structuredClone(blocks);
  assert.deepEqual(fixDoc(fixed).fixes.filter((f) => f.rule === 'link-empty'), [{ rule: 'link-empty', path: '/blocks/1', message: 'link to # -> plain text' }]);
  assert.deepEqual(fixed, [blocks[0], para(image)]);
});

test('MCP lint gives the CLI\'s rows, and its fix unwraps the same links', async () => {
  const fromCli = (await cli(placeholders, ['--json'])).problems;
  const reply = await callTool({}, 'lint', { doc: { blocks: placeholders } });
  assert.deepEqual(ours(reply.structuredContent.problems).map(row), fromCli.map(row));
  const fixed = (await callTool({}, 'lint', { doc: { blocks: placeholders }, fix: true })).structuredContent;
  assert.deepEqual(fixed.doc.blocks, (await cli(placeholders, ['--fix', '--write'])).doc.blocks);
  assert.deepEqual(fixed.fixed.filter((f) => f.rule === 'link-empty').map((f) => [f.path, f.before, f.after]), [
    ['/blocks/0', 'link to (no address)', 'plain text'],
    ['/blocks/1', 'link to #', 'plain text'],
    ['/blocks/2', 'link to javascript:void(0)', 'plain text'],
    ['/blocks/3', 'link to #!', 'plain text'],
  ]);
});

test('on by default in every profile, as a warning', async () => {
  for (const profile of ['relaxed', 'strict']) {
    const reply = await callTool({}, 'lint', { doc: { blocks: placeholders }, profile });
    const rows = ours(reply.structuredContent.problems);
    assert.equal(rows.length, 4, profile);
    assert.ok(rows.every((p) => p.severity === 'warning'), profile);
  }
});

test('the fix unwraps many links, and a link of many children, in time linear in the list', () => {
  const few = [para(text('a '), link('#', 'one'), text(' b '), link('x.html', 'two'), text(' '), link('#!', 'three'), text('.', [{ type: 'link', href: '' }]))];
  assert.deepEqual(fixEmptyLinks(few).map((f) => f.message), ['link to # -> plain text', 'link to #! -> plain text', 'link to (no address) -> plain text']);
  assert.deepEqual(few, [para(text('a '), text('one'), text(' b '), link('x.html', 'two'), text(' '), text('three'), text('.'))]);

  const n = 60_000;
  let many;
  const buildMany = () => {
    const content = [];
    for (let i = 0; i < n; i++) content.push(link('#', `w${i}`), text(' '));
    many = [{ type: 'paragraph', content }];
  };
  const fixes = underBudget(250, () => fixEmptyLinks(many), 'many links', { before: buildMany });
  assert.equal(fixes.length, n);
  assert.deepEqual(fixes[n - 1], { rule: 'link-empty', path: '/blocks/0', message: 'link to # -> plain text' });
  assert.equal(many[0].content.length, 2 * n);
  assert.deepEqual(many[0].content.slice(0, 4), [text('w0'), text(' '), text('w1'), text(' ')]);
  assert.deepEqual(many[0].content.at(-2), text(`w${n - 1}`));

  let wide;
  const buildWide = () => {
    const children = Array.from({ length: 200_000 }, (_, i) => text(`c${i}`));
    wide = [para(text('before'), { type: 'link', href: '#', children }, text('after'))];
  };
  assert.deepEqual(underBudget(250, () => fixEmptyLinks(wide), 'a wide link', { before: buildWide }), [{ rule: 'link-empty', path: '/blocks/0', message: 'link to # -> plain text' }]);
  assert.equal(wide[0].content.length, 200_002);
  assert.deepEqual([wide[0].content[0], wide[0].content[1], wide[0].content[200_000], wide[0].content[200_001]], [text('before'), text('c0'), text('c199999'), text('after')]);
});

// What one splice at a time gives, with a hole or an array in two places: the fix keeps the splices then.
const fixOne = (content) => fixEmptyLinks([{ type: 'paragraph', content }]);

test('the fix keeps a hole in a list a hole', () => {
  const holed = [, link('#', 'x')];
  assert.equal(fixOne(holed).length, 1);
  assert.equal(holed.length, 2);
  assert.equal(0 in holed, false);
  assert.deepEqual(holed[1], text('x'));
});

test('the fix unwraps the link before it takes the mark off when a leaf\'s marks are the link\'s children too', () => {
  const shared = ['link'];
  const both = [{ ...text('a'), marks: shared }, { type: 'link', href: '#', children: shared }];
  assert.equal(fixOne(both).length, 2);
  assert.deepEqual(both, [text('a'), 'link']);
  assert.deepEqual(shared, []);
});

test('the fix unwraps a later link before it throws on a leaf met twice', () => {
  const twice = text('m', ['link']);
  const thrown = [twice, twice, link('#', 'x')];
  assert.throws(() => fixOne(thrown), TypeError);
  assert.deepEqual(thrown, [text('m'), text('m'), text('x')]);
});

test('the fix unwraps a later link before it throws on a leaf\'s frozen marks', () => {
  const frozen = [text('a'), { ...text('m'), marks: Object.freeze(['link']) }, link('#', 'x')];
  assert.throws(() => fixOne(frozen), TypeError);
  assert.deepEqual(frozen, [text('a'), text('m', ['link']), text('x')]);
});

test('the fix unwraps a later link before it throws on a frozen leaf', () => {
  const leaf = Object.freeze(text('m', ['link']));
  const frozen = [text('a'), leaf, link('#', 'x')];
  assert.throws(() => fixOne(frozen), TypeError);
  assert.deepEqual(frozen, [text('a'), text('m', []), text('x')]);
  assert.equal(frozen[1], leaf);
});

test('the fix reads a run before taking its mark off when a leaf\'s marks are the list itself', () => {
  const a = text('a');
  const b = text('m', ['link']);
  const own = [{ type: 'link', href: '', children: [] }, a, b];
  a.marks = own;
  assert.equal(fixOne(own).length, 1);
  assert.equal(own.length, 2);
  assert.equal(a.marks, own);
  assert.deepEqual(b, text('m'));
});

test('the fix reads a list item behind a getter as often as one splice at a time does, in a list of marked leaves only', () => {
  const leaf = text('m', ['link']);
  const reads = [];
  const list = [];
  Object.defineProperty(list, 0, { get: () => (reads.push('item 0'), leaf), enumerable: true, configurable: true });
  list.push(text(' '));
  assert.deepEqual(fixOne(list), [{ rule: 'link-empty', path: '/blocks/0', message: 'link to (no address) -> plain text' }]);
  assert.equal(reads.length, 5);
  assert.deepEqual(leaf, text('m'));
});

test('a run reads its first leaf\'s address again when a getter on a neighbour can change it', () => {
  // Reading b's marks moves a's link to "ok": the two leaves are then one run to "ok", which is no placeholder.
  const mark = { type: 'link', href: '#' };
  const a = text('a', [mark]);
  const b = text('b');
  Object.defineProperty(b, 'marks', { get: () => ((mark.href = 'ok'), [{ type: 'link', href: 'ok' }]), enumerable: true, configurable: true });
  const doc = () => [{ type: 'paragraph', content: [a, b] }];
  assert.deepEqual(linkEmptyProblems(doc()), []);
  mark.href = '#';
  assert.deepEqual(fixEmptyLinks(doc()), []);
  assert.deepEqual(a, text('a', [{ type: 'link', href: 'ok' }]));
});

test('the fix unwraps a later link before a getter on a leaf\'s mark type reads the list', () => {
  const seen = [];
  const list = [];
  const mark = {
    get type() {
      seen.push(list[1]?.type);
      return 'link';
    },
  };
  list.push(text('m', [mark]), link('#', 'x'));
  assert.equal(fixOne(list).length, 2);
  assert.deepEqual(list, [text('m'), text('x')]);
  // The walk reads it twice with the link still there; the fix takes the mark off after the link is unwrapped.
  assert.deepEqual(seen, ['link', 'link', 'text']);
});

test('the fix unwraps a later link before two leaves sharing one marks array read past its link mark', () => {
  const seen = [];
  const list = [];
  const marks = [
    'link',
    {
      get type() {
        seen.push(list[2]?.type);
        return 'bold';
      },
    },
  ];
  list.push(text('a', marks), text('b', marks), link('#', 'x'));
  assert.equal(fixOne(list).length, 2);
  // The first leaf takes the link mark off the shared array; the second, finding none, reads on and takes the last.
  assert.deepEqual(list, [text('a', []), text('b'), text('x')]);
  assert.deepEqual(seen, ['text']);
  assert.deepEqual(marks, []);
});

test('the fix unwraps a link in a list whose own push is gone', () => {
  const list = [text('a'), link('#', 'x'), text('b')];
  list.push = null;
  assert.equal(fixOne(list).length, 1);
  assert.equal(list.length, 3);
  assert.deepEqual([...Array.prototype.slice.call(list)], [text('a'), text('x'), text('b')]);
});

test('the fix calls a list\'s own slice with the later links already unwrapped', () => {
  const seen = [];
  const other = [link('#', 'y')];
  const list = [text('a', ['link'])];
  list.slice = function (...args) {
    seen.push(other[0].type);
    return Array.prototype.slice.apply(this, args);
  };
  fixEmptyLinks([{ type: 'paragraph', content: list }, { type: 'paragraph', content: other }]);
  assert.deepEqual(seen, ['link', 'text']);
  assert.deepEqual(other, [text('y')]);
});

test('the fix reads a link\'s children through a prototype of their own when one splice at a time does', () => {
  // A hole in the children, filled from their own prototype: each read sees the list as it is then.
  const seen = [];
  const list = [];
  const proto = Object.create(Array.prototype);
  Object.defineProperty(proto, 0, {
    get() {
      seen.push(list.map((x) => x.type).join(','));
      return text('h');
    },
  });
  const kids = [, text('x')];
  Object.setPrototypeOf(kids, proto);
  list.push({ type: 'link', href: '#', children: kids }, link('#', 'y'));
  assert.equal(fixOne(list).length, 2);
  assert.deepEqual(list, [text('h'), text('x'), text('y')]);
  assert.deepEqual(seen, ['link,link', 'link,link', 'text,text']);
});

test('the fix takes a mark off a marks array with a constructor of its own after the later link is unwrapped', () => {
  const seen = [];
  const list = [];
  const marks = ['link'];
  Object.defineProperty(marks, 'constructor', {
    get() {
      seen.push(list[1]?.type);
      return Array;
    },
    configurable: true,
  });
  list.push(text('a', marks), link('#', 'x'));
  assert.equal(fixOne(list).length, 2);
  assert.deepEqual(list, [text('a'), text('x')]);
  assert.deepEqual(seen, ['text']);
});

test('lint reads a run\'s address after a list\'s own slice, which may change it', () => {
  const mark = { type: 'link', href: '#' };
  const list = [text('a', [mark]), text('b')];
  list.slice = function (...args) {
    mark.href = 'ok';
    return Array.prototype.slice.apply(this, args);
  };
  assert.deepEqual(linkEmptyProblems([{ type: 'paragraph', content: list }]), []);
  assert.equal(mark.href, 'ok');
});

test('the fix splices where the link was found when a list\'s own slice empties another list first', () => {
  const a = [text('a'), link('#', 'b')];
  const b = [text('c', [{ type: 'link', href: 'ok' }])];
  b.slice = function (...args) {
    a.length = 0;
    return Array.prototype.slice.apply(this, args);
  };
  assert.deepEqual(fixEmptyLinks([{ type: 'paragraph', content: a }, { type: 'paragraph', content: b }]), [{ rule: 'link-empty', path: '/blocks/0', message: 'link to # -> plain text' }]);
  assert.equal(a.length, 1);
  assert.deepEqual(Object.keys(a), ['0']);
  assert.deepEqual(a[0], text('b'));
});

test('the fix leaves an unwrapped link\'s place enumerable, as a splice does, when it was not', () => {
  const a = [link('#', 'x')];
  Object.defineProperty(a, '0', { enumerable: false });
  assert.equal(fixOne(a).length, 1);
  assert.deepEqual(Object.keys(a), ['0']);
  assert.deepEqual(Object.getOwnPropertyDescriptor(a, 0), { value: text('x'), writable: true, enumerable: true, configurable: true });
});

test('a run of marked leaves after one leaf of many marks is read in time linear in its marks', () => {
  const n = 40_000;
  const build = () => {
    const first = { ...text('a'), marks: [...Array(n).fill('bold'), 'link'] };
    const content = [first];
    for (let i = 0; i < n; i++) content.push(text('m', ['link']));
    return { first, content };
  };
  const told = build();
  const problems = underBudget(250, () => linkEmptyProblems([{ type: 'paragraph', content: told.content }]));
  assert.equal(problems.length, 1);
  assert.equal(problems[0].message, `the link "a${'m'.repeat(n)}" goes to (no address), a placeholder that leads nowhere; give it its address or remove the link`);
  let fixed;
  const before = () => {
    fixed = build();
  };
  assert.deepEqual(underBudget(250, () => fixEmptyLinks([{ type: 'paragraph', content: fixed.content }]), 'many marks', { before }), [{ rule: 'link-empty', path: '/blocks/0', message: 'link to (no address) -> plain text' }]);
  assert.equal(fixed.first.marks.length, n);
  assert.ok(fixed.first.marks.every((m) => m === 'bold'));
  assert.deepEqual(fixed.content.slice(1, 3), [text('m'), text('m')]);
  assert.deepEqual(fixed.content.at(-1), text('m'));
});
