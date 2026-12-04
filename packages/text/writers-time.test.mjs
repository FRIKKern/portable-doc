// Every writer in the registry (scripts/lib/writers.mjs) writes a big doc inside a CPU budget, and
// its time grows near linearly with the doc. A writer that builds its output by rebuilding a growing
// string, re-reads the doc for each footnote or escapes the whole output once per block passes every
// shared case and hangs on a 500-page manual. Three docs: 20,000 top-level blocks cycled from the
// shared cases in fixtures/; one table of 2,000 rows by 20 columns; and 5,000 sections, each with a
// footnote marker and a #link to another section, then one footnote block of 5,000 notes. Each
// writer writes each under its budget, and its time on 20,000 blocks is under three times its time
// on 10,000 (a quadratic writer takes four). scripts/lib/huge-inputs.mjs holds the long lists a
// writer once spread into a call; this file holds only the time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';

// CPU ms for one write of one doc; CI takes about 2.5 times what a Mac does. A writer whose work is
// linear and still needs more gets its own row, with the reason.
const DEFAULT_MS = 2000;
const BUDGET_MS = {
  // Its registry write reads the Markdown back too (fromMarkdown), so each doc is written and parsed:
  // about 3.2 s on a Mac for 20,000 blocks, so about 8 s on CI.
  'round-trip Markdown': 12000,
};
// A writer over its budget, or growing faster than near linear, that cannot be fixed in the same
// change: [why, the task that fixes it]. The list only shrinks: it holds at most EXCUSED_MOST rows,
// and a writer that passes again fails until its row is taken off.
const EXCUSED = {};
const EXCUSED_MOST = 0;
// Doubling the doc may cost at most this many times the CPU time; a quadratic writer costs four.
const GROWTH = 3;

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));

// The shared cases' top-level blocks, but the few over 2,000 bytes of JSON (a generated case of
// thousands of items): cycled, they would make the doc a few huge lists rather than many blocks.
const POOL = (await fixtureCases()).flatMap((c) => (Array.isArray(c.blocks) ? c.blocks : [])).filter((b) => isMap(b) && JSON.stringify(b).length <= 2000);
const mixed = (n) => many(n, (i) => POOL[i % POOL.length]);
const HALF = mixed(10000);
const DOCS = {
  '20,000 mixed blocks': mixed(20000),
  'a table of 2,000 rows by 20 columns': [{ type: 'table', head: many(20, (c) => [t(`Column ${c}`)]), rows: many(2000, (r) => many(20, (c) => [t(`r${r} c${c}`)])) }],
  '5,000 footnotes and 5,000 #links': [
    ...many(5000, (i) => [
      { id: `s${i}`, type: 'heading', level: 2, content: [t(`Section ${i}`)] },
      { type: 'paragraph', content: [t(`Claim ${i}[${i + 1}], `), t(`see section ${(i * 7) % 5000}`, [{ type: 'link', href: `#s${(i * 7) % 5000}` }])] },
    ]).flat(),
    { type: 'footnote', notes: many(5000, (i) => ({ text: `Note ${i}, kept by hand.` })) },
  ],
};

/** CPU microseconds (user + system) that `work` used. */
function cpu(work) {
  const started = process.cpuUsage();
  work();
  const { user, system } = process.cpuUsage(started);
  return user + system;
}

/**
 * Fail, naming `name`, when writing `big` (twice the blocks of `half`) takes GROWTH times the CPU of
 * writing `half` or more. A miss is measured twice more, each size keeping its least time, so one
 * garbage collection landing in the big write does not fail a linear writer. Returns the big write's
 * first time, for its budget.
 */
function nearLinear(name, write, half, big) {
  let small = cpu(() => write(half));
  let large = cpu(() => write(big));
  const first = large;
  for (let retry = 0; retry < 2 && large >= GROWTH * small; retry++) {
    small = Math.min(small, cpu(() => write(half)));
    large = Math.min(large, cpu(() => write(big)));
  }
  const ms = (us) => Math.round(us / 1000);
  assert.ok(large < GROWTH * small, `${name}: ${big.length} blocks took ${ms(large)} ms of CPU, ${half.length} took ${ms(small)} ms: doubling the doc must cost under ${GROWTH} times, as a writer linear in its input does. Fix: build the output once (push parts, join at the end), not by rebuilding or re-reading it per block`);
  return first;
}

