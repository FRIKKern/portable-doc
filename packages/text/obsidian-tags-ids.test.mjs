// Obsidian and Bear notes through Markdown: #tags import as tag nodes, a trailing ^id as its
// block's id (which [[Note#^id]] links to), %% comments %% are dropped with one notice, and
// Markdown writes tags and ids back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, readMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const tag = (name) => ({ type: 'tag', name });
const para = (...content) => ({ type: 'paragraph', content });
const ROUND_TRIP = { mode: 'round-trip' };
const hasTag = (md) => JSON.stringify(fromMarkdown(md)).includes('"type":"tag"');

test('"see #project/alpha and #2024" gives one tag node, and #2024 stays text', () => {
  assert.deepEqual(fromMarkdown('see #project/alpha and #2024'), [para(t('see '), tag('project/alpha'), t(' and #2024'))]);
  assert.deepEqual(fromMarkdown('#todo first'), [para(tag('todo'), t(' first'))]);
});

test('# Heading stays a heading, and a tag in a heading is a tag', () => {
  assert.deepEqual(fromMarkdown('# Heading'), [{ type: 'heading', level: 1, content: [t('Heading')] }]);
  assert.deepEqual(fromMarkdown('## Plan #todo'), [{ type: 'heading', level: 2, content: [t('Plan '), tag('todo')] }]);
  assert.deepEqual(fromMarkdown('## Setup {: #setup}'), [{ type: 'heading', level: 2, content: [t('Setup')], id: 'setup' }]);
});

test('a # in a word, code, a link, an address or after a backslash is no tag', () => {
  for (const md of ['C#sharp', '`#code`', '[#label](https://example.com)', 'https://example.com/#frag', '\\#escaped']) assert.equal(hasTag(md), false, md);
});

test('a paragraph ending ^summary gets id summary, and [[Note#^summary]] keeps its target', () => {
  assert.deepEqual(fromMarkdown('A summary line ^summary\n\nSee [[Note#^summary]].'), [
    { type: 'paragraph', content: [t('A summary line')], id: 'summary' },
    para(t('See '), { type: 'wikilink', target: 'Note#^summary', children: [t('Note#^summary')] }, t('.')),
  ]);
  assert.deepEqual(fromMarkdown('## Costs ^costs'), [{ type: 'heading', level: 2, content: [t('Costs')], id: 'costs' }]);
  assert.deepEqual(fromMarkdown('- first ^one\n- second'), [{ type: 'list', ordered: false, items: [{ content: [t('first')], id: 'one' }, [t('second')]] }]);
  assert.deepEqual(fromMarkdown('2^10 and x ^y more'), [para(t('2^10 and x ^y more'))]);
});

test('a ^id an earlier block took stays text, with a notice', () => {
  const { blocks, notices } = readMarkdown('One ^x\n\nTwo ^x');
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [t('One')], id: 'x' }, para(t('Two ^x'))]);
  assert.deepEqual(notices, [{ code: 'block_id_taken', path: '/blocks/1', line: 3, lines: 1, id: 'x' }]);
});

test('%% hidden %% is gone, inline and as lines, with one notice counting them', () => {
  const { blocks, notices } = readMarkdown('Keep this %% hidden %% text.\n\n%%\nblock\n\ncomment\n%%\n\nEnd.');
  assert.deepEqual(blocks, [para(t('Keep this  text.')), para(t('End.'))]);
  assert.deepEqual(notices, [{ code: 'comments_dropped', path: '/blocks', line: 1, lines: 7, count: 2 }]);
  assert.deepEqual(readMarkdown('50%% off').notices, []);
});

test('round-trip Markdown reads back the same doc: tags, ^ids and wikilinks', () => {
  const md = 'see #project/alpha and #2024\n\nA summary line ^summary\n\nSee [[Note#^summary]].\n';
  const blocks = fromMarkdown(md);
  const { markdown, lost } = toMarkdown(blocks, ROUND_TRIP);
  assert.deepEqual([markdown, lost], [md, []]);
  assert.deepEqual(fromMarkdown(markdown), blocks);
});

test('text that would read as a tag, a comment or an id is escaped and reads back as text', () => {
  const blocks = [para(t('#notag and 50%%off%% ^end'))];
  const md = toMarkdown(blocks);
  assert.deepEqual(fromMarkdown(md), blocks, md);
});
