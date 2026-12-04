// Every writer in the registry (scripts/lib/writers.mjs) writes three big docs inside a CPU budget,
// and its time grows about as its doc does. The shared cases are small, so a writer that rebuilds
// its whole output for each block, re-scans the doc for each footnote, or looks up each #link in a
// list passes them and takes minutes on a 500-page manual; here it fails, naming the writer, the
// doc and its time. The docs: 20,000 top-level blocks cycled from the shared cases (fixtures/);
// one table of 2,000 rows by 20 columns; 5,000 sections, each with a footnote marker and a #link to
// another section, and one footnote block of 5,000 notes. Growth: doubling the mixed doc from
// 10,000 to 20,000 blocks must less than triple the time; a quadratic writer quadruples it.
// Timed in CPU (cpu-budget.mjs), so a busy CI machine does not move it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';

// CPU ms for one write of one doc. A writer whose work is linear and still needs more gets its own
// row here, with why, instead of a raised default. CI runs about 2.5 times the build Mac's CPU ms.
const DEFAULT_MS = 2000;
const BUDGET_MS = {
  // It writes each block, then reads it back, validates it and compares it with the block, to choose
  // between Markdown and a portabledoc fence: linear, but ten times a plain writer's work (about
  // 4,500 ms on the build Mac for 20,000 blocks).
  'round-trip Markdown': [15_000, 'it reads back, validates and compares each block it writes'],
};
// Writers that fail here, each [why, the task that fixes it]. This list only shrinks: each must still fail.
const EXCUSED = {};

// A shared case's top-level block of more JSON than this is left out of the mixed doc: the deep and
// the 1,000-item text-work cases, cycled, would make it hundreds of megabytes, not a manual.
const MAX_BLOCK_JSON = 4000;
// Under this many ms on 10,000 blocks, the growth check compares with this instead: a pause for
// garbage collection is noise at that size.
const NOISE_MS = 50;

const t = (value) => ({ type: 'text', value });
const pool = [];
const seen = new Set();
for (const { blocks } of await fixtureCases()) {
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const json = JSON.stringify(block);
    if (json.length <= MAX_BLOCK_JSON && !seen.has(json)) {
      seen.add(json);
      pool.push(block);
    }
  }
}
const mixed = (n) => Array.from({ length: n }, (_, i) => pool[i % pool.length]);

const cells = (r) => Array.from({ length: 20 }, (_, c) => [t(r < 0 ? `Column ${c + 1}` : `Row ${r + 1} cell ${c + 1}`)]);
const table = [{ type: 'table', head: cells(-1), rows: Array.from({ length: 2000 }, (_, r) => cells(r)) }];

const NOTES = 5000;
const notes = [];
for (let n = 1; n <= NOTES; n++) {
  notes.push(
    { type: 'heading', level: 2, id: `section-${n}`, content: [t(`Section ${n}`)] },
    { type: 'paragraph', content: [t(`Point ${n}[${n}], as in `), { type: 'text', value: `section ${NOTES + 1 - n}`, marks: [{ type: 'link', href: `#section-${NOTES + 1 - n}` }] }, t('.')] },
  );
}
notes.push({ type: 'footnote', notes: Array.from({ length: NOTES }, (_, i) => ({ text: `Note ${i + 1}, kept by hand.` })) });

// In this order: the two small docs warm the writer up before the growth is measured.
const DOCS = [
  ['a table of 2,000 rows by 20 columns', table],
  ['5,000 footnotes and 5,000 #links', notes],
  ['10,000 mixed blocks', mixed(10_000)],
  ['20,000 mixed blocks', mixed(20_000)],
];

/** The CPU ms one write of `blocks` takes; the output must be a string. */
function cpuMs(writer, blocks) {
  const started = process.cpuUsage();
  const { output } = writer.write(blocks);
  const { user, system } = process.cpuUsage(started);
  assert.equal(typeof output, 'string', `${writer.name}: wrote no string`);
  return (user + system) / 1000;
}

/** Each budget and growth failure of one writer, as a line. */
function failures(writer) {
  const limit = BUDGET_MS[writer.name]?.[0] ?? DEFAULT_MS;
  const out = [];
  const ms = {};
  for (const [name, blocks] of DOCS) {
    ms[name] = cpuMs(writer, blocks);
    try {
      withinBudget(limit, ms[name] * 1000, `${writer.name} on ${name}`);
    } catch (e) {
      out.push(e.message);
    }
  }
  const small = ms['10,000 mixed blocks'];
  const big = ms['20,000 mixed blocks'];
  if (big >= 3 * (small < NOISE_MS ? NOISE_MS : small)) out.push(`${writer.name}: ${Math.round(big)} ms on 20,000 blocks, ${Math.round(small)} ms on 10,000: more than three times for twice the doc`);
  return out;
}

test('the mixed doc is drawn from many shared cases, and the big docs are as large as named', () => {
  assert.ok(pool.length >= 100, `only ${pool.length} distinct top-level blocks of ${MAX_BLOCK_JSON} bytes or less in fixtures/`);
  assert.equal(DOCS[3][1].length, 20_000);
  assert.equal(table[0].rows.length * table[0].rows[0].length, 40_000);
  assert.equal(notes.at(-1).notes.length, NOTES);
});

test('each budget row and each EXCUSED row names a writer and says why; an EXCUSED row also names its task', () => {
  const names = new Set(WRITERS.map((w) => w.name));
  for (const [name, [ms, why]] of Object.entries(BUDGET_MS)) {
    assert.ok(names.has(name), `BUDGET_MS row ${name}: no such writer in scripts/lib/writers.mjs`);
    assert.ok(ms > DEFAULT_MS && typeof why === 'string' && why.trim(), `BUDGET_MS row ${name}: needs a limit over the default and a reason`);
  }
  for (const [name, [why, task]] of Object.entries(EXCUSED)) {
    assert.ok(names.has(name), `EXCUSED row ${name}: no such writer in scripts/lib/writers.mjs`);
    assert.ok(typeof why === 'string' && why.trim(), `EXCUSED row ${name}: needs a reason`);
    assert.match(task ?? '', /^task-[0-9a-f]{16}$/, `EXCUSED row ${name}: needs the id of the task that fixes it`);
  }
});

for (const writer of WRITERS) {
  test(`${writer.name} writes each big doc within its CPU budget, and twice the doc in less than three times the time`, () => {
    const failed = failures(writer);
    if (writer.name in EXCUSED) assert.ok(failed.length, `${writer.name} is on EXCUSED but is within its budget now: take it off the list`);
    else assert.deepEqual(failed, []);
  });
}
