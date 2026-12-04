// SPDX-License-Identifier: Apache-2.0
// The diff MCP tool. tools.js lists this file as the tool diff, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { asDoc, withoutIds } from '../../cli/diff-core.js';
import { outlineRows, outlineSame } from '../../cli/diff-outline.js';
import { VIEWS, diffView } from '../diff-ids.js';
import { diffSets, isSet } from '../diff-sets.js';
import { DOC, LOCAL, bad, checkDoc, result, viewOf } from '../tool-kit.js';

// The views apply_ops' diff gives, and outline: the two docs' sections, as diff --outline --json gives them.
const DIFF_VIEWS = [...VIEWS, 'outline'];

export const order = 70;
export const help = 'compare two docs block by block';
export const flow = 'packages/cli/diff-core.js diffDocs ─► { same, summary, changes }';
export const readme = '| `diff` | `a`, `b` (two docs), optional `ignore_ids` (default `false`), optional `view` (`rows`, `text`, `markdown`, `html` or `outline`, default `rows`) | `{ same, summary: { added, removed, moved, changed, doc }, changes }`, the changes `portable-doc diff --json` gives: `{ kind, type, id, from, to, fields }` for each added, removed, moved or changed block (and `kind: \'doc\'` for the doc\'s own keys), with field and word changes; same docs give `{ same: true, changes: [] }`; `ignore_ids: true` matches and compares the blocks with every block id left out, nested ones too, as `portable-doc diff --ignore-ids` does, so a doc whose ids were filled again (by `ids`, or imported twice) gives `same: true`, and each change still names its block\'s `id`, from `a` for a removed block and from `b` for the rest; `view: \'text\'` gives `{ same, text }`, the unified diff of the two docs\' plain text that `portable-doc diff --text` prints for files named `a` and `b` (`\'\'` when the text is the same), `view: \'markdown\'` gives `{ same, markdown }`, the list `diff --markdown` writes for a review comment (`\'\'` when the same), and `view: \'html\'` gives `{ same, html }`, the one page `diff --html` writes with the changed words marked, so an agent shows a person what its edit changed, and `view: \'outline\'` gives `{ same, outline }`, the rows `diff --outline --json` gives, `{ path, status, title, from, to, depth, words: { before, after } }` for each section, `status` `added`, `removed`, `moved`, `retitled` or `unchanged`, `same` true when every section is `unchanged` (two docs only, not two lists); `ignore_ids` works with each; a reply over the bytes one reply may carry is a tool error naming its size, and so is a side of more than 20,000 lines of text under `text`; an `ignore_ids` that is not `true` or `false` is `InvalidParams`, and so is a `view` that is not one of the five, naming them, and a side that is not a doc |';

export const schema = {
  annotations: LOCAL,
  description:
    'Compare two PortableDocs block by block, as portable-doc diff --json does: match the blocks, then name what was added, removed, moved and changed. ' +
    'Gives { same, summary: { added, removed, moved, changed, doc }, changes: [{ kind, type, id, from, to, fields }] }: kind is doc, added, removed, moved or changed; from and to are block indexes in a and b; ' +
    'fields are [{ path, from?, to? } | { path, words: [{ op, text }] }]. Same docs give { same: true, changes: [] }. Show a person what an edit did before saving it. With ignore_ids: true, blocks match and compare with every block id left out, nested ones too, as portable-doc diff --ignore-ids does, so a doc whose ids were filled again gives same: true; each change still names its block id, from a for a removed block and from b for the rest. view text, markdown or html gives { same, text }, { same, markdown } or { same, html } instead: exactly what portable-doc diff --text, --markdown or --html prints for files named a and b, a unified diff of the plain text, a Markdown list for a review comment, or one HTML page with the changed words marked, to show a person. view outline gives { same, outline }: the sections, as portable-doc diff --outline --json gives them, [{ path, status, title, from, to, depth, words: { before, after } }], status added, removed, moved, retitled or unchanged, headings matched by id, then by block, then by closest text; for a reorganised doc; two docs only. ignore_ids works with each. ' +
    'a and b may instead each be a list of 1 to 200 { name, doc }, a set of docs before and after a reorganisation: that gives { added, removed, moved: [{ from, to, summary }], changed: [{ name, summary, changes }], same }, as portable-doc diff --json gives for two folders holding those docs under those names, a doc only in a and one only in b paired as a move; ignore_ids applies to each pair and view gives each changed doc\'s text, markdown or html in place of its changes. A doc on one side and a list on the other is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: { a: { ...DOC, description: 'The doc before: an object with a blocks array, or a blocks array; or the docs before, a list of { name, doc }' }, b: { ...DOC, description: 'The doc after, or the docs after, the same shape as a' }, ignore_ids: { type: 'boolean', default: false, description: 'true matches and compares blocks without their ids, nested ones too' }, view: { type: 'string', enum: DIFF_VIEWS, default: 'rows', description: 'rows (the change rows), text, markdown or html: what portable-doc diff --text, --markdown or --html prints, as { same, text | markdown | html }; outline: the sections, as diff --outline --json gives them, as { same, outline }' } },
    required: ['a', 'b'],
    additionalProperties: false,
  },
};

export async function handler(args, size) {
  const sets = isSet(args.a);
  if (sets !== isSet(args.b)) throw bad('a and b must both be docs or both be lists of { name, doc }, not one of each');
  if (!sets) {
    checkDoc(args.a, size, 'a');
    checkDoc(args.b, size, 'b');
  }
  if (Object.hasOwn(args, 'ignore_ids') && typeof args.ignore_ids !== 'boolean') throw bad('ignore_ids must be true or false');
  if (args.view === 'outline') {
    if (sets) throw bad('view outline compares two docs, not two lists of docs');
    const [a, b] = [asDoc(args.a), asDoc(args.b)].map((doc) => (args.ignore_ids === true ? withoutIds(doc) : doc));
    const outline = outlineRows(a, b);
    return result({ same: outlineSame(outline), outline }, false, 'diff');
  }
  if (Object.hasOwn(args, 'view') && !DIFF_VIEWS.includes(args.view)) throw bad(`view must be one of ${DIFF_VIEWS.join(', ')}, not ${typeof args.view === 'string' ? JSON.stringify(args.view.slice(0, 60)) : `a ${typeof args.view} value`}`);
  const view = viewOf(args);
  if (sets) {
    const reply = await diffSets(args.a, args.b, size, view, args.ignore_ids === true);
    return result(reply, Boolean(reply.error), 'diff');
  }
  const shown = diffView(args.a, args.b, view, args.ignore_ids === true);
  return result(shown, Boolean(shown.error), 'diff');
}
