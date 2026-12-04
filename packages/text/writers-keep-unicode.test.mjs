// Every writer keeps text in any script whole. The shared cases (fixtures/) are mostly ASCII, so a
// writer that cuts, wraps or escapes a string by UTF-16 units would pass the word test and still split
// an emoji's surrogate pair, part a letter from its combining accent, break a ZWJ family into three
// faces, or add a direction mark to right-to-left text. Each doc below, in Arabic, Hebrew with English
// and numbers, Japanese with no spaces, emoji with ZWJ and a skin tone, combining accents, astral math
// letters and Thai in a table cell, is written by every writer in the registry (scripts/lib/writers.mjs)
// and read back: each grapheme cluster (Intl.Segmenter) of its text with a non-ASCII code point stands
// whole in the output as often as in the doc, no lone surrogate is written or escaped, and no direction
// mark is added. Plain text and Markdown wrapped at width 20 never split a cluster either.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { WRITERS, chunkText, excusedOf, rtfText } from '../../scripts/lib/writers.mjs';
import { toChatMessages, toMarkdown, toPlainText } from './index.js';

// What a writer may not keep whole, each with why: [writer, doc, why]. This list only shrinks: each
// row must excuse a case in this run.
// Each writer's own, from its file: keeps['unicode'].excused on its registry entry.
const EXCUSED = excusedOf('unicode');

const t = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [t(value)] });
const FAMILY = '👨\u200d👩\u200d👧';
const WAVE = '👋\u{1f3fd}';
const E_ACUTE = 'e\u0301';

// A run with no space longer than Slack's and Discord's message caps, after an odd prefix, so a cut by
// units would fall inside a cluster: one character of `x` puts every boundary off the caps.
const run = (cluster) => `x${cluster.repeat(Math.ceil(4100 / cluster.length))}`;

const DOCS = {
  'a heading in Arabic': [{ type: 'heading', level: 2, content: [t('مرحبا بالعالم')] }],
  'Hebrew with English and a number': [para('Version 2 של המוצר שוחררה ב־2024 with 3 fixes')],
  'Japanese with no spaces': [para('日本語の文章はスペースを使わずに長く続くので、ここで折り返しが必要になります。')],
  'a ZWJ family and a skin-tone wave': [para(`The ${FAMILY} family waves ${WAVE} hello to everyone here`)],
  'e with a combining acute': [para(`Cafe\u0301 and nai\u0308ve are writte\u0301n with combining marks`)],
  'astral math letters': [para('Let 𝒜 be a set and 𝔅 another, with 𝟙 its unit')],
  'a table cell of Thai': [{ type: 'table', head: [[t('ภาษา')], [t('Word')]], rows: [[[t('สวัสดีครับ')], [t('hello')]]] }],
  'long runs with no space': [para(run(FAMILY)), para(run(WAVE)), para(run(E_ACUTE))],
};

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const NON_ASCII = /[^\x00-\x7f]/;
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
// Left-to-right and right-to-left marks, the Arabic letter mark, embeddings, overrides and isolates.
const DIRECTION = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/;
// An escaped code point: an XML or HTML character reference, a roff \[uXXXX], a \uXXXX escape.
const ESCAPED = /&#(\d+);|&#x([0-9a-f]+);|\\\[u([0-9a-f]{4,6})\]|\\u([0-9a-f]{4})/gi;

/** Each text value in `x` with its path: [path, value]. */
function textsIn(x, path = '/blocks', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => textsIn(y, `${path}/${i}`, out));
  else if (x && typeof x === 'object') {
    if (x.type === 'text' && typeof x.value === 'string') out.push([`${path}/value`, x.value]);
    for (const [k, v] of Object.entries(x)) textsIn(v, `${path}/${k}`, out);
  }
  return out;
}

/** How many times each non-ASCII grapheme cluster stands whole in `s`. */
function clusterCounts(s) {
  const counts = new Map();
  for (const { segment } of graphemes.segment(s)) if (NON_ASCII.test(segment)) counts.set(segment, (counts.get(segment) ?? 0) + 1);
  return counts;
}

/** The clusters of `want` that `got` holds fewer whole copies of, as `cluster (n of m)`. */
function short(want, got) {
  const out = [];
  for (const [c, n] of want) if ((got.get(c) ?? 0) < n) out.push(`${JSON.stringify(c)} (${got.get(c) ?? 0} of ${n})`);
  return out;
}

