// Every writer writes a big doc in time, and in time that grows with the doc, not with its square.
// huge-inputs.test.mjs holds a list spread into a call; this holds the writer that builds its output
// as a loop over a growing string, scans the doc again for each footnote, or rebuilds the whole
// output per block: fine on the shared cases, minutes on a 500-page manual. Each writer in the
// registry (scripts/lib/writers.mjs) writes three docs, 20,000 top-level blocks cycled from the shared
// cases, one table of 2,000 rows by 20 columns, and 5,000 footnotes with 5,000 #links, each within its
// CPU budget (scripts/lib/cpu-budget.mjs). And its time on the 20,000 blocks is under eight times its
// time on the first 5,000 of them, so four times the doc does not take sixteen times the work.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';

const BLOCKS = 20_000;
const DEFAULT_MS = 2_000;
// A writer's CPU budget per doc where the default is not enough, with why.
const LIMITS = {
  'round-trip Markdown': [
    25_000,
    'it decides each block by doing: writes it, reads it back through the Markdown reader and compares, then reads the whole doc back twice, so it parses each block about three times',
  ],
};
// Writers that miss their budget or grow faster than near-linear today, each [writer, why, task id].
// This list only shrinks: a row whose writer now passes fails, so it is dropped when its writer is fixed.
const EXCUSED = [];
// Under this many ms on the bigger doc, the growth check passes: a few ms of noise is no square.
const FLOOR_MS = 100;
// The growth check sets a doc SPREAD times as big against its first part: linear work takes SPREAD
// times as long, a square SPREAD * SPREAD. GROWTH sits halfway between on a log scale, a factor 2
// from each. A spread of 2 left only a factor 1.5 (2, 3, 4): one collection pause on a busy runner
// tripled a time (HTML once: 47 ms on 10,000 blocks, 143 ms on 20,000; Slack 142 ms and 435 ms).
const SPREAD = 4;
const GROWTH = 8;
// Rounds of the growth check before it fails, the best time of each size kept: a collection pause
// can slow one run, a square slows every one.
const ROUNDS = 5;

const t = (value) => [{ type: 'text', value }];
// By this thread's CPU, which runs the writer (scripts/lib/thread-cpu.mjs): the whole process's also counts V8's
// compiler and collector threads, whose share grows with the heap and the runner's load.
const cpuMs = (work) => threadMicros(work) / 1000;

// Each block, its ids made its own for the `round`-th time it is in the doc.
const renamed = (x, round) =>
  Array.isArray(x)
    ? x.map((y) => renamed(y, round))
    : x && typeof x === 'object'
      ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'id' && typeof v === 'string' ? `${v}-${round}` : renamed(v, round)]))
      : x;

// The shared cases' top-level blocks, but the few huge ones (a 1,000-item list is its own test's), cycled to `n`.
const pool = (await fixtureCases()).flatMap((c) => c.blocks).filter((b) => b && typeof b === 'object' && JSON.stringify(b).length <= 4_000);
const mixed = (n, from = pool) => Array.from({ length: n }, (_, i) => renamed(from[i % from.length], Math.floor(i / from.length)));

const PART = mixed(BLOCKS / SPREAD);
const WHOLE = mixed(BLOCKS);
const WHOLE_NAME = `${BLOCKS.toLocaleString('en')} mixed blocks`;
const DOCS = {
  [WHOLE_NAME]: WHOLE,
  'a table of 2,000 rows by 20 columns': [
    { type: 'table', head: Array.from({ length: 20 }, (_, c) => t(`Column ${c + 1}`)), rows: Array.from({ length: 2_000 }, (_, r) => Array.from({ length: 20 }, (_, c) => t(`r${r + 1} c${c + 1}`))) },
  ],
  '5,000 footnotes and 5,000 #links': notesDoc(5_000),
};

/** `n` sections, each a heading and a paragraph with a footnote marker [i] and a #link to another section, then one footnote block of `n` notes. */
function notesDoc(n) {
  const sections = Array.from({ length: n }, (_, i) => [
    { type: 'heading', level: 2, id: `s-${i + 1}`, text: `Section ${i + 1}` },
    { type: 'paragraph', content: [...t(`Point ${i + 1}[${i + 1}] goes on to `), { type: 'link', href: `#s-${n - i}`, children: t(`section ${n - i}`) }, ...t('.')] },
  ]);
  return [...sections.flat(), { type: 'footnote', notes: Array.from({ length: n }, (_, i) => ({ id: `fn${i + 1}`, text: `Note ${i + 1}.` })) }];
}

/**
 * Fails naming `name` when `write` on `big` takes GROWTH times or more its time on `small` (its first 1/SPREAD),
 * once over `floor` ms: the best time of each over up to ROUNDS rounds. `bigMs`, a time already
 * measured on `big`, is its first. `measure` runs a write and returns its cost: CPU ms by default.
 */
