// SPDX-License-Identifier: Apache-2.0
// `format --indent`: the unit each level of the laid-out JSON is indented by, two spaces by default.

import { linesText } from './format-lines.js';
import { UsageError, jsonText } from './shared.js';
import { shown } from './words.js';

const UNITS = { 2: '  ', 4: '    ', tab: '\t' };

/** The indent unit for a --indent value (undefined: two spaces); any other value is a usage error. */
export function indentUnit(value) {
  if (value === undefined) return UNITS[2];
  if (!Object.hasOwn(UNITS, value)) throw new UsageError(`--indent takes 2, 4 or tab, not ${shown(JSON.stringify(value))}`);
  return UNITS[value];
}

/**
 * The doc's text laid out pretty (or with `lines`, one line per block) and indented by `unit`.
 * Both layouts indent two spaces per level, and no JSON string holds a raw newline, so each line's
 * leading spaces are indentation only: every two of them become one unit.
 */
export function laidWith(doc, unit, lines = false) {
  const text = (lines ? linesText : jsonText)(doc);
  return unit === UNITS[2] ? text : text.replace(/^(?: {2})+/gm, (pad) => unit.repeat(pad.length / 2));
}
