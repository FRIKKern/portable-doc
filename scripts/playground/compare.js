// The Changes tab's Compare with…: the editor's doc against a second doc opened or pasted, in any
// format the playground opens (its file-types table), shown as `portable-doc diff --html` shows the
// changes: diffDocs (diff-core.js) and the page's sections (diff-sections.js), bundled, not copied.
// The second doc is only read: it is never edited and never goes in a share link. Plain functions,
// so the tests run them without a browser.
import { asDoc, diffDocs } from '../../packages/cli/diff-core.js';
import { countsLine, docSection } from '../../packages/cli/diff-sections.js';
import { isJson } from '../../packages/cli/file-names.js';
import { fileTypeOf, notOpened, typeByText, useCli } from './file-types.js';
import { parseJson } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';
import { docFromMarkdown } from './outputs.js';

const MB = MAX_DOC_BYTES / 1_000_000;
const PASTED = 'the pasted doc';

/**
 * A second doc from `text`, a file's (`name`, read by its ending's importer as Open file reads it) or
 * pasted (no `name`: JSON when it starts with { or [, else Markdown). { doc, name } or { error }; a
 * doc over the playground's size limit is refused, as the editor refuses it.
 */
export function secondDoc(text, name = '') {
  const what = name || PASTED;
  const type = name ? typeByText(name, text, fileTypeOf(name)) : undefined;
  if (type?.cli) return { error: useCli(name, type.cli) };
  if (overCap(text)) return { error: `${what} is too big to compare (over ${MB} MB)` };
  const why = name ? notOpened(name, text) : '';
  if (why) return { error: why };
  let json = text;
  // A .json file's read gives nothing unless it is a Slack export's day; JSON it does not read is taken as it is.
  const made = type ? type.read?.(text, name) : (name ? isJson(text) : /^\uFEFF?\s*[[{]/.test(text)) ? undefined : docFromMarkdown(text);
  if (made?.error) return { error: `${what}: ${made.error}` };
  if (made) json = made.text;
  const parsed = parseJson(json);
  if (!parsed.ok) return { error: `${what} is not JSON: ${parsed.error.message}` };
  if (!asDoc(parsed.value)) return { error: `${what} is not a doc: it has no blocks` };
  return { doc: parsed.value, name: what };
}

/**
 * The editor's `doc` against `other` ({ doc, name } from secondDoc), from the editor's doc to the
 * other, or the other way with `swapped`: { note } when there is nothing to list, else { title,
 * summary, html }, `summary` diff --html's counts line and `html` its section, escaped, each changed
 * block an <article> with changed words in <del> and <ins>.
 */
export function compareWith(doc, other, swapped = false) {
  const mine = asDoc(doc);
  if (!mine) return { note: 'Nothing to compare: the editor does not hold a doc.' };
  const sides = [
    { doc: mine, name: 'this doc' },
    { doc: asDoc(other.doc), name: other.name },
  ];
  const [a, b] = swapped ? sides.reverse() : sides;
  const result = diffDocs(a.doc, b.doc);
  if (result.equal) return { note: `No changes: this doc and ${other.name} are the same.` };
  const title = `${a.name} → ${b.name}`;
  const counts = countsLine(result.summary);
  return { title, summary: counts, html: docSection({ title, counts, result, a: a.doc, b: b.doc }) };
}
