// SPDX-License-Identifier: Apache-2.0
// --max-warnings <n> for check and lint (and lint.maxWarnings in portable-doc.json): warnings alone pass
// up to n, so a team can hold the count where it is and ratchet it down; one more fails the run, and an
// error fails it as before.

import { number } from './shared.js';

/** --max-warnings as a whole number from 0, else portable-doc.json's lint.maxWarnings, else undefined (no limit). */
export function maxWarningsOf(value, config) {
  return number('--max-warnings', value, { min: 0, fallback: config?.lint?.maxWarnings });
}

/** How the reported problems fare against `max`: { maxWarnings, warnings, exceeded }; `isWarning` picks the warnings. */
export function warningsAgainst(problems, max, isWarning) {
  const warnings = problems.filter(isWarning).length;
  return { maxWarnings: max, warnings, exceeded: warnings > max };
}

/** The line a run over its maximum ends on. */
export const exceededLine = ({ warnings, maxWarnings }) => `${warnings} warning${warnings === 1 ? '' : 's'}, more than the allowed ${maxWarnings}\n`;
