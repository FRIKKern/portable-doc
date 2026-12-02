// SPDX-License-Identifier: Apache-2.0
// render's format latex: the doc as a LaTeX article, as portable-doc render --format latex writes it
// with toLatex, or with body: true its body alone, for a team's own preamble. It takes section and
// omit_types as the other text formats do; body for any other format is InvalidParams.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { toLatex } from '@portable-doc/text';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** The toLatex options that args ask for beyond omit_types: { body? }. */
export function latexOptions(args, format) {
  if (!Object.hasOwn(args, 'body')) return {};
  if (typeof args.body !== 'boolean') throw bad('body must be true or false');
  // body: false is the default, so any format takes it, as standalone: false is taken.
  if (args.body && format !== 'latex') throw bad(`body applies only to format latex, not ${format}`);
  return args.body ? { body: true } : {};
}

/** { latex }: the doc, already validated, as toLatex writes it with `options` ({ body?, omitTypes? }). */
export const latexOf = (doc, options = {}) => ({ latex: toLatex(doc, options) });