function nearLinear(name, write, small, big, { floor = FLOOR_MS, bigMs, measure = cpuMs } = {}) {
  write(small.slice(0, 500));
  let a = Infinity;
  let b = bigMs ?? Infinity;
  for (let round = 1; round <= ROUNDS; round++) {
    a = Math.min(a, measure(() => write(small)));
    if (round > 1 || bigMs === undefined) b = Math.min(b, measure(() => write(big)));
    if (b < floor || b < GROWTH * a) return;
  }
  assert.fail(`${name}: ${Math.round(a)} ms of CPU on ${small.length} blocks, ${Math.round(b)} ms on ${big.length}; ${big.length / small.length} times the blocks may take under ${GROWTH} times as long`);
}

/** Every check this test makes of `writer`: each doc within its budget, then near-linear growth. */
function holds(writer) {
  const limit = LIMITS[writer.name]?.[0] ?? DEFAULT_MS;
  // Warm: the first run of a writer compiles it, which is no part of its growth.
  writer.write(PART.slice(0, 500));
  const took = {};
  for (const [what, blocks] of Object.entries(DOCS)) {
    took[what] = cpuMs(() => writer.write(blocks));
    withinBudget(limit, took[what] * 1000, `${writer.name} on ${what}`);
  }
  nearLinear(writer.name, writer.write, PART, WHOLE, { bigMs: took[WHOLE_NAME] });
}

test('the docs are as big as they say', () => {
  assert.ok(pool.length >= 50, `the shared cases give ${pool.length} blocks to cycle`);
  assert.equal(WHOLE.length, BLOCKS);
  assert.ok(new Set(WHOLE.map((b) => b.type)).size >= 20, 'the mixed doc holds many kinds of block');
  assert.equal(DOCS['a table of 2,000 rows by 20 columns'][0].rows.flat().length, 40_000);
  const notes = DOCS['5,000 footnotes and 5,000 #links'];
  assert.equal(notes.at(-1).notes.length, 5_000);
  assert.equal(notes.filter((b) => b.content?.some((n) => n.type === 'link' && n.href.startsWith('#'))).length, 5_000);
});

test('each LIMITS and EXCUSED row names a writer and says why, and each EXCUSED row its task', () => {
  const names = new Set(WRITERS.map((w) => w.name));
  for (const [name, [ms, why]] of Object.entries(LIMITS)) {
    assert.ok(names.has(name), `LIMITS: ${name} is no writer`);
    assert.ok(Number.isFinite(ms) && ms > DEFAULT_MS, `LIMITS: ${name} is over the default ${DEFAULT_MS} ms, or needs no row`);
    assert.ok(typeof why === 'string' && why.trim().split(/\s+/).length >= 3, `LIMITS: ${name} says why in at least three words`);
  }
  for (const [name, why, task] of EXCUSED) {
    assert.ok(names.has(name), `EXCUSED: ${name} is no writer`);
    assert.ok(typeof why === 'string' && why.trim().split(/\s+/).length >= 3, `EXCUSED: ${name} says why in at least three words`);
    assert.match(task ?? '', /^task-[0-9a-f]{16}$/, `EXCUSED: ${name} names the task that fixes it`);
  }
  assert.equal(new Set(EXCUSED.map(([name]) => name)).size, EXCUSED.length, 'EXCUSED: one row a writer');
});

test('a writer that rebuilds its output per block fails, named', () => {
  // The check itself, fed a cost that does not move: each writer counts the characters it copies, so a square
  // costs 16 times as much on 4 times the blocks on every run. Timed in CPU ms, the planted square took about 12
  // to 16 times as long, and one round where a pause slowed the small doc put it under 8, which passes the check
  // (a real writer gets the benefit of the doubt), so the planted square passed now and then and main went red.
  let copied = 0;
  const measure = (work) => {
    copied = 0;
    work();
    return copied;
  };
  const para = (n) => Array.from({ length: n }, (_, i) => ({ type: 'paragraph', text: `Paragraph number ${i} of the planted doc, long enough to count.` }));
  // Each block appended, then the whole output so far copied again: the square of the doc.
  const rebuilds = (blocks) => {
    let out = '';
    for (const b of blocks) {
      out = `${out}${b.type} ${b.text ?? ''}\n`;
      copied += out.length;
    }
    return out;
  };
  assert.throws(() => nearLinear('planted', rebuilds, para(4_000 / SPREAD), para(4_000), { floor: 20, measure }), /^AssertionError.*planted: .* 4 times the blocks may take under 8 times/s);
  // The same doc written once, by a join, copies each character once, and passes.
  const joined = (blocks) => {
    const out = blocks.map((b) => `${b.type} ${b.text}`).join('\n');
    copied += out.length;
    return out;
  };
  nearLinear('joined', joined, para(4_000 / SPREAD), para(4_000), { floor: 20, measure });
});

for (const writer of WRITERS) {
  const excused = EXCUSED.find(([name]) => name === writer.name);
  const limit = LIMITS[writer.name]?.[0] ?? DEFAULT_MS;
  test(`${writer.name} writes each big doc within ${limit.toLocaleString('en')} ms of CPU, growing near-linearly`, () => {
    if (!excused) return holds(writer);
    assert.throws(() => holds(writer), undefined, `${writer.name} now passes: drop its EXCUSED row (${excused[2]})`);
  });
}