/** What `writer` breaks of `doc`: a list of plain lines, empty when it keeps all. */
function breaks(writer, blocks) {
  const { output, lost = [] } = writer.write(blocks);
  // RTF writes each UTF-16 unit as a decimal \uN?, a pair as two: its text is read by rtfText.
  const view = writer.writes === 'jsonl' ? chunkText(output) : writer.writes === 'rtf' ? rtfText(output) : output;
  const kept = textsIn(blocks).filter(([path]) => !lost.some((l) => path === l || path.startsWith(`${l}/`)));
  const out = short(clusterCounts(kept.map(([, v]) => v).join('\n')), clusterCounts(view)).map((c) => `splits or drops ${c}`);
  if (LONE.test(view)) out.push('writes a lone surrogate');
  for (const m of output.matchAll(ESCAPED)) {
    const cp = m[1] ? Number.parseInt(m[1], 10) : Number.parseInt(m[2] ?? m[3] ?? m[4], 16);
    if (cp >= 0xd800 && cp <= 0xdfff) out.push(`escapes half a surrogate pair: ${m[0]}`);
  }
  if (DIRECTION.test(view)) out.push('adds a direction mark');
  return out;
}

test('every writer keeps each grapheme cluster whole, writes no lone surrogate and adds no direction mark', () => {
  // No skip-pass (Z8): each doc is valid, every writer runs, and the docs hold the clusters this test is for.
  for (const [name, blocks] of Object.entries(DOCS)) assert.ok(validate({ blocks }).ok, name);
  assert.ok(WRITERS.length >= 20, `${WRITERS.length} writers`);
  const all = clusterCounts(Object.values(DOCS).flatMap((b) => textsIn(b).map(([, v]) => v)).join('\n'));
  for (const c of [FAMILY, WAVE, E_ACUTE, '𝒜', 'ส', 'ש', 'ب', '日']) assert.ok(all.has(c), `no ${c} in the docs`);
  const used = new Set();
  const wrong = [];
  for (const writer of WRITERS) {
    for (const [name, blocks] of Object.entries(DOCS)) {
      const found = breaks(writer, blocks);
      if (!found.length) continue;
      const row = EXCUSED.find(([w, doc]) => w === writer.name && doc === name);
      if (row) used.add(`${writer.name} ${name}`);
      else wrong.push(`${writer.name}, ${name}: ${found.slice(0, 3).join('; ')}`);
    }
  }
  assert.deepEqual(wrong, [], `${wrong.length} writer and doc pairs break text`);
  for (const [w, doc, why] of EXCUSED) assert.ok(typeof why === 'string' && why.trim() !== '', `${w} ${doc}: no reason`);
  const stale = EXCUSED.filter(([w, doc]) => !used.has(`${w} ${doc}`)).map(([w, doc]) => `${w} ${doc}`);
  assert.deepEqual(stale, [], 'excused rows no case needs: take them out');
});

test('plain text and Markdown wrapped at width 20 never split the family emoji or the accented e', () => {
  for (const name of ['a ZWJ family and a skin-tone wave', 'e with a combining acute', 'Hebrew with English and a number', 'astral math letters']) {
    const blocks = DOCS[name];
    const want = clusterCounts(textsIn(blocks).map(([, v]) => v).join('\n'));
    for (const [writer, out] of [['plain text', toPlainText(blocks, { width: 20 })], ['readable Markdown', toMarkdown(blocks, { width: 20 })]]) {
      assert.ok(out.trim().split('\n').length > 1, `${writer} does not wrap ${name}:\n${out}`);
      assert.deepEqual(short(want, clusterCounts(out)), [], `${writer} at width 20 splits ${name}:\n${out}`);
      assert.ok(!LONE.test(out), `${writer} at width 20 writes a lone surrogate in ${name}`);
    }
  }
});

test('Slack and Discord cut a long run with no space between clusters, never inside one', () => {
  for (const flavor of ['slack', 'discord']) {
    const messages = toChatMessages(DOCS['long runs with no space'], { flavor });
    assert.ok(messages.length > 3, `${flavor}: ${messages.length} messages`);
    for (const [i, m] of messages.entries()) {
      // A cut inside a cluster leaves a message opening on a joiner, an accent or a skin tone, or ending on a joiner.
      assert.ok(!/^[\u200d\p{M}\u{1f3fb}-\u{1f3ff}]/u.test(m) && !m.endsWith('\u200d'), `${flavor} message ${i} is cut inside a cluster: ${JSON.stringify(m.slice(0, 12))}`);
      assert.ok(!LONE.test(m), `${flavor} message ${i} holds a lone surrogate`);
    }
  }
});
