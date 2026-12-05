// SPDX-License-Identifier: Apache-2.0
// The vars argument MCP render and check take: portable-doc.json's vars as a value, names to strings,
// checked as the CLI's config reader checks them (cli/vars.js), with at most MAX_VARS entries and
// MAX_VARS_BYTES of JSON. A wrong one is InvalidParams naming the entry at fault.

import { varsWrong } from '../cli/vars.js';
import { bad } from './tool-kit.js';

/** The most entries vars may hold. */
export const MAX_VARS = 500;
/** The most bytes vars may take as JSON. */
export const MAX_VARS_BYTES = 64 * 1024;

/** The vars argument's schema, `about` saying what the tool does with it. */
export const varsSchema = (about) => ({
  type: 'object',
  additionalProperties: { type: 'string' },
  maxProperties: MAX_VARS,
  description: `names to strings, as portable-doc.json's vars, such as { "product": "Acme" }: each name letters, digits and dashes, at most ${MAX_VARS} entries and ${MAX_VARS_BYTES / 1024} KiB; ${about}`,
});

/** `args.vars` checked, or null when it is not given. */
export function varsOf(args) {
  if (!Object.hasOwn(args, 'vars')) return null;
  const vars = args.vars;
  const isMap = typeof vars === 'object' && vars !== null && !Array.isArray(vars);
  if (isMap && Object.keys(vars).length > MAX_VARS) throw bad(`vars holds ${Object.keys(vars).length} entries; it takes at most ${MAX_VARS}`);
  if (isMap && new TextEncoder().encode(JSON.stringify(vars)).length > MAX_VARS_BYTES) throw bad(`vars is over ${MAX_VARS_BYTES / 1024} KiB as JSON; it takes at most that`);
  const wrong = varsWrong(vars);
  if (wrong) throw bad(`vars ${wrong.what}`);
  return vars;
}
