import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { BLOCK_ID_USED, COMMENTS_DROPPED, fromMarkdown, readMarkdown, toMarkdown } from './index.js';

// Obsidian and Bear notes: #tags as tag nodes, a trailing ^name as the block's id, %%comments%% dropped.

const t = (value) => ({ type: 'text', value });
const tag = (name) => ({ type: 'tag', name });
const para = (...content) => ({ type: 'paragraph', content });

test('"see #project/alpha and #2024" gives one tag node, and #2024 stays text', () => {
  assert.deepEqual(fromMarkdown('see #project/alpha and #2024'), [para(t('see '), tag('project/alpha'), t(' and #2024'))]);
  assert.deepEqual(fromMarkdown('#inbox first'), [para(tag('inbox'), t(' first'))]);
});

test('# Heading stays a heading; a tag in code, a link, an address, after a backslash or a word stays text', () => {
  assert.deepEqual(fromMarkdown('# Heading'), [{ type: 'heading', level: 1, content: [t('Heading')] }]);
  assert.deepEqual(fromMarkdown('## Status #done'), [{ type: 'heading', level: 2, content: [t('Status '), tag('done')] }]);
  const blocks = fromMarkdown('`#a` [see #b](https://example.com/#c) \\#d C#e https://example.com/#f');
  assert.equal(JSON.stringify(blocks).includes('"tag"'), false);
  assert.deepEqual(fromMarkdown('## Setup {: #setup}'), [{ type: 'heading', level: 2, id: 'setup', content: [t('Setup')] }]);
});

test('a paragraph ending ^summary gets id summary, and [[Note#^summary]] keeps its target', () => {
  const blocks = fromMarkdown('The gist. ^summary\n\nSee [[Note#^summary]].');
  assert.deepEqual(blocks, [
    { type: 'paragraph', id: 'summary', content: [t('The gist.')] },
    para(t('See '), { type: 'wikilink', target: 'Note#^summary', children: [t('Note#^summary')] }, t('.')),
  ]);
  assert.equal(validate(blocks).ok, true);
  assert.deepEqual(fromMarkdown('## Plan ^plan'), [{ type: 'heading', level: 2, id: 'plan', content: [t('Plan')] }]);
  // Escaped, in code or with no space before it, it stays text.
  for (const md of ['The gist. \\^summary', 'The gist. `^summary`', 'The gist.^summary']) assert.equal(fromMarkdown(md)[0].id, undefined, md);
});

test('a ^name an earlier block has stays text, with a notice', () => {
  const { blocks, notices } = readMarkdown('One ^a\n\nTwo ^a');
  assert.deepEqual(blocks, [{ type: 'paragraph', id: 'a', content: [t('One')] }, para(t('Two ^a'))]);
  assert.deepEqual(notices, [{ code: BLOCK_ID_USED, path: '/blocks/1', line: 3, lines: 1, id: 'a' }]);
});

test('%% hidden %% is gone, with one notice counting the comments', () => {
  const inline = readMarkdown('Seen %% hidden %% here.');
  assert.deepEqual(inline.blocks, [para(t('Seen here.'))]);
  assert.deepEqual(inline.notices, [{ code: COMMENTS_DROPPED, path: '/blocks', line: 1, lines: 1, count: 1 }]);
  const block = readMarkdown('%%\nsecret\n\nmore\n%%\n\nAfter %%x%% it.');
  assert.deepEqual(block.blocks, [para(t('After it.'))]);
  assert.deepEqual(block.notices, [{ code: COMMENTS_DROPPED, path: '/blocks', line: 1, lines: 7, count: 2 }]);
  // In code, escaped or with no closing %%, it stays.
  assert.deepEqual(fromMarkdown('`%%a%%` \\%%b\\%% 50%% off'), [para({ type: 'code', value: '%%a%%' }, t(' %%b%% 50%% off'))]);
});

test('round-trip Markdown reads back the same doc: tags, ^ids, wikilinks and text that looks like them', () => {
  const blocks = [
    { type: 'heading', level: 2, content: [t('Status '), tag('done')] },
    { type: 'paragraph', id: 'summary', content: [t('Plan for '), tag('project/alpha'), t('.')] },
    para(tag('inbox'), t(' triage')),
    para(t('Issue #12 and C#, not #draft; 50%% done')),
    para(t('See '), { type: 'wikilink', target: 'Note#^summary', children: [t('Note#^summary')] }, t('.')),
  ];
  const { markdown, lost } = toMarkdown({ blocks }, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.deepEqual(fromMarkdown(markdown), blocks);
  assert.ok(markdown.includes('Plan for #project/alpha. ^summary'), markdown);
  assert.ok(!markdown.includes('portabledoc'), markdown);
  // Readable Markdown writes the tags too, and reads back the same words.
  assert.ok(toMarkdown(blocks).includes('#project/alpha'));
});

test('a paragraph or heading with no id whose words end in " ^name" reads back with the same words and no id', () => {
  const blocks = [para(t('Area in m ^2')), { type: 'heading', level: 2, content: [t('Step ^a1')] }];
  const { markdown, lost } = toMarkdown({ blocks }, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.deepEqual(fromMarkdown(markdown), blocks, markdown);
  const readable = toMarkdown(blocks);
  assert.deepEqual(fromMarkdown(readable), blocks, readable);
});
