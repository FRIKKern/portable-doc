// Every writer on random valid docs. The word test (writers-keep-words.test.mjs) runs the writers
// over the shared cases, written by hand; deep nesting, empty text, odd numbers, long runs of
// marks and unusual mixes are where a writer throws or loops. This sends 300 seeded random docs
// (scripts/lib/random-doc.mjs) through every writer in scripts/lib/writers.mjs, round-trip Markdown
// and its read back among them, and fails on a throw, a hang, a writer slow on one doc, or a word
// lost that the word test would not excuse, naming the seed and printing the doc shrunk.
// More by hand: FUZZ_SEED=123 FUZZ_COUNT=2000 node --test packages/text/writers-fuzz.test.mjs
// The HTML writers are @portable-doc/react's built dist: the root test run builds it first.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HANG_MS } from '../../scripts/lib/hang.mjs';
import { randomDoc } from '../../scripts/lib/random-doc.mjs';
import { checkDoc } from '../../scripts/lib/writers-fuzz-worker.mjs';
import { runInWorker, shrink } from '../../scripts/lib/writers-fuzz.mjs';

const from = process.env.FUZZ_SEED;
const count = Number(process.env.FUZZ_COUNT ?? 300);
const seeds = from === undefined ? Array.from({ length: 300 }, (_, i) => i + 1) : Array.from({ length: count }, (_, i) => Number(from) + i);
// While a hang shrinks, a doc not done in this long hangs as the first did; at most this many tries.
const SHRINK_HANG_MS = 10_000;
const SHRINK_HANG_TRIES = 30;

const report = ({ kind, writer, start, seed, detail, doc }) =>
  [
    `${kind} in ${writer} on ${start}: ${detail}`,
    seed === undefined ? '' : `Run it alone: FUZZ_SEED=${seed} FUZZ_COUNT=1 node --test packages/text/writers-fuzz.test.mjs`,
    `The doc, shrunk: ${JSON.stringify({ blocks: doc })}`,
  ].join('\n');

test('random valid docs go through every writer with no throw, no hang and no word lost', async () => {
  assert.ok(seeds.length > 0 && seeds.every(Number.isSafeInteger), `FUZZ_SEED and FUZZ_COUNT take whole numbers, got ${from} and ${process.env.FUZZ_COUNT}`);
  const result = await runInWorker({ seeds });
  if (result.hang) {
    const { start, seed } = result.hang;
    const hangs = async (doc) => (await runInWorker({ docs: [doc] }, SHRINK_HANG_MS)).hang !== undefined;
    const doc = await shrink(randomDoc(seed), hangs, SHRINK_HANG_TRIES);
    assert.fail(report({ kind: 'a hang', writer: 'a writer', start, seed, detail: `no end in ${HANG_MS / 1000} s`, doc }));
  }
  if (result.fail) assert.fail(report(result.fail));
  assert.equal(result.done, seeds.length);
  // No skip-pass: the docs hold nearly every block type the schema names.
  if (from === undefined) assert.ok(result.types.length >= 70, `the docs hold only ${result.types.length} block types: ${result.types.join(', ')}`);
});

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value: ` ${value} ` }] });
const DOC = [para('Kvorbel'), { type: 'section', blocks: [para('Plumvex'), para('Zindrak')] }, para('Plumvex')];
// Writers broken on purpose: one writes the doc's JSON without one word, one throws.
const drops = { name: 'drops a word', writes: 'text', write: (blocks) => ({ output: JSON.stringify(blocks).replaceAll('Zindrak', '') }) };
const throws = { name: 'throws', writes: 'text', write: () => { throw new Error('a writer broken on purpose'); } };

test('a writer that loses a word or throws fails the doc, shrunk to the block that holds the word', async () => {
  const lost = checkDoc(DOC, [drops]);
  assert.equal(lost.kind, 'a lost word');
  assert.match(lost.detail, /^Zindrak at \/blocks\/1\/blocks\/1\/content\/0\/value$/);
  const small = await shrink(DOC, (doc) => checkDoc(doc, [drops])?.writer === 'drops a word');
  assert.deepEqual(small, [{ type: 'section', blocks: [para('Zindrak')] }]);
  assert.match(report({ ...lost, start: 'seed 5', seed: 5, doc: small }), /on seed 5: Zindrak at .*\nRun it alone: FUZZ_SEED=5 FUZZ_COUNT=1 .*\nThe doc, shrunk: \{"blocks":\[\{"type":"section"/);
  assert.equal(checkDoc(DOC, [throws]).kind, 'a throw');
  assert.equal(checkDoc(DOC), null, 'every real writer keeps these words');
});
