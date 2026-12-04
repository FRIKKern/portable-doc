// Every writer writes a big doc inside a CPU budget, and in time that grows near linearly with the
// doc. The shared cases are small, so a writer that rebuilds its whole output for each block,
// re-scans the doc for each footnote, or escapes the output again per line passes them and takes
// minutes on a 500-page manual. The docs, built in memory: 20,000 top-level blocks of the shared
// cases cycled (each id made its own), one table of 2,000 rows by 20 columns, and 5,000 headings
// each with a paragraph holding a footnote marker and a #link to another heading, under one
// footnote block of 5,000 notes. Each writer in the registry (scripts/lib/writers.mjs) writes
// each doc in CPU time (scripts/lib/cpu-budget.mjs) under its limit, and its time on the 20,000
// blocks is under three times its time on their first 10,000: doubling a doc that a writer
// handles in linear time doubles its time; a quadratic one quadruples it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';

// CPU ms for one doc. CI uses about 2 to 2.6 times the CPU a fast laptop does; the default leaves
// that room over the slowest writer here (about 400 ms on a laptop). A writer that needs more, and
// is still linear, gets a row with why, never a raised default.
const DEFAULT_MS = 2000;
const BUDGET_MS = {
  // Writes each block alone and reads it back to see that it comes back, then reads the whole
  // Markdown back once more (packages/text/round-trip.js roundTrip), and the registry's row reads
  // its output back again: about 4,500 ms on a laptop for the 20,000 blocks, linear, and CI takes up to 2.6 times that.
  'round-trip Markdown': 15000,
};
const budget = (name) => BUDGET_MS[name] ?? DEFAULT_MS;
// Doubling the doc must take less than this many times the CPU.
const GROWTH = 3;

// Writers that miss their budget or grow faster than linear, each with why and the task that fixes
// it. This list only shrinks: a row whose writer now passes turns the test red.
const EXCUSED = {};

const BLOCKS = 20_000;
const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });

// A copy of a block with each id made its own, so the repeats never share one.
function copied(value, tag) {
  if (Array.isArray(value)) return value.map((v) => copied(v, tag));
  if (value === null || typeof value !== 'object') return value;
  const out = {};
  for (const [key, v] of Object.entries(value)) out[key] = key === 'id' && typeof v === 'string' ? `${v}-${tag}` : copied(v, tag);
  return out;
}

// The hand-written shared cases: the generated text-work ones are huge on their own, and the
// Markdown-read folders hold a few deep lists, not a mix.
const CASES = ['round-trip', 'valid', 'writers'];
const pool = (await fixtureCases()).filter((c) => CASES.includes(c.folder)).flatMap((c) => c.blocks);
const mixed = Array.from({ length: BLOCKS }, (_, i) => copied(pool[i % pool.length], `b${i}`));
const half = mixed.slice(0, BLOCKS / 2);

const COLUMNS = 20;
const table = [
  {
    type: 'table',
    head: Array.from({ length: COLUMNS }, (_, c) => [t(`Column ${c}`)]),
    rows: Array.from({ length: 2000 }, (_, r) => Array.from({ length: COLUMNS }, (_, c) => [t(`row ${r} cell ${c}`)])),
  },
];

const NOTES = 5000;
const notes = [];
for (let i = 0; i < NOTES; i++) {
  const to = (i * 7 + 3) % NOTES;
  notes.push(
    { type: 'heading', level: 2, id: `part-${i}`, content: [t(`Part ${i}`)] },
    { type: 'paragraph', content: [t(`Point ${i} holds[${i + 1}], as `), t(`part ${to}`, [{ type: 'link', href: `#part-${to}` }]), t(' says.')] },
  );
}
notes.push({ type: 'footnote', notes: Array.from({ length: NOTES }, (_, i) => ({ text: `Note ${i}, kept by hand.` })) });

const DOCS = { [`${BLOCKS} mixed blocks`]: mixed, 'a 2,000 by 20 table': table, [`${NOTES} footnotes and #links`]: notes };

/** CPU microseconds `work` takes. */
function cpu(work) {
  const started = process.cpuUsage();
  work();
  const { user, system } = process.cpuUsage(started);
  return user + system;
}

/**
 * Fail, naming `name`, when `write` takes `GROWTH` times or more the CPU on `large` that it takes
 * on `small` (half of it). A garbage collection can land in one run, so a pair over the line is
 * timed once more and the lower of each kept. Returns the CPU microseconds on `large`.
 */
function nearLinear(name, write, small, large) {
  let a = cpu(() => write(small));
  let b = cpu(() => write(large));
  if (b >= GROWTH * a) {
    a = Math.min(a, cpu(() => write(small)));
    b = Math.min(b, cpu(() => write(large)));
  }
  const ms = (us) => Math.round(us / 1000);
  assert.ok(b < GROWTH * a, `${name}: ${ms(b)} ms of CPU on ${large.length} blocks, ${ms(a)} ms on ${small.length}: ${(b / a).toFixed(1)} times, not near linear`);
  return b;
}

/** Hold a writer to its budget on every doc and to near-linear growth, or fail the first way it misses. The
 * table and the notes run first, so the writer is warm when the two mixed docs are timed against each other. */
function check(w) {
  const ms = budget(w.name);
  for (const [what, blocks] of Object.entries(DOCS)) if (blocks !== mixed) withinBudget(ms, cpu(() => w.write(blocks)), `${w.name} on ${what}`);
  withinBudget(ms, nearLinear(w.name, w.write, half, mixed), `${w.name} on ${BLOCKS} mixed blocks`);
}

test('the big docs are valid docs of the size they say', () => {
  for (const [what, blocks] of Object.entries(DOCS)) assert.deepEqual(validate({ blocks }).errors ?? [], [], what);
  assert.equal(mixed.length, BLOCKS);
  assert.ok(new Set(mixed.map((b) => b.type)).size >= 15, 'the mixed doc holds many kinds of block');
  assert.equal(table[0].rows.length * COLUMNS, 40_000);
});

for (const w of WRITERS) {
  test(`${w.name} writes the big docs inside ${budget(w.name)} ms of CPU each, in near-linear time`, () => {
    if (!EXCUSED[w.name]) return check(w);
    assert.throws(() => check(w), `${w.name} now passes: remove its EXCUSED row`);
  });
}

test('a writer that rebuilds its output for each block fails, named', () => {
  const rebuilds = (blocks) => {
    let out = '';
    for (const b of blocks) out = `${out}${b.type}\n`.replace(/\r/g, '');
    return { output: out };
  };
  assert.throws(() => nearLinear('rebuilds per block', rebuilds, half, mixed), /^AssertionError.*rebuilds per block: \d+ ms of CPU on 20000 blocks, \d+ ms on 10000: [\d.]+ times, not near linear/);
});

test('each EXCUSED and BUDGET_MS row names a writer of the registry, and each EXCUSED row says why and names a task', () => {
  const names = new Set(WRITERS.map((w) => w.name));
  for (const name of [...Object.keys(EXCUSED), ...Object.keys(BUDGET_MS)]) assert.ok(names.has(name), `${name}: no writer of that name`);
  for (const [name, row] of Object.entries(EXCUSED)) {
    assert.ok(typeof row.why === 'string' && row.why.trim().length > 10, `${name}: EXCUSED row has no why`);
    assert.match(row.task ?? '', /^task-[0-9a-f]{16}$/, `${name}: EXCUSED row names no task`);
  }
  for (const [name, ms] of Object.entries(BUDGET_MS)) assert.ok(Number.isInteger(ms) && ms > DEFAULT_MS, `${name}: a row only raises the default`);
});
