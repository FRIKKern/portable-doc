// render's format latex: the doc as a LaTeX article, as portable-doc render --format latex prints
// it, or with body: true only its blocks, to paste into a preamble of your own.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { toLatex } from '@portable-doc/text';

/** The toLatex options args ask for beyond textOptions': { body? }; body with another format, or not a boolean, is InvalidParams. */
export function latexOptions(args, format) {
  if (!Object.hasOwn(args, 'body')) return {};
  if (format !== 'latex') throw new McpError(ErrorCode.InvalidParams, `body applies only to format latex, not ${format}`);
  if (typeof args.body !== 'boolean') throw new McpError(ErrorCode.InvalidParams, 'body must be true or false');
  return { body: args.body };
}

/** { latex } for a doc that has validated; options are toLatex's: body and omitTypes. */
export const latexOf = (doc, options = {}) => ({ latex: toLatex(doc, options) });
