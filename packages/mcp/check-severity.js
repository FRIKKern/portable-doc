// SPDX-License-Identifier: Apache-2.0
// Each row of the lint and check tools gets a severity, error or warning, as portable-doc check
// judges it: a lint row keeps the one config's lint.severity gave it (check-core.js lintRows, through
// check's own lookup withSeverity), else warning; a validate, links or budget row is error. fail_on
// says which rows make check's ok false.

import { bad } from './tool-kit.js';

/** The values fail_on takes, as check --fail-on. */
export const FAIL_ON = ['error', 'warning'];

/** The fail_on argument's schema. */
export const failOnSchema = {
  type: 'string',
  enum: FAIL_ON,
  default: 'warning',
  description: 'which problems make ok false, as portable-doc check --fail-on: error for just the rows of severity error (validate, links and budget rows, and each lint rule config lint.severity sets to error), warning (the default) for any row',
};

/** Lint rows, each with its severity: the one config's lint.severity set, else warning. */
export const lintRated = (rows) => rows.map((p) => (p.severity ? p : { ...p, severity: 'warning' }));

/** Check rows, each with its severity: a lint row keeps the one config set or is warning; every other check's row is error. */
export const checkRated = (rows) => rows.map((p) => (p.severity ? p : { ...p, severity: p.check === 'lint' ? 'warning' : 'error' }));

/** Whether a row makes check's ok false under `args.fail_on`; anything but error or warning is InvalidParams. */
export function failing(args) {
  const value = Object.hasOwn(args, 'fail_on') ? args.fail_on : 'warning';
  if (!FAIL_ON.includes(value)) throw bad('fail_on must be "error" or "warning"');
  return value === 'error' ? (p) => p.severity === 'error' : () => true;
}
