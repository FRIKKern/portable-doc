// render's format latex: { latex }, toLatex as portable-doc render --format latex writes it, a whole
// article, or with body: true the body alone, for a preamble of your own. section and omit_types
// work as for the other text formats (render-options.js); body on another format is InvalidParams.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { toLatex } from '@portable-doc/text';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** The toLatex option that args ask for: { body? }, checked for the format it applies to. */
export function latexOptions(args, format) {
  if (!Object.hasOwn(args, 'body')) return {};
  if (format !== 'latex') throw bad(`body applies only to format latex, not ${format}`);
  if (typeof args.body !== 'boolean') throw bad('body must be true or false');
  return { body: args.body };
}

/** A validated doc as render's latex value: { latex }. options: { body?, omitTypes? }. */
export const latexOf = (doc, options) => ({ latex: toLatex(doc, options) });
