// render --format thread writes a doc as a numbered social post thread: plain text posts under
// --limit (500, Mastodon's, unless given), separated by --- lines, each cut at its last sentence end,
// a link never cut, " n/N" after each post unless --numbering none, and a notice for a code line
// alone over the limit. Doc text is written as it is: { } < > are never escaped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toThread, writer } from './writers/thread.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, words) => ({ type: 'heading', level, content: [t(words)] });
const write = (doc, o) => writer.format.write(doc, o);
const posts = (out) => out.replace(/\n$/, '').split('\n---\n');
/** A post's length as Mastodon counts it: each address as 23 characters. */
const mastodon = (post) => Array.from(post.replace(/https?:\/\/[^\s()]+/g, 'x'.repeat(23))).length;

const LINK = 'https://example.com/guides/river-walk/the-long-way-round/past-the-mill-and-over-the-bridge';
const SENTENCE = 'The river runs past the old mill and under the stone bridge before it reaches the town square. ';
const GUIDE = {
  title: 'River walk',
  meta: { description: 'A short guide to the river walk.' },
  blocks: [
    h(2, 'Before you go'),
    p(t(SENTENCE.repeat(5) + 'Read '), t('the whole route guide', [{ type: 'link', attrs: { href: LINK } }]), t(' before you set out. ' + SENTENCE.repeat(4).trim())),
    h(2, 'What to bring'),
    { type: 'list', items: [[t('Water for the day.')], [t('A map of the town.')], [t('Boots that stay dry.')]] },
    { type: 'image', src: 'https://example.com/river.png', alt: 'The river at the mill' },
    h(2, 'On the way'),
    p(t(SENTENCE.repeat(6).trim())),
  ],
};

test('a 2,000-character doc writes posts under 500 as Mastodon counts, numbered n/N, cut at sentence ends, the link whole', () => {
  const out = write(GUIDE, {});
  assert.ok(JSON.stringify(GUIDE).length > 2000);
  const all = posts(out);
  assert.ok(all.length >= 4, out);
  all.forEach((post, i) => {
    assert.ok(post.endsWith(` ${i + 1}/${all.length}`), post);
    assert.ok(mastodon(post) <= 500, `${mastodon(post)}: ${post}`);
    // Every block here ends a sentence, a list line or an image's address, so every post does too.
    assert.match(post.slice(0, -` ${i + 1}/${all.length}`.length), /[.!?)]$/, post);
  });
  assert.equal(all[0], `River walk\n\nA short guide to the river walk. 1/${all.length}`);
  assert.equal(all.filter((post) => post.includes(`the whole route guide (${LINK})`)).length, 1, out);
  assert.ok(all.some((post) => post.includes('Before you go\n\nThe river')), 'a heading is its own line over its words');
  for (const item of ['Water for the day.', 'A map of the town.', 'Boots that stay dry.']) assert.match(out, new RegExp(`^• ${item}`, 'm'));
  assert.ok(out.includes('[image: The river at the mill] (https://example.com/river.png)'), out);
  assert.doesNotMatch(out, /\*\*|<[a-z]|===/);
});

test('--limit 300 gives more, shorter posts, an address counted at its whole length', () => {
  const long = posts(write(GUIDE, {}));
  const short = posts(write(GUIDE, { limit: 300 }));
  assert.ok(short.length > long.length, `${short.length} > ${long.length}`);
  for (const post of short) assert.ok(Array.from(post).length <= 300, post);
  assert.equal(short.filter((post) => post.includes(`the whole route guide (${LINK})`)).length, 1);
});

test('--numbering none writes no n/N, and a limit under 100 is taken as 500', () => {
  const plain = posts(write(GUIDE, { numbering: 'none' }));
  for (const post of plain) assert.doesNotMatch(post, / \d+\/\d+$/);
  assert.equal(write(GUIDE, { limit: 20 }), write(GUIDE, {}));
});

test('a 600-character code line with no spaces is cut across posts of its own, with a notice', () => {
  const out = write({ blocks: [p(t('Run this.')), { type: 'code', lang: 'sh', value: 'x'.repeat(600) }, p(t('Done.'))] }, {});
  const [thread, notes] = out.split('\n===\n');
  const all = posts(thread);
  assert.equal(all[0], 'Run this. 1/4');
  assert.equal(all.at(-1), 'Done. 4/4');
  assert.equal(all.slice(1, 3).map((post) => post.replace(/ \d\/4$/, '')).join(''), 'x'.repeat(600));
  assert.equal(notes, 'Notice: a code line of 600 characters is over the limit of 500, so it is cut across posts\n');
});

test('code is a post of its own, cut at line ends', () => {
  const lines = Array.from({ length: 40 }, (_, i) => `echo "step ${i}" && sleep 1`);
  const all = posts(write({ blocks: [p(t('Set up.')), { type: 'code', value: lines.join('\n') }] }, { numbering: 'none' }));
  assert.equal(all[0], 'Set up.');
  assert.ok(all.length > 2);
  assert.equal(all.slice(1).join('\n'), lines.join('\n'));
});

test('text holding { } < > & and a callout stay as written, with the tone as a leading word', () => {
  const out = write({ blocks: [p(t('Use {name} and <b> & "quotes".')), { type: 'callout', tone: 'warning', title: 'Storms', content: [t('Turn back <early>.')] }, { type: 'quote', content: [t('Go {far}.')], cite: 'A guide' }] }, { numbering: 'none' });
  assert.equal(out, 'Use {name} and <b> & "quotes".\n\nWarning — Storms: Turn back <early>.\n\n> Go {far}.\n> — A guide\n');
});

test('a table writes one label: value line a row, marks drop, and the output is the same on every run', () => {
  const doc = { blocks: [{ type: 'table', head: [[t('Fuel')], [t('Cost')]], rows: [[[t('Gas')], [t('3')]], [[t('Wood', [{ type: 'strong' }])], [t('0')]]] }] };
  assert.equal(write(doc, { numbering: 'none' }), 'Fuel: Cost\nGas: 3\nWood: 0\n');
  assert.equal(write(GUIDE, {}), write(GUIDE, {}));
  assert.equal(toThread({ blocks: [] }), '');
});

test('the registry writer writes every block in one post, with no numbering', () => {
  const { output } = writer.registry[0].write(GUIDE.blocks);
  assert.doesNotMatch(output, /\n---\n| \d+\/\d+$/);
  assert.ok(output.includes(`the whole route guide (${LINK})`));
  assert.ok(output.startsWith('Before you go\n\nThe river'));
});

test('code or a paragraph holding a long run of line ends is written in linear time', () => {
  const RUN = '\n'.repeat(100_000);
  const one = { numbering: 'none', limit: Number.MAX_SAFE_INTEGER };
  assert.equal(underBudget(250, () => toThread([{ type: 'code', value: `a${RUN}b` }], one)), `a${RUN}b\n`);
  assert.equal(underBudget(250, () => toThread([{ type: 'code', value: `a${RUN}b${RUN}` }], one)), `a${RUN}b\n`);
  assert.equal(underBudget(250, () => toThread([p(t(`a${RUN}b`))], one)), 'a\nb\n');
  // The line ends that close the text still go, and nothing else does.
  assert.equal(toThread([{ type: 'code', value: 'a\n\n b\n\n\n' }], one), 'a\n\n b\n');
  assert.equal(toThread([{ type: 'code', value: '\n\n' }], one), '');
});
