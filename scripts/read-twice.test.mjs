// A CPU budget reads once more before it fails (scripts/lib/cpu-budget.mjs, decision 0025): a machine slow for a
// moment passes, work that is slow both times fails, and so does work whose second run had less to do.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTwice, underBudget } from './lib/cpu-budget.mjs';
import { threadCpu, threadMicrosSince } from './lib/thread-cpu.mjs';

/** Spend `ms` of this thread's CPU. */
function burn(ms) {
  const started = threadCpu();
  while (threadMicrosSince(started) < ms * 1000);
}

/** A `read` that gives each of `list` (ms) in turn, and counts how often it was asked. */
function readings(...list) {
  const read = () => ({ used: list[read.asked] * 1000, run: ++read.asked });
  read.asked = 0;
  return read;
}
const usual = { slowdown: () => 1, say: () => {} };

test('a reading inside the budget is taken once', () => {
  const read = readings(149, 1);
  assert.equal(readTwice(100, read, '', usual).run, 1);
  assert.equal(read.asked, 1);
});

test('a slow first reading passes on the second, which is the one returned, and says so', () => {
  const read = readings(151, 149);
  const said = [];
  assert.equal(readTwice(100, read, 'labels', { ...usual, say: (line) => said.push(line) }).run, 2);
  assert.deepEqual(said, ['cpu-budget: labels: 151 ms the first time, allowed 150 ms; 149 ms the second, which counts']);
});

test('slow both times fails after two readings, and names both', () => {
  const read = readings(151, 160, 1);
  assert.throws(() => readTwice(100, read, 'labels', usual), {
    message: 'labels: 160 ms of CPU, budget 100 ms (allowed 150 ms: 1.5x headroom, runner slowdown 1.00x), read twice: 151 ms the first time, allowed 150 ms',
  });
  assert.equal(read.asked, 2);
});

test('the second reading is judged by the machine as it is then, not as it was at the first', () => {
  const slowdowns = [2, 1];
  assert.throws(() => readTwice(100, readings(301, 200), '', { ...usual, slowdown: () => slowdowns.shift() }), /200 ms of CPU, budget 100 ms \(allowed 150 ms: .*301 ms the first time, allowed 300 ms/);
});

test('a second reading under a quarter of the first fails: that was not the same work', () => {
  assert.equal(readTwice(100, readings(400, 100), '', usual).run, 2);
  assert.throws(() => readTwice(100, readings(401, 100), 'fix', usual), /^AssertionError.*fix: read twice: 401 ms the first time, allowed 150 ms; 100 ms the second, too little to be the same work\./s);
});

// A budget of 22 ms allows 33 to 99 ms, by the runner (HEADROOM, MAX_SLOWDOWN): 105 ms is over it and 28 ms is under it on every machine.
const BUDGET = 22;
const SLOW = 105;
const QUICK = 28;

test('underBudget, on real CPU: a slow first run passes with what the second returned; slow twice fails', () => {
  let runs = 0;
  const slowOnce = () => {
    burn(runs++ ? QUICK : SLOW);
    return runs;
  };
  assert.equal(underBudget(BUDGET, slowOnce, 'slow once'), 2);
  runs = 0;
  assert.throws(() => underBudget(BUDGET, () => void (runs++, burn(SLOW)), 'slow'), /slow: \d+ ms of CPU, budget 22 ms .*, read twice: \d+ ms the first time/);
  assert.equal(runs, 2);
});

test('work that edits its input gets a new one for each run from `before`, untimed; without it, a square would pass on the second', () => {
  let list;
  const build = () => {
    burn(SLOW);
    list = [1, 2, 3];
  };
  // Slow while there is something in the list, as a fix that edits a doc in place is.
  const empties = () => {
    if (list.length) burn(SLOW);
    return list.splice(0).length;
  };
  assert.throws(() => underBudget(BUDGET, empties, 'empties', { before: build }), /empties: \d+ ms of CPU, budget 22 ms .*, read twice/);
  build();
  assert.throws(() => underBudget(BUDGET, empties, 'empties'), /empties: read twice: .* too little to be the same work/);
  assert.equal(underBudget(BUDGET, () => list.splice(0).length, '', { before: build }), 3);
});

test('work that throws is not run again', () => {
  let runs = 0;
  assert.throws(() => underBudget(BUDGET, () => {
    runs++;
    throw new RangeError('no');
  }), RangeError);
  assert.equal(runs, 1);
});

test('work that returns a promise is timed until it settles, and the runs do not overlap', async () => {
  const steps = [];
  const work = (slowRuns) => async () => {
    steps.push('start');
    await null;
    burn(steps.length <= slowRuns * 2 ? SLOW : QUICK);
    steps.push('end');
    return steps.length / 2;
  };
  assert.equal(await underBudget(BUDGET, work(1)), 2);
  assert.deepEqual(steps, ['start', 'end', 'start', 'end']);
  steps.length = 0;
  await assert.rejects(underBudget(BUDGET, work(2), 'late'), /late: \d+ ms of CPU, budget 22 ms/);
});

test('a promise that rejects gives its own error, also from the second run', async () => {
  let runs = 0;
  const refuses = async () => {
    burn(runs++ ? QUICK : SLOW);
    throw new RangeError(`run ${runs}`);
  };
  await assert.rejects(underBudget(BUDGET, refuses), { name: 'RangeError', message: 'run 2' });
  await assert.rejects(underBudget(BUDGET, refuses), { name: 'RangeError', message: 'run 3' });
});
