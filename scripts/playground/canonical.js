// The playground's Type and id first button: the editor's JSON laid out as
// `portable-doc format --canonical` lays it out (packages/cli/canonical.js, the same code).
import { reorder } from '../../packages/cli/canonical.js';
import { parseJson } from './parse.js';

/** { text, moved, envelope }: the canonical text, the blocks whose keys moved, whether the envelope's did. { error } when the JSON does not parse. */
export function canonicalIn(text) {
  const parsed = parseJson(text);
  if (!parsed.ok) {
    const { line, column, message } = parsed.error;
    return { error: `the JSON does not parse (${line ? `line ${line}, column ${column}: ` : ''}${message})` };
  }
  const { blocks, envelope } = reorder(parsed.value);
  return { text: `${JSON.stringify(parsed.value, null, 2)}\n`, moved: blocks, envelope };
}
