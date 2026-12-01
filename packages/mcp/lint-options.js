// lint's options: ignore and max_words, as portable-doc lint --ignore and --max-words take them.
// A wrong one is InvalidParams naming it.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { MAX_WORDS, RULES } from '../cli/lint-core.js';
import { lint } from '../cli/commands/lint.js';
import { closest } from '../cli/shared.js';

export { MAX_WORDS, RULES };
export const MIN_WORDS = 20;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
// An echoed name stops at 100 characters, never half an emoji.
const echo = (name) => JSON.stringify([...name].slice(0, 100).join(''));

/** The rules `ignore` names, as a Set; anything but an array of known rule names is InvalidParams naming the rules. */
function ignored(args) {
  if (!Object.hasOwn(args, 'ignore')) return new Set();
  if (!Array.isArray(args.ignore)) throw bad(`ignore must be an array of rule names: ${RULES.join(', ')}`);
  for (const name of args.ignore) {
    if (typeof name !== 'string') throw bad(`ignore must hold rule names (strings): ${RULES.join(', ')}`);
    if (RULES.includes(name)) continue;
    const near = closest(name, RULES);
    throw bad(`unknown rule ${echo(name)} in ignore; the rules: ${RULES.join(', ')}${near === undefined ? '' : `. Did you mean ${near}?`}`);
  }
  return new Set(args.ignore);
}

/** The lint tool's problems for `args.doc`: every rule but those in `ignore`, long-paragraph at `max_words`. */
export function lintProblems(args) {
  const skip = ignored(args);
  const maxWords = Object.hasOwn(args, 'max_words') ? args.max_words : MAX_WORDS;
  if (!Number.isInteger(maxWords) || maxWords < MIN_WORDS) throw bad(`max_words must be a whole number from ${MIN_WORDS}`);
  return lint(Array.isArray(args.doc) ? args.doc : args.doc.blocks, { maxWords }).filter((p) => !skip.has(p.rule));
}
