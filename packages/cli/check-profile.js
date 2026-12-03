// SPDX-License-Identifier: Apache-2.0
// check --profile: where a run's time went, on a monotonic clock: each check's total, the slowest
// docs with their time per check and the slowest lint rules, as lines and as --json's profile.

const SHOWN = 10;
const tenths = (t) => Math.round(t * 10) / 10;
const sum = (times) => [...times.values()].reduce((a, b) => a + b, 0);
const byCheck = (times) => Object.fromEntries([...times].map(([check, t]) => [check, tenths(t)]));

/** A profile check fills as it runs, for `checks` in their order; `now` a monotonic clock in ms. */
export function openProfile(checks, now = () => performance.now()) {
  const totals = new Map(checks.map((c) => [c, 0]));
  const docs = new Map(); // a doc's shown name: Map of check to ms
  const rules = new Map();
  let last = 0;
  return {
    /** Runs `work`, one check of the doc named `name`, and adds its time to both. */
    time(check, name, work) {
      const start = now();
      try {
        return work();
      } finally {
        const t = now() - start;
        totals.set(check, totals.get(check) + t);
        if (!docs.has(name)) docs.set(name, new Map());
        docs.get(name).set(check, (docs.get(name).get(check) ?? 0) + t);
      }
    },
    /** lint's mark: the time since the last mark goes to `rule`, or to no rule when it is null. */
    mark(rule) {
      const at = now();
      if (rule !== null) rules.set(rule, (rules.get(rule) ?? 0) + at - last);
      last = at;
    },
    /** { total, checked, checks, docs, rules } in ms to a tenth: the slowest SHOWN docs and rules, slowest first. */
    result() {
      const slow = [...docs].map(([file, times]) => ({ file, t: sum(times), times })).sort((a, b) => b.t - a.t).slice(0, SHOWN);
      return {
        total: tenths(sum(totals)),
        checked: docs.size,
        checks: byCheck(totals),
        docs: slow.map((d) => ({ file: d.file, ms: tenths(d.t), checks: byCheck(d.times) })),
        rules: [...rules].sort((a, b) => b[1] - a[1]).slice(0, SHOWN).map(([rule, t]) => ({ rule, ms: tenths(t) })),
      };
    },
  };
}

/** A profile's result as the lines check --profile prints after its own output. */
export function profileLines(p) {
  const ms = (t) => `${t.toFixed(1)} ms`;
  const table = (rows) => {
    const wide = rows.reduce((w, [t]) => Math.max(w, ms(t).length), 0);
    return rows.map(([t, what]) => `  ${ms(t).padStart(wide)}  ${what}\n`).join('');
  };
  const each = (checks) => Object.entries(checks).map(([check, t]) => `${check} ${t.toFixed(1)}`).join(', ');
  return [
    `profile: ${ms(p.total)} over ${p.checked} doc${p.checked === 1 ? '' : 's'}\n`,
    table(Object.entries(p.checks).map(([check, t]) => [t, check])),
    `slowest docs:\n`,
    table(p.docs.map((d) => [d.ms, `${d.file} (${each(d.checks)})`])),
    `slowest rules:\n`,
    table(p.rules.map((r) => [r.ms, r.rule])),
  ].join('');
}
