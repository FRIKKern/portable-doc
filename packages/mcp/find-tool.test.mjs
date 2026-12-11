import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_MATCHES } from './find.js';
import { TOOLS, callTool } from './tools.js';

const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });

const intro = { id: 'intro', path: '/blocks/0', text: 'Harbour notes' };
const doc = {
  blocks: [
    { id: 'intro', type: 'heading', level: 2, content: [{ type: 'text', value: 'Harbour notes' }] },
    { id: 'plans', type: 'list', items: [{ content: [{ type: 'text', value: 'Plans' }], children: [para('Our Pricing is fair.', 'price')] }] },
    para('The tide turns at noon.'),
  ],
};

test('find is listed, local, read-only and idempotent, and takes doc and text, regex, word or type', () => {
  const tool = TOOLS.find((t) => t.name === 'find');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'text', 'regex', 'word', 'type']);
});

test('finds a nested list item block by a word', async () => {
  const reply = await callTool({}, 'find', { doc, text: 'pricing' });
  assert.equal(reply.isError, undefined);
  const { matches } = reply.structuredContent;
  // The list holds the item's text too, so it comes first, then the block inside the item.
  assert.deepEqual(matches.map((m) => [m.id, m.type, m.path]), [['plans', 'list', '/blocks/1'], ['price', 'paragraph', '/blocks/1/items/0/children/0']]);
  assert.deepEqual(matches[1], { id: 'price', type: 'paragraph', path: '/blocks/1/items/0/children/0', snippet: 'Our Pricing is fair.', section: intro });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('a block without an id gives id null; no hit gives no matches; a blocks array works too', async () => {
  assert.deepEqual((await callTool({}, 'find', { doc: doc.blocks, text: 'TIDE  turns' })).structuredContent, {
    matches: [{ id: null, type: 'paragraph', path: '/blocks/2', snippet: 'The tide turns at noon.', section: intro }],
  });
  assert.deepEqual((await callTool({}, 'find', { doc, text: 'anchor' })).structuredContent, { matches: [] });
});

test(`at most ${MAX_MATCHES} matches, more counting the rest`, async () => {
  const many = { blocks: [...Array.from({ length: MAX_MATCHES + 2 }, (_, i) => para(`Tide ${i}`)), para('Calm')] };
  const { matches, more } = (await callTool({}, 'find', { doc: many, text: 'tide' })).structuredContent;
  assert.equal(matches.length, MAX_MATCHES);
  assert.equal(matches.at(-1).path, `/blocks/${MAX_MATCHES - 1}`);
  assert.equal(more, 2);
});

test('the snippet is 80 characters around the first hit and never splits an emoji', async () => {
  const e = '👩‍👩‍👧';
  const long = { blocks: [para(`${e.repeat(60)} harbour ${e.repeat(60)}`)] };
  const [match] = (await callTool({}, 'find', { doc: long, text: 'Harbour' })).structuredContent.matches;
  assert.equal(match.snippet, `${e.repeat(35)} harbour ${e.repeat(36)}`);
  assert.equal([...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(match.snippet)].length, 80);
});

test('an empty text is InvalidParams', async () => {
  for (const text of ['', '  \n ']) {
    await assert.rejects(callTool({}, 'find', { doc, text }), (e) => e.code === ErrorCode.InvalidParams && /text must hold a word/.test(e.message));
  }
  await assert.rejects(callTool({}, 'find', { doc, text: 5 }), (e) => e.code === ErrorCode.InvalidParams && /text must be a string/.test(e.message));
  await assert.rejects(callTool({}, 'find', { doc }), (e) => e.code === ErrorCode.InvalidParams && /find needs text/.test(e.message));
  await assert.rejects(callTool({}, 'find', { doc: {}, text: 'x' }), (e) => e.code === ErrorCode.InvalidParams && /doc must be/.test(e.message));
});

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('regex matches a pattern instead of the words, as portable-doc find --regex', async () => {
  const phones = { blocks: [para('Call the dock at 555-0134 after six.', 'call'), para('Room 12 is free.')] };
  const { matches } = (await callTool({}, 'find', { doc: phones, regex: '[0-9]{3}-[0-9]{4}' })).structuredContent;
  assert.deepEqual(matches, [{ id: 'call', type: 'paragraph', path: '/blocks/0', snippet: 'Call the dock at 555-0134 after six.', section: null }]);
  assert.deepEqual((await callTool({}, 'find', { doc: phones, regex: 'ROOM \\d+' })).structuredContent.matches.map((m) => m.path), ['/blocks/1']);
  assert.deepEqual((await callTool({}, 'find', { doc: phones, regex: 'harbour' })).structuredContent, { matches: [] });
});

test('word matches the words only as a whole word', async () => {
  const cats = { blocks: [para('A catalogue of boats.'), para('The cat sleeps.')] };
  assert.deepEqual((await callTool({}, 'find', { doc: cats, text: 'cat' })).structuredContent.matches.map((m) => m.path), ['/blocks/0', '/blocks/1']);
  assert.deepEqual((await callTool({}, 'find', { doc: cats, text: 'cat', word: true })).structuredContent.matches.map((m) => m.path), ['/blocks/1']);
});

test('type keeps only blocks of that type, and alone lists every one, as portable-doc find --type', async () => {
  assert.deepEqual((await callTool({}, 'find', { doc, type: 'heading' })).structuredContent.matches.map((m) => [m.id, m.path]), [['intro', '/blocks/0']]);
  assert.deepEqual((await callTool({}, 'find', { doc, text: 'pricing', type: 'paragraph' })).structuredContent.matches.map((m) => m.id), ['price']);
  assert.deepEqual((await callTool({}, 'find', { doc, text: 'tide', type: 'heading' })).structuredContent.matches, []);
});

test("regex, word and type are refused as portable-doc find refuses them", async () => {
  await assert.rejects(callTool({}, 'find', { doc, regex: '(' }), invalid(/regex: Invalid regular expression/));
  await assert.rejects(callTool({}, 'find', { doc, regex: 'a*' }), invalid(/matches empty text/));
  await assert.rejects(callTool({}, 'find', { doc, regex: 'a', text: 'a' }), invalid(/give text or regex, not both/));
  await assert.rejects(callTool({}, 'find', { doc, regex: 'a', word: true }), invalid(/word cannot go with regex/));
  await assert.rejects(callTool({}, 'find', { doc, type: 'image', word: true }), invalid(/word applies to text/));
  await assert.rejects(callTool({}, 'find', { doc, text: 'a', word: 'yes' }), invalid(/word must be true or false/));
  await assert.rejects(callTool({}, 'find', { doc, type: 'paragrap' }), invalid(/unknown block type "paragrap"; Did you mean "paragraph"\?/));
});

test('a regex that backtracks without end, such as (a+)+$, is InvalidParams within 1 s and later calls still answer', async () => {
  // The handler runs before callTool's promise is made, so underBudget measures all of its work.
  for (const [regex, value] of [['(a+)+$', 30], ['(a|aa)+$', 60], ['(?:a+)+b', 40]]) {
    const error = await underBudget(1000, () => callTool({}, 'find', { doc: [para(`${'a'.repeat(value)}!`)], regex }).then(() => null, (e) => e));
    assert.ok(invalid(/took longer than \d+ ms/)(error), regex);
  }
  assert.equal((await callTool({}, 'find', { doc: [para(`${'a'.repeat(30)}!`)], regex: 'a!' })).structuredContent.matches.length, 1);
});

test('a text or regex over 4096 characters is InvalidParams before any pattern is compiled', async () => {
  for (const args of [{ regex: '\\p{L}'.repeat(2_000_000) }, { regex: '[\\p{L}\\p{N}]'.repeat(10_000) }, { text: 'a'.repeat(30_000) }]) {
    const error = await underBudget(1000, () => callTool({}, 'find', { doc: [para('hello')], ...args }).then(() => null, (e) => e));
    assert.ok(invalid(/(text|regex) is \d+ characters; at most 4096 are matched/)(error), Object.keys(args)[0]);
  }
});

// Whether this Node compiles `source` with the i and u flags. V8 compiles a pattern when it is first used, and some
// builds run out of stack there long before MAX_PATTERN: Homebrew's node@22 from about 2,000 plain letters, where
// the official Node 22 compiles 32,000. The tool refuses such a pattern as too large (time-limit.js, tooDeep).
function compiles(source) {
  try {
    new RegExp(source, 'iu').test('');
    return true;
  } catch (error) {
    if (/: Stack overflow$/.test(error.message)) return false;
    throw error;
  }
}

test('plain words are matched under the same limit, and words that fold too long are InvalidParams, not an internal error', async (ctx) => {
  const text = `${'a'.repeat(4000)}b`;
  const slow = await underBudget(1000, () => callTool({}, 'find', { doc: [para('a'.repeat(1_000_000))], text }).then(() => null, (e) => e));
  if (compiles(text)) assert.ok(invalid(/took longer than \d+ ms/)(slow), String(slow));
  else {
    ctx.diagnostic(`this Node (${process.execPath}) runs out of stack compiling 4001 letters with the i and u flags, so the clock is not reached; the refusal is checked instead`);
    assert.ok(invalid(/too large \(this Node ran out of stack compiling the pattern/)(slow), String(slow));
  }
  // ﷽ folds (NFKD) to 18 letters, so 4000 of them make a pattern V8 will not compile.
  const wide = await underBudget(1000, () => callTool({}, 'find', { doc: [para('hello')], text: '﷽'.repeat(4000) }).then(() => null, (e) => e));
  assert.ok(wide === null || invalid(/too large|took longer than/)(wide), String(wide));
});
