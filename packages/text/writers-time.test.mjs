// Every writer writes a big doc within a CPU budget, and in time that grows near linearly with the
// doc. A writer that builds its output by rebuilding a growing string, re-scans the doc for each
// footnote, or escapes the whole output again for each block runs fine on the shared cases and
// takes minutes on a 500-page manual; this test fails first, naming it. The docs: 20,000 mixed
// top-level blocks (the shared cases' blocks, cycled), one table of 2,000 rows by 20 columns, and
// 5,000 footnotes with 5,000 #links to 5,000 headings. The writers: each in the registry
// (scripts/lib/writers.mjs). Time is CPU time (scripts/lib/cpu-budget.mjs), never wall time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';

// CPU ms a writer may spend on each big doc. CI's machines take about 2 to 2.6 times a laptop's.
const DEFAULT_MS = 2_000;
// Writers allowed more than the default, each with why.
const LIMITS = {
  'round-trip Markdown': [
    15_000,
    'round-trip mode writes each block, reads it back to check it says the same and falls back to a portabledoc fence where not, and the registry writer then reads the whole output back: about 4 s on a laptop for 20,000 blocks, linear',
  ],
};
// Doubling the doc must take less than this many times the CPU: linear is 2, quadratic 4.
const GROWTH = 3;
// Writers that miss their budget or grow faster, each [why, the task that fixes it]. This list only
// shrinks: each row must still fail in this run.
const EXCUSED = {};

const TASK_ID = /^task-[0-9a-f]{16}$/;
/** The rows of an excused list that lack a reason or a task id, by writer name. */
const badRows = (excused) => Object.entries(excused).filter(([, row]) => !Array.isArray(row) || typeof row[0] !== 'string' || !row[0].trim() || !TASK_ID.test(row[1] ?? '')).map(([name]) => name);

const t = (value) => ({ type: 'text', value });
const cpuMs = (work) => {
  const started = process.cpuUsage();
  work();
  const { user, system } = process.cpuUsage(started);
  return (user + system) / 1000;
};

/** n top-level blocks: the shared cases' blocks under 2,000 bytes of JSON, cycled, each block's ids ending in its place (cases share ids). */
async function mixedOf() {
  const pool = [];
  for (const { blocks } of await fixtureCases()) for (const b of Array.isArray(blocks) ? blocks : []) if (JSON.stringify(b).length < 2_000) pool.push(JSON.stringify(b));
  return (n) => Array.from({ length: n }, (_, i) => JSON.parse(pool[i % pool.length], (k, v) => (k === 'id' && typeof v === 'string' ? `${v}-b${i}` : v)));
}

const COLUMNS = 20;
const TABLE = [{ type: 'table', head: Array.from({ length: COLUMNS }, (_, c) => [t(`Column ${c}`)]), rows: Array.from({ length: 2_000 }, (_, r) => Array.from({ length: COLUMNS }, (_, c) => [t(`r${r} c${c}`)])) }];

const NOTES = 5_000;
const FOOTNOTES = [];
for (let i = 0; i < NOTES; i++) {
  FOOTNOTES.push({ type: 'heading', level: 2, content: [t(`Part ${i}`)] });
  FOOTNOTES.push({ type: 'paragraph', content: [t(`A claim[${i + 1}], and `), { type: 'text', value: 'a link back', marks: [{ type: 'link', href: `#part-${(i * 7) % NOTES}` }] }] });
}
FOOTNOTES.push({ type: 'footnote', notes: Array.from({ length: NOTES }, (_, i) => ({ text: `Note ${i + 1}, kept by hand.` })) });

/**
 * Fail, naming the writer, when its time on `big` (twice `small`) is GROWTH or more times its time on
 * `small`. A first look past it is measured once more and the least of each kept, so one pause for
 * garbage collection is no failure; a writer that is truly quadratic fails both looks.
 */
function holdLinear(name, write, small, big) {
  let [a, b] = [cpuMs(() => write(small)), cpuMs(() => write(big))];
  if (b >= GROWTH * a) [a, b] = [Math.min(a, cpuMs(() => write(small))), Math.min(b, cpuMs(() => write(big)))];
  assert.ok(b < GROWTH * a, `${name}: ${Math.round(b)} ms of CPU for ${big.length} blocks, ${Math.round(a)} ms for ${small.length}: ${(b / a).toFixed(1)} times, not under ${GROWTH}`);
  return b;
}

test('the big docs are valid, so a writer owes them its output', async () => {
  const mixed = await mixedOf();
  for (const [name, blocks] of [['mixed', mixed(20_000)], ['table', TABLE], ['footnotes', FOOTNOTES]]) {
    const r = validate({ blocks });
    assert.ok(r.ok, `${name}: ${JSON.stringify(r.errors?.slice(0, 3))}`);
  }
});

test('every writer writes the big docs within its CPU budget, in time near linear in the doc', async () => {
  const mixed = await mixedOf();
  const [m10, m20] = [mixed(10_000), mixed(20_000)];
  const failed = [];
  for (const w of WRITERS) {
    const limit = LIMITS[w.name]?.[0] ?? DEFAULT_MS;
    try {
      withinBudget(limit, cpuMs(() => w.write(TABLE)) * 1000, `${w.name}, 2,000 rows by ${COLUMNS} columns`);
      withinBudget(limit, cpuMs(() => w.write(FOOTNOTES)) * 1000, `${w.name}, ${NOTES} footnotes and #links`);
      withinBudget(limit, holdLinear(w.name, w.write, m10, m20) * 1000, `${w.name}, 20,000 mixed blocks`);
      if (w.name in EXCUSED) failed.push(`${w.name} is on EXCUSED but kept its budget: drop its row`);
    } catch (e) {
      if (!(w.name in EXCUSED)) failed.push(e.message);
    }
  }
  assert.deepEqual(failed, []);
});

test('a writer that rebuilds its output for each block fails, named', () => {
  const para = (n) => Array.from({ length: n }, (_, i) => ({ type: 'paragraph', content: [t(`Line ${i}`)] }));
  // Escapes the whole output so far again for each block, as a writer re-escaping per block would.
  const rebuilds = (blocks) => {
    let out = '';
    for (const b of blocks) out = `${out}${b.content[0].value}\n`.split('\n').map((l) => l.replace(/&/g, '&amp;')).join('\n');
    return out;
  };
  assert.throws(() => holdLinear('per-block rebuild', rebuilds, para(2_000), para(4_000)), /per-block rebuild: /);
});

test('each EXCUSED row has a reason and a task id, and each LIMITS row a reason', () => {
  assert.deepEqual(badRows(EXCUSED), []);
  assert.deepEqual(badRows({ 'no task': ['too slow', ''], 'no reason': [' ', 'task-0123456789abcdef'] }), ['no task', 'no reason'], 'the row check itself catches a bad row');
  const names = new Set(WRITERS.map((w) => w.name));
  for (const name of [...Object.keys(EXCUSED), ...Object.keys(LIMITS)]) assert.ok(names.has(name), `${name} is no writer in scripts/lib/writers.mjs`);
  for (const [name, [ms, why]] of Object.entries(LIMITS)) assert.ok(ms > DEFAULT_MS && typeof why === 'string' && why.trim(), `${name}: a higher limit with why`);
});