/** Each writer's failures: [writer, what failed]. */
function failures(writer) {
  const write = (blocks) => writer.write(blocks);
  const limit = BUDGET_MS[writer.name] ?? DEFAULT_MS;
  const failed = [];
  const check = (what, run) => {
    try {
      run();
    } catch (e) {
      failed.push([writer.name, `${what}: ${e.message}`]);
    }
  };
  write(POOL); // warm the writer up, so the first measure is not the compiler's
  const [mixedName, ...rest] = Object.keys(DOCS);
  check(mixedName, () => withinBudget(limit, nearLinear(writer.name, write, HALF, DOCS[mixedName]), `${writer.name} on ${mixedName}`));
  for (const name of rest) check(name, () => withinBudget(limit, cpu(() => write(DOCS[name])), `${writer.name} on ${name}`));
  return failed;
}

/** What is wrong with the EXCUSED rows: each a reason of three words or more and a task id. */
const excusedProblems = (rows) =>
  Object.entries(rows).flatMap(([name, row]) => {
    const [why, task] = Array.isArray(row) ? row : [];
    return typeof why === 'string' && why.trim().split(/\s+/).length >= 3 && /^task-[0-9a-f]{16}$/.test(task ?? '') ? [] : [`${name}: give [why, task id]`];
  });

test('the table and footnote docs are valid docs, and the mixed one is many blocks of many kinds', () => {
  // The mixed doc is not one: its cases, put side by side and cycled, repeat block ids.
  for (const [name, blocks] of Object.entries(DOCS).slice(1)) assert.ok(validate({ blocks }).ok, `${name} is not a valid doc`);
  assert.ok(POOL.length > 300, `${POOL.length} shared blocks to cycle`);
  assert.ok(new Set(POOL.map((b) => b.type)).size > 30, 'the shared blocks hold over 30 block types');
});

test('every writer writes each big doc within its CPU budget, in time near linear in the doc', () => {
  const names = new Set(WRITERS.map((w) => w.name));
  assert.ok(WRITERS.length > 20, `${WRITERS.length} writers in the registry`);
  assert.deepEqual(Object.keys(BUDGET_MS).filter((n) => !names.has(n)), [], 'a budget row names no writer in the registry. Fix: take it off BUDGET_MS');
  const failed = WRITERS.flatMap(failures);
  const failing = new Set(failed.map(([name]) => name));
  assert.deepEqual(failed.filter(([name]) => !Object.hasOwn(EXCUSED, name)), [], 'a writer over its CPU budget or growing faster than near linear. Fix: make it linear; else a BUDGET_MS row with why, or an EXCUSED row with why and its task');
  assert.deepEqual(Object.keys(EXCUSED).filter((name) => !failing.has(name)), [], 'an excused writer passes now. Fix: take its row off EXCUSED, and lower EXCUSED_MOST');
});

test('each EXCUSED row has a reason and a task id, and the list only shrinks', () => {
  assert.deepEqual(excusedProblems(EXCUSED), []);
  assert.ok(Object.keys(EXCUSED).length <= EXCUSED_MOST, `EXCUSED holds ${Object.keys(EXCUSED).length} rows, at most ${EXCUSED_MOST}: the list only shrinks`);
  assert.deepEqual(excusedProblems({ a: ['too short', 'task-0123456789abcdef'], b: ['three words here'], c: 'no row' }), ['a: give [why, task id]', 'b: give [why, task id]', 'c: give [why, task id]']);
});

test('a writer that rebuilds its output for each block fails, naming it', () => {
  // Each block adds a line, then the whole output so far is escaped again: quadratic in the blocks.
  const rebuilds = (blocks) => {
    let out = '';
    for (const b of blocks) out = `${out}${b.type}\n`.replace(/\0/g, '');
    return out;
  };
  assert.throws(() => nearLinear('rebuilding writer', rebuilds, HALF, DOCS['20,000 mixed blocks']), /rebuilding writer: 20000 blocks took \d+ ms of CPU, 10000 took/);
});
