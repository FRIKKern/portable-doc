import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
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

test('find is listed, local, read-only and idempotent, and takes doc and text, word, regex or type', () => {
  const tool = TOOLS.find((t) => t.name === 'find');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'text', 'word', 'regex', 'type']);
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

test('regex finds a phone number, word matches whole words only, type keeps one type, as portable-doc find', async () => {
  const notes = { blocks: [para('Call 555-0123 for the harbourmaster.'), para('The harbour is calm.'), { type: 'heading', level: 2, text: 'Tide' }] };
  const paths = async (args) => (await callTool({}, 'find', { doc: notes, ...args })).structuredContent.matches.map((m) => m.path);
  const phone = (await callTool({}, 'find', { doc: notes, regex: '[0-9]{3}-[0-9]{4}' })).structuredContent.matches;
  assert.deepEqual(phone.map((m) => [m.path, m.snippet]), [['/blocks/0', 'Call 555-0123 for the harbourmaster.']]);
  assert.deepEqual(await paths({ text: 'harbour' }), ['/blocks/0', '/blocks/1']);
  assert.deepEqual(await paths({ text: 'harbour', word: true }), ['/blocks/1']);
  assert.deepEqual(await paths({ type: 'heading' }), ['/blocks/2']);
  assert.deepEqual(await paths({ type: 'paragraph', text: 'calm' }), ['/blocks/1']);
  assert.deepEqual(await paths({ type: 'heading', regex: 'call' }), []);
});

test('find refuses text with regex, word with regex, a regex that does not compile or matches empty text, and an unknown type', async () => {
  const refused = (args, pattern) => assert.rejects(callTool({}, 'find', { doc, ...args }), (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message));
  await refused({ text: 'tide', regex: 'tide' }, /give text or regex, not both/);
  await refused({ regex: 'tide', word: true }, /word is for text/);
  await refused({ type: 'heading', word: true }, /word needs text/);
  await refused({ regex: '(' }, /regex does not compile/);
  await refused({ regex: 'a*' }, /matches empty text/);
  await refused({ type: 'paragrap' }, /unknown block type "paragrap"; Did you mean paragraph\?/);
  await refused({ text: 'tide', word: 'yes' }, /word must be true or false/);
});
