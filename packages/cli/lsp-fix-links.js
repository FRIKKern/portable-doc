// SPDX-License-Identifier: Apache-2.0
// Dead-link fixes for `portable-doc lsp`: each dead #anchor or relative .json link (lsp-links.js) with the one
// clear match links --check --fix would write (commands/links.js suggested() with links-fix.js unique() and
// fixable()) gets a quickfix that rewrites that address in place, and "Fix all dead links" rewrites every one.
// A link with no clear match, or two tied, gets none. The work limits are the dead-link diagnostics' own.

import { suggested } from './commands/links.js';
import { anchorsOf } from './doc-anchors.js';
import { fixable, unique } from './links-fix.js';
import { deadLinks } from './lsp-links.js';
import { jsonSafe } from './shared.js';

/** The address `to` as the words of a JSON string, escaped as format writes them. */
const words = (to) => jsonSafe(JSON.stringify(to)).slice(1, -1);

/**
 * The dead-link code actions for `params` (an LSP codeAction request's) over `text`, the doc at `file`
 * (null for one not on disk: only its #anchors are looked up): a quickfix per fixable dead link on the
 * lines of params.range, and one source action for all of them, each kept only when params.context.only asks for its kind.
 */
export function deadLinkActions(text, params, file) {
  const wanted = (kind) => !params.context?.only || params.context.only.some((k) => kind === k || kind.startsWith(`${k}.`));
  if (!wanted('quickfix') && !wanted('source.fixDeadLinks')) return [];
  const found = deadLinks(text, file);
  if (!found || !found.dead.length) return [];
  const uri = params.textDocument.uri;
  const cache = new Map();
  let names;
  const fixes = [];
  for (const l of found.dead) {
    let to;
    try {
      to = suggested(file, l.href, l.href.startsWith('#') ? (names ??= anchorsOf(found.doc)) : null, cache, undefined, unique);
      if (to !== undefined && !fixable(file, to, cache)) to = undefined;
    } catch {
      to = undefined; // a folder or file that cannot be read gives no fix
    }
    if (to !== undefined && to !== l.href) fixes.push({ ...l, to });
  }
  const change = (f) => ({ range: f.range, newText: words(f.to) });
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  const said = (f) => (params.context?.diagnostics ?? []).filter((d) => d.code === 'dead-link' && d.range?.start?.line === f.range.start.line && d.range?.start?.character === f.range.start.character);
  const actions = [];
  if (wanted('quickfix')) {
    for (const f of fixes) {
      if (f.range.start.line < first || f.range.start.line > last) continue;
      actions.push({ title: `Change to ${f.to}`, kind: 'quickfix', diagnostics: said(f), isPreferred: true, edit: { changes: { [uri]: [change(f)] } } });
    }
  }
  if (wanted('source.fixDeadLinks') && fixes.length) actions.push({ title: 'Fix all dead links', kind: 'source.fixDeadLinks', edit: { changes: { [uri]: fixes.map(change) } } });
  return actions;
}
