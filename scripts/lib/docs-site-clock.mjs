// SPDX-License-Identifier: Apache-2.0
// The clock the docs site's example runs see (docs-cli-examples.mjs runExample, docs-recipes.mjs
// runRecipe): a command that prints today's date or a day count shows the build's fixed day, not the
// machine's, so builds on two days write the same bytes. It starts at SOURCE_DATE_EPOCH (whole seconds)
// when set, else at SITE_EPOCH, and runs on from there, so a wait or a time budget behaves as before.
// Only `new Date()`, `Date()` and `Date.now()` change; a Date made from a value is the real one.
export const SITE_EPOCH = '2026-12-01T00:00:00Z';

const RealDate = Date;

/** The time the site's clock starts at, in milliseconds. */
export function siteStart(env = process.env) {
  const set = env.SOURCE_DATE_EPOCH;
  return /^\d+$/.test(set ?? '') ? Number(set) * 1000 : RealDate.parse(SITE_EPOCH);
}

/** A Date class whose clock starts at `start` now. */
export function siteDate(start = siteStart()) {
  const began = RealDate.now();
  const now = () => start + (RealDate.now() - began);
  class SiteDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(now());
      else super(...args);
    }

    static now() {
      return now();
    }

    // A Date that Node or a library made with the real class (fs.Stats times) is still a Date.
    static [Symbol.hasInstance](value) {
      return value instanceof RealDate;
    }
  }
  // Date() called without new answers a string, as the real one does.
  return new Proxy(SiteDate, { apply: () => new SiteDate().toString() });
}

/** Runs `run()` (sync or async) with the site's clock as the global Date, and puts the real one back after. */
export async function withSiteClock(run) {
  const was = globalThis.Date;
  globalThis.Date = siteDate();
  try {
    return await run();
  } finally {
    globalThis.Date = was;
  }
}
