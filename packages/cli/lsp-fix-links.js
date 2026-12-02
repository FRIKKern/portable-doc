// SPDX-License-Identifier: Apache-2.0
// Dead-link fixes for `portable-doc lsp`: each dead-link warning (lsp-links.js) whose address has one clear
// match, picked as `links --check --fix` picks it (suggested with unique, then hrefThere), gets a quickfix that
// rewrites that address in place, the rest of its block left as it is; one "Fix all dead links" source action
// rewrites every such address in the doc. A link with no single clear match gets no fix. The work limit is the
// warnings' own: no link work on a doc over MAX_DOC_BYTES, at most MAX_LINK_CHECKS links. A doc with no file
// gets fixes for its #anchor links only, as it gets warnings for those only.

import { suggested } from './commands/links.js';
import { anchorsOf } from './doc-anchors.js';
import { hrefThere, unique } from './links-fix.js';
import { linkDiagnostics } from './lsp-links.js';
import { lineStarts, offsetAt, parseText } from './lsp-text.js';
import { jsonSafe } from './shared.js';
import { shown } from './words.js';

/**
 * The dead-link code actions for `params` (an LSP codeAction request's) over `text`, the doc at `file`
 * (null when it has none): a quickfix for each fixable dead link on the lines of params.range, and the
 * source action for them all, each kept only when params.context.only asks for its kind.
 */
export function linkFixes(text, params, file) {
  const wanted = (kind) => !params.context?.only || params.context.only.some((k) => kind === k || kind.startsWith(`${k}.`));
  if (!wanted('quickfix') && !wanted('source')) return [];
  const dead = linkDiagnostics(text, file);
  if (!dead.length) return [];
  const uri = params.textDocument.uri;
  const starts = lineStarts(text);
  const { doc } = parseText(text);
  const cache = new Map();
  const picked = new Map();
  let names;
  // The one clear fix for an address, once per address: undefined when there is none.
  const fixOf = (href) => {
    if (!picked.has(href)) {
      let to;
      try {
        to = suggested(file, href, href.startsWith('#') ? (names ??= anchorsOf(doc)) : undefined, cache, undefined, unique);
        if (to !== undefined && !hrefThere(file, to, cache)) to = undefined;
      } catch {
        to = undefined; // a folder or file that cannot be read gives no fix
      }
      picked.set(href, to);
    }
    return picked.get(href);
  };
  const fixes = [];
  for (const d of dead) {
    const href = JSON.parse(`"${text.slice(offsetAt(text, starts, d.range.start), offsetAt(text, starts, d.range.end))}"`);
    const to = fixOf(href);
    if (to !== undefined) fixes.push({ diagnostic: d, to, edit: { range: d.range, newText: jsonSafe(JSON.stringify(to)).slice(1, -1) } });
  }
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  const actions = [];
  if (wanted('quickfix')) {
    for (const f of fixes) {
      const line = f.diagnostic.range.start.line;
      if (line < first || line > last) continue;
      actions.push({ title: `Change to ${shown(f.to)}`, kind: 'quickfix', diagnostics: [f.diagnostic], isPreferred: true, edit: { changes: { [uri]: [f.edit] } } });
    }
  }
  if (wanted('source') && fixes.length) actions.push({ title: 'Fix all dead links', kind: 'source', edit: { changes: { [uri]: fixes.map((f) => f.edit) } } });
  return actions;
}
