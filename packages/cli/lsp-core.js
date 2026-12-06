// SPDX-License-Identifier: Apache-2.0
// `portable-doc lsp`: a Language Server Protocol server over a byte stream, framed with
// Content-Length headers. An open .json doc gets diagnostics as it is typed: bad JSON at its
// place, every validate error as an Error and every lint problem as a Warning, at its block.
// Hover on a block's "type" value shows that type's fields as `portable-doc types <type>` does, on a link its target's heading and first
// words (lsp-link-hover.js), on an image's src its file's size, alt and problems, with Fill width and height as a fix (lsp-image-hover.js); hover inside a
// diagnostic shows its code's or rule's full explanation, and each diagnostic links to its docs page (lsp-explain.js).
// Code actions (lsp-actions.js, with dead-link fixes in lsp-fix-links.js and Fix dead links in folder in lsp-fix-links-folder.js, Fix all in folder in lsp-fix-all-folder.js, Insert or Refresh contents in lsp-contents.js and block refactors in lsp-convert.js, Split at sentence N on a long paragraph in lsp-split-paragraph.js, table row and column edits in lsp-table.js, Move section to new doc in lsp-move-section.js, Promote and Demote section in lsp-promote-heading.js, Copy link to this heading and Give this heading an id in lsp-heading-link.js, Update links or Keep the old anchor for a reworded heading in lsp-heading-rename.js, Convert to wikilink and back in lsp-link-wikilink.js, Compare with next code block in lsp-diff-block.js), completion (lsp-complete.js, link addresses in lsp-complete-links.js, block snippets in lsp-snippets.js), the outline (lsp-symbols.js),
// definition, references and rename of anchors (lsp-navigate.js; a target and its references in the doc highlighted in lsp-highlight.js; references on a heading, block id or title across the folder in lsp-backlinks.js), formatting (lsp-format.js),
// folding (lsp-fold.js), tidy on save (lsp-on-save.js), size budget warnings (lsp-budget.js), selection ranges (lsp-select.js), linked editing of a block id and its #links (lsp-linked-editing.js), document links with their dead-link
// warnings (lsp-links.js), inlay hints on #links and block ids (lsp-inlay.js), footnote markers' note text, definition and references (lsp-footnotes.js), Add footnote here and Remove this footnote (lsp-add-footnote.js), semantic tokens by meaning (lsp-semantic.js), link rewrites when a doc is renamed in the editor (lsp-rename-file.js), [[Title]] rewrites when its title is renamed (lsp-rename-title.js), tag renames across the folder (lsp-rename-tag.js), the folder's tags completed and hovered (lsp-tags.js) and
// diagnostics for every doc under the workspace folder, open or not (lsp-workspace.js), headings, titles, block ids and tags across the folder (lsp-workspace-symbols.js)
// the doc's words, reading time, problems and budget use on its first line (lsp-doc-lens.js), its backlinks there and above each linked heading (lsp-backlinks.js),
// each section's words and reading time above its heading (lsp-lens.js), each checklist's done count with Check all,
// Uncheck all and Check this item (lsp-checklist.js), overdue checklist items with their Check this item fix (lsp-overdue.js),
// due: dates hovered with their weekday and days left, completed and warned on, and @owners completed from the folder (lsp-due.js),
// a stale toc block's diagnostic and its refresh lens (lsp-toc.js), a typed doc's diagnostics debounced and capped per doc (lsp-limits.js)
// [@key] citations completed, hovered and warned on against portable-doc.json's references doc (lsp-citations.js),
// {{name}} vars hinted with their value, completed and warned on against portable-doc.json's vars (lsp-vars.js),
// locked blocks marked, hovered and warned on when edited, with Revert block, and other rewrites kept out of them (lsp-locked.js),
// a doc rendered for the editor's preview pane, with a notification as it changes (lsp-preview.js)
// and Show folder health, report's page of the workspace folder written to a temp file (lsp-report.js), each live in their own module;
// the server only routes to them.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pointerOffsets } from './check-sarif.js';
import { readConfig, withLint } from './config.js';
import { blankJsonc } from './config-jsonc.js';
import { offRules } from './config-parse.js';
import { errorOffset } from './json.js';
import { ignored, maxSentenceWords, maxWords, only } from './commands/lint.js';
import { limitsOf } from './lint-table-image.js';
import { RUN } from './commands/check.js';
import { detailText, typeDetail } from './commands/types.js';
import { isRenderable } from './shared.js';
import { codeActions } from './lsp-actions.js';
import { diffBlockActions } from './lsp-diff-block.js';
import { citationCompletion, citationDiagnostics, citationFixes, citationHover, referencesChanged } from './lsp-citations.js';
import { baselines } from './lsp-baseline.js';
import { budgetProblems, configChanged } from './lsp-budget.js';
import { CONFIG_MAX, configCompletion, configDiagnostics, configHover, isConfig } from './lsp-config.js';
import { completion } from './lsp-complete.js';
import { linkCompleter } from './lsp-complete-links.js';
import { snippetCompletion } from './lsp-snippets.js';
import { contentsActions } from './lsp-contents.js';
import { convertActions } from './lsp-convert.js';
import { createsFiles, moveSectionActions } from './lsp-move-section.js';
import { promoteHeadingActions } from './lsp-promote-heading.js';
import { COPY_LINK, headingLink, headingLinkActions } from './lsp-heading-link.js';
import { headingRenames } from './lsp-heading-rename.js';
import { linkFixes } from './lsp-fix-links.js';
import { FIX_ALL_FOLDER, FIX_ALL_TITLE, fixAllInFolder, folderFixActions } from './lsp-fix-all-folder.js';
import { FIX_LINKS_FOLDER, FIX_LINKS_TITLE, fixLinksInFolder, folderLinkActions } from './lsp-fix-links-folder.js';
import { foldingRanges } from './lsp-fold.js';
import { footnoteDefinition, footnoteHints, footnoteReferences } from './lsp-footnotes.js';
import { footnoteActions } from './lsp-add-footnote.js';
import { inlayHints } from './lsp-inlay.js';
import { forgetWikiPages, linkHover } from './lsp-link-hover.js';
import { linkStyleActions } from './lsp-link-wikilink.js';
import { lockedBlocks, lockHints, lockHover } from './lsp-locked.js';
import { imageHover, imageSizeFixes } from './lsp-image-hover.js';
import { described, withDiagnostics } from './lsp-explain.js';
import { documentLinks, linkDiagnostics } from './lsp-links.js';
import { canonicalFor, formatting, rangeFormatting, unitFor } from './lsp-format.js';
import { definition, prepareRename, references, rename } from './lsp-navigate.js';
import { onSaveAsked, onSaveFor, willSaveEdits } from './lsp-on-save.js';
import { fileOperations, willRenameFiles, workspaceRoots } from './lsp-rename-file.js';
import { prepareTagRename, renameTag } from './lsp-rename-tag.js';
import { tagIndex } from './lsp-tags.js';
import { varCompletion, varDiagnostics, varHints } from './lsp-vars.js';
import { prepareTitleRename, renameTitle } from './lsp-rename-title.js';
import { selectionRanges } from './lsp-select.js';
import { documentHighlights } from './lsp-highlight.js';
import { linkedEditingRanges } from './lsp-linked-editing.js';
import { legend, semanticTokens } from './lsp-semantic.js';
import { lineStarts, positionAt, rangeAt } from './lsp-text.js';
import { capped, lspLimits } from './lsp-limits.js';
import { workspaceDiagnostics } from './lsp-workspace.js';
import { workspaceSymbols } from './lsp-workspace-symbols.js';
import { codeLenses } from './lsp-lens.js';
import { docLens } from './lsp-doc-lens.js';
import { SHOW_BACKLINKS, backlinkIndex } from './lsp-backlinks.js';
import { checklistActions, checklistLenses } from './lsp-checklist.js';
import { tableActions } from './lsp-table.js';
import { sortListActions } from './lsp-sort-list.js';
import { listTableActions } from './lsp-list-table.js';
import { tableChartActions } from './lsp-table-chart.js';
import { splitParagraphActions } from './lsp-split-paragraph.js';
import { msToMidnight, overdueFixes, overdueProblems } from './lsp-overdue.js';
import { utcToday } from './commands/tasks.js';
import { dueIndex, dueProblems } from './lsp-due.js';
import { SHOW_REPORT, folderHealth, reportLenses } from './lsp-report.js';
import { PREVIEW, previews } from './lsp-preview.js';
import { documentSymbols } from './lsp-symbols.js';
import { REFRESH_CONTENTS, refreshEdit, tocLenses, tocProblems } from './lsp-toc.js';

const ERROR = 1;
const WARNING = 2;

/** Each message in a Content-Length framed byte stream, parsed; `onMessage` is called with each in order. */
export function framer(onMessage) {
  let buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const end = buffer.indexOf('\r\n\r\n');
      if (end === -1) return;
      const length = Number(/content-length:\s*(\d+)/i.exec(buffer.subarray(0, end).toString('ascii'))?.[1]);
      if (!Number.isInteger(length)) {
        buffer = buffer.subarray(end + 4);
        continue;
      }
      if (buffer.length < end + 4 + length) return;
      const body = buffer.subarray(end + 4, end + 4 + length).toString('utf8');
      buffer = buffer.subarray(end + 4 + length);
      let message;
      try {
        message = JSON.parse(body);
      } catch {
        continue;
      }
      onMessage(message);
    }
  };
}

/** A message as a Content-Length framed string. */
export const frame = (message) => {
  const body = JSON.stringify(message);
  return `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`;
};

/** The lint choices of the portable-doc.json above `file` (none for a bad one), as lint reads them. */
export function lintOptions(file) {
  try {
    const o = withLint({}, file ? readConfig(path.dirname(file)) : null);
    return { ignore: offRules(o.only !== undefined ? only(o.only) : ignored(o.ignore), o.severity), severity: o.severity, maxWords: maxWords(o.maxWords), maxSentenceWords: maxSentenceWords(o.maxSentenceWords), terms: o.terms, headingCase: o.headingCase, dictionary: o.dictionary, tags: o.tags, domains: o.domains, headingMaxWords: o.headingMaxWords, allowHosts: o.allowHosts, dateFormat: o.dateFormat, ...limitsOf(o) };
  } catch {
    return { ignore: new Set(), maxWords: maxWords(undefined), maxSentenceWords: maxSentenceWords(undefined), terms: undefined, headingCase: undefined };
  }
}

const fileOf = (uri) => {
  try {
    return uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};

/**
 * The diagnostics of a doc's text: bad JSON, validate errors, lint warnings and, with portable-doc.json's budget, budget warnings;
 * with `held` (lsp-baseline.js), each one check's baseline records is a Hint; then its overdue checklist items on `today`
 * (lsp-overdue.js) and a stale toc block (lsp-toc.js). A portable-doc.json gets the config reader's
 * error instead (none at 1 MiB or more); another file that is not a doc, or the baseline file, gets none.
 * `problems(check, run)`, when given, gives each of validate's, lint's and budget's problems, check's own
 * { rule, path, message }, in place of run() (lsp-cache.js: those check --cache kept).
 */
export function diagnostics(text, file, held = null, today = utcToday(), problems = (check, run) => run()) {
  if (held?.isBaseline(file)) return [];
  const config = isConfig(file);
  if (config && Buffer.byteLength(text, 'utf8') >= CONFIG_MAX) return [];
  const starts = lineStarts(text);
  // A portable-doc.json is JSONC: its comments and trailing commas read as spaces, so offsets stay.
  const raw = text.replace(/^﻿/, '');
  const body = config ? blankJsonc(raw) : raw;
  const shift = text.length - body.length;
  let doc;
  try {
    doc = JSON.parse(body);
  } catch (error) {
    const at = errorOffset(body);
    const what = at === null ? error.message : at < body.length ? `unexpected ${JSON.stringify(body[at])}` : 'the text ends too early';
    const start = positionAt(starts, (at ?? 0) + shift);
    return [{ range: { start, end: { line: start.line, character: start.character + 1 } }, severity: ERROR, source: 'portable-doc', code: 'json', message: `bad JSON: ${what}` }];
  }
  if (config) return configDiagnostics(doc, text, body, shift, file);
  if (!isRenderable(doc)) return [];
  const at = pointerOffsets(body);
  // Lint names blocks /blocks/N; a doc that is a bare blocks array has them at /N.
  const place = (pointer) => {
    let p = Array.isArray(doc) && pointer.startsWith('/blocks') ? pointer.slice('/blocks'.length) : pointer;
    while (p !== '' && !at.has(p)) p = p.slice(0, p.lastIndexOf('/'));
    return rangeAt(text, starts, (at.get(p) ?? 0) + shift);
  };
  const o = lintOptions(file);
  // Each problem as check names it ({ check, rule, path }), so a baseline can be matched.
  const as = (check, severity, run) => problems(check, run).map((p) => ({ check, rule: p.rule, path: p.path, severity, message: p.message }));
  const found = [
    ...as('validate', ERROR, () => RUN.validate(file, doc)),
    // A lint row's own severity (banned-words' error) holds unless lint.severity sets the rule's.
    ...problems('lint', () => RUN.lint(file, doc, o)).map((p) => ({ check: 'lint', rule: p.rule, path: p.path, severity: (o.severity?.[p.rule] ?? p.severity) === 'error' ? ERROR : WARNING, message: p.message })),
    ...as('budget', WARNING, () => budgetProblems(doc, text, file)),
  ];
  return [...(held && file ? held.hold(found, file) : found), ...overdueProblems(doc, text, file, today), ...dueProblems(doc, text), ...tocProblems(text)].map((p) => ({ range: place(p.path), severity: p.severity, source: 'portable-doc', code: p.rule, message: p.message }));
}

/** Every check a doc gets, open or on disk: diagnostics, then its dead links, citations of no reference and check's vars problems (lsp-vars.js), each linked to its docs page. */
export const docDiagnostics = (text, file, held = null, today = utcToday(), problems = undefined) => described([...diagnostics(text, file, held, today, problems), ...linkDiagnostics(text, file), ...citationDiagnostics(text, file), ...varDiagnostics(text, file)]);

/** The hover for `position` in `text`: a type's fields when it is on the value of a "type" key, else null. */
export function hover(text, position) {
  const starts = lineStarts(text);
  const offset = (starts[position.line] ?? text.length) + position.character;
  const line = text.slice(starts[position.line] ?? text.length, starts[position.line + 1] ?? text.length);
  for (const m of line.matchAll(/"type"\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
    const from = (starts[position.line] ?? 0) + m.index + m[0].length - m[1].length;
    if (offset < from || offset > from + m[1].length) continue;
    let type;
    try {
      type = JSON.parse(m[1]);
    } catch {
      return null;
    }
    const detail = typeDetail(type);
    if (!detail) return null;
    return { contents: { kind: 'markdown', value: `\`\`\`text\n${detailText(detail)}\`\`\`` }, range: { start: positionAt(starts, from), end: positionAt(starts, from + m[1].length) } };
  }
  return null;
}

/**
 * A server: feed it each incoming chunk with `receive`; `send(text)` writes a framed message out.
 * `done` resolves to the exit code on the exit notification: 0 after shutdown, 1 without.
 * `today` gives the day overdue items count from (YYYY-MM-DD); by default the date in UTC, and open docs are
 * checked again as it turns. With `debounce` (as the lsp command runs it), a typed doc is checked portable-doc.json's
 * lsp.debounceMs after its last change, not at each one; without, at once.
 */
export function server(send, version, { baseline, today = utcToday, debounce = false } = {}) {
  const docs = new Map();
  // check's baseline: --baseline's file, else each doc's portable-doc.json's.
  const held = baselines(baseline);
  const checkText = (text, file, problems) => docDiagnostics(text, file, held, today(), problems);
  // The diagnostics last published for each open doc, for hover to explain.
  const shown = new Map();
  let shutdown = false;
  let roots = [];
  let canCreate = false;
  let finish;
  const done = new Promise((resolve) => (finish = resolve));
  // Once a day, at midnight UTC, open docs are checked again, so an item falls due without an edit.
  let midnight;
  const nextDay = () => {
    midnight = setTimeout(() => {
      for (const uri of docs.keys()) check(uri);
      nextDay();
    }, msToMidnight());
    midnight.unref?.();
  };
  // A typed doc's check waiting for its debounce, by uri: a newer change moves it, and a check run at once takes its place.
  const pending = new Map();
  // The docs the editor asked a preview of (lsp-preview.js).
  const previewed = previews();
  const notify = (m) => send(frame(m));
  const settle = (uri) => {
    if (!pending.has(uri)) return;
    clearTimeout(pending.get(uri));
    pending.delete(uri);
  };
  void done.then(() => {
    clearTimeout(midnight);
    for (const timer of pending.values()) clearTimeout(timer);
    pending.clear();
    workspace.save();
  });
  const reply = (id, result) => send(frame({ jsonrpc: '2.0', id, result }));
  // A request refused with a reason the editor shows, as LSP's RequestFailed.
  const refuse = (id, message) => send(frame({ jsonrpc: '2.0', id, error: { code: -32803, message } }));
  const answer = (id, result) => (result?.refused ? refuse(id, result.refused) : reply(id, result));
  // At most lsp.maxProblems a doc go out, open or not; the rest are summed up in one Information (lsp-limits.js).
  const publish = (uri, list) => send(frame({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri, diagnostics: list.length ? capped(list, lspLimits(fileOf(uri)).maxProblems) : list } }));
  const check = (uri) => {
    settle(uri);
    if (!/\.json$/i.test(new URL(uri).pathname)) return;
    const list = [...checkText(docs.get(uri), fileOf(uri)), ...renamed.diagnostics(uri, docs.get(uri)), ...locks.diagnostics(uri, docs.get(uri))];
    shown.set(uri, list);
    publish(uri, list);
    // Lenses follow the diagnostics: a client that can refresh them is asked to, as the counts may have moved.
    if (lensRefresh) send(frame({ jsonrpc: '2.0', id: `portable-doc-lens-${++lensAsks}`, method: 'workspace/codeLens/refresh' }));
  };
  // A change checks the doc once typing pauses; requests meanwhile answer from its text and the diagnostics last shown.
  // A previewed doc's editor hears it changed once it is checked again.
  const typed = (uri) => {
    const wait = debounce ? lspLimits(fileOf(uri)).debounceMs : 0;
    if (wait === 0) return check(uri), previewed.changed(uri, notify);
    settle(uri);
    const timer = setTimeout(() => {
      pending.delete(uri);
      // As a notification's work, a failure is dropped, not thrown out of the timer.
      try {
        if (docs.has(uri)) check(uri), previewed.changed(uri, notify);
      } catch {}
    }, wait);
    timer.unref?.();
    pending.set(uri, timer);
  };
  let lensRefresh = false;
  let hintRefresh = false;
  let lensAsks = 0;
  let tocAsks = 0;
  let fixAsks = 0;
  const symbols = workspaceSymbols((uri) => docs.get(uri));
  const backlinks = backlinkIndex((uri) => docs.get(uri));
  // A reworded heading's old anchor, kept from open or save, and the links still pointing to it.
  const renamed = headingRenames(() => roots, (uri) => docs.get(uri));
  // Each open doc's last saved text, for edits inside locked blocks.
  const locks = lockedBlocks();
  const message = (text) => send(frame({ jsonrpc: '2.0', method: 'window/showMessage', params: { type: WARNING, message: `portable-doc: ${text}` } }));
  const workspace = workspaceDiagnostics({ check: checkText, isOpen: (uri) => docs.has(uri), publish, message });
  let watch = false;
  // Tidy on save: advertised in initialize when a workspace folder's portable-doc.json asks; else, after a
  // config change, registered (and unregistered) when the editor takes that, so it follows the file.
  let advertised = false;
  let registered = false;
  let registerSaving = false;
  const followSaving = () => {
    if (!registerSaving || advertised || onSaveAsked(roots) === registered) return;
    registered = !registered;
    const one = { id: 'portable-doc-save', method: 'textDocument/willSaveWaitUntil' };
    if (registered) send(frame({ jsonrpc: '2.0', id: 'portable-doc-save-on', method: 'client/registerCapability', params: { registrations: [{ ...one, registerOptions: { documentSelector: [{ pattern: '**/*.json' }] } }] } }));
    else send(frame({ jsonrpc: '2.0', id: 'portable-doc-save-off', method: 'client/unregisterCapability', params: { unregisterations: [one] } }));
  };
  const addresses = linkCompleter(() => roots);
  const tags = tagIndex(() => roots, (uri) => docs.get(uri));
  const due = dueIndex(() => roots, (uri) => docs.get(uri));
  const health = folderHealth(baseline);
  // An async answer: its result, or its failure as an internal error.
  const later = (id, work) => work.then((result) => id !== undefined && reply(id, result), (error) => id !== undefined && send(frame({ jsonrpc: '2.0', id, error: { code: -32603, message: String(error?.message ?? error) } })));
  const handle = (m) => {
    const p = m.params ?? {};
    switch (m.method) {
      case 'initialize':
        roots = workspaceRoots(p);
        canCreate = createsFiles(p.capabilities);
        workspace.start(roots, p.capabilities);
        symbols.start(roots);
        backlinks.start(roots);
        lensRefresh = p.capabilities?.workspace?.codeLens?.refreshSupport === true;
        hintRefresh = p.capabilities?.workspace?.inlayHint?.refreshSupport === true;
        watch = p.capabilities?.workspace?.didChangeWatchedFiles?.dynamicRegistration === true;
        registerSaving = p.capabilities?.textDocument?.synchronization?.dynamicRegistration === true;
        advertised = onSaveAsked(roots);
        return reply(m.id, {
          capabilities: { diagnosticProvider: { interFileDependencies: true, workspaceDiagnostics: true }, textDocumentSync: advertised ? { openClose: true, change: 1, willSaveWaitUntil: true } : 1, hoverProvider: true, codeActionProvider: { codeActionKinds: ['quickfix', 'source.fixAll'] }, completionProvider: { triggerCharacters: ['"', '#', '/', '@'] }, documentSymbolProvider: true, definitionProvider: true, referencesProvider: true, documentHighlightProvider: true, linkedEditingRangeProvider: true, renameProvider: { prepareProvider: true }, documentFormattingProvider: true, documentRangeFormattingProvider: true, foldingRangeProvider: true, selectionRangeProvider: true, documentLinkProvider: { resolveProvider: false }, inlayHintProvider: true, semanticTokensProvider: { legend, full: true }, workspaceSymbolProvider: true, codeLensProvider: { resolveProvider: false }, executeCommandProvider: { commands: [COPY_LINK, SHOW_REPORT, REFRESH_CONTENTS, FIX_LINKS_FOLDER, FIX_ALL_FOLDER, SHOW_BACKLINKS, PREVIEW] }, workspace: { fileOperations } },
          serverInfo: { name: 'portable-doc', version },
        });
      case 'initialized':
        if (midnight === undefined) nextDay();
        if (watch) send(frame({ jsonrpc: '2.0', id: 'portable-doc-watch', method: 'client/registerCapability', params: { registrations: [{ id: 'portable-doc-watch', method: 'workspace/didChangeWatchedFiles', registerOptions: { watchers: [{ globPattern: '**/*.json' }] } }] } }));
        return later(undefined, workspace.initialized());
      case 'workspace/diagnostic':
        return later(m.id, workspace.pull(p));
      case 'textDocument/diagnostic':
        return reply(m.id, workspace.document(p.textDocument?.uri));
      case 'workspace/didChangeWatchedFiles': {
        // A changed portable-doc.json may move a budget or lint choice, and a changed baseline what it hides: open docs are checked again.
        const moved = held.changed(p);
        if (moved || configChanged(p) || referencesChanged(p)) {
          for (const uri of docs.keys()) check(uri);
          followSaving();
        }
        // A changed portable-doc.json may move a {{var}}'s value: a client that can refresh inlay hints is asked to.
        if (hintRefresh && configChanged(p)) send(frame({ jsonrpc: '2.0', id: `portable-doc-hints-${++lensAsks}`, method: 'workspace/inlayHint/refresh' }));
        addresses.forget();
        tags.forget();
        due.forget();
        forgetWikiPages();
        renamed.forget();
        symbols.changed(p);
        backlinks.changed(p);
        return later(undefined, workspace.changed(p));
      }
      case 'shutdown':
        shutdown = true;
        workspace.save();
        return reply(m.id, null);
      case 'exit':
        return finish(shutdown ? 0 : 1);
      case 'textDocument/didOpen':
        docs.set(p.textDocument.uri, p.textDocument.text);
        tags.forget();
        due.forget();
        symbols.edited(p.textDocument.uri, p.textDocument.text);
        backlinks.edited(p.textDocument.uri, p.textDocument.text);
        renamed.opened(p.textDocument.uri, p.textDocument.text);
        locks.opened(p.textDocument.uri, p.textDocument.text);
        return check(p.textDocument.uri);
      case 'textDocument/didChange': {
        const last = p.contentChanges?.at(-1);
        if (typeof last?.text !== 'string') return;
        docs.set(p.textDocument.uri, last.text);
        symbols.edited(p.textDocument.uri, last.text);
        backlinks.edited(p.textDocument.uri, last.text);
        addresses.forget();
        tags.forget();
        due.forget();
        forgetWikiPages();
        return typed(p.textDocument.uri);
      }
      case 'textDocument/didSave':
        if (!docs.has(p.textDocument?.uri)) return;
        renamed.saved(p.textDocument.uri, docs.get(p.textDocument.uri));
        locks.saved(p.textDocument.uri, docs.get(p.textDocument.uri));
        return check(p.textDocument.uri);
      case 'textDocument/didClose':
        settle(p.textDocument.uri);
        docs.delete(p.textDocument.uri);
        renamed.closed(p.textDocument.uri);
        locks.closed(p.textDocument.uri);
        previewed.closed(p.textDocument.uri);
        shown.delete(p.textDocument.uri);
        symbols.closed(p.textDocument.uri);
        backlinks.closed(p.textDocument.uri);
        publish(p.textDocument.uri, []);
        return later(undefined, workspace.closed(p.textDocument.uri));
      case 'textDocument/hover': {
        const text = docs.get(p.textDocument?.uri);
        const here = text === undefined ? null : isConfig(fileOf(p.textDocument.uri)) ? configHover(text, p.position, fileOf(p.textDocument.uri)) : (hover(text, p.position) ?? tags.hover(text, p.position, p.textDocument.uri) ?? due.hover(text, p.position, today()) ?? citationHover(text, p.position, fileOf(p.textDocument.uri)) ?? imageHover(text, p.position, fileOf(p.textDocument.uri)) ?? linkHover(text, p.position, fileOf(p.textDocument.uri), (uri) => docs.get(uri), undefined, roots) ?? lockHover(text, p.position));
        return reply(m.id, text === undefined ? null : withDiagnostics(here, shown.get(p.textDocument.uri), p.position));
      }
      case 'textDocument/codeAction': {
        const text = docs.get(p.textDocument?.uri);
        const file = text === undefined ? null : fileOf(p.textDocument.uri);
        return reply(m.id, text === undefined ? [] : locks.guard(p.textDocument.uri, text, p, [...locks.actions(p.textDocument.uri, text, p), ...codeActions(text, p, lintOptions(file)), ...linkFixes(text, p, file), ...folderLinkActions(p, roots), ...folderFixActions(p, roots), ...contentsActions(text, p), ...convertActions(text, p), ...splitParagraphActions(text, p, lintOptions(file)), ...tableActions(text, p), ...moveSectionActions(text, p, roots, (uri) => docs.get(uri), canCreate), ...promoteHeadingActions(text, p), ...headingLinkActions(text, p), ...linkStyleActions(text, p, roots, (uri) => docs.get(uri)), ...checklistActions(text, p), ...diffBlockActions(text, p), ...sortListActions(text, p), ...listTableActions(text, p), ...tableChartActions(text, p), ...footnoteActions(text, p), ...overdueFixes(text, p), ...renamed.actions(p.textDocument.uri, text, p), ...imageSizeFixes(text, p, file), ...citationFixes(text, p)]));
      }
      case 'textDocument/completion': {
        const text = docs.get(p.textDocument?.uri);
        if (text !== undefined && isConfig(fileOf(p.textDocument.uri))) return reply(m.id, configCompletion(text, p.position));
        return reply(m.id, text === undefined ? null : (varCompletion(text, p.position, fileOf(p.textDocument.uri)) ?? citationCompletion(text, p.position, fileOf(p.textDocument.uri)) ?? tags.complete(text, p.position, p.textDocument.uri) ?? due.complete(text, p.position, p.textDocument.uri, today()) ?? completion(text, p.position) ?? snippetCompletion(text, p.position) ?? addresses.complete(text, p.position, fileOf(p.textDocument.uri))));
      }
      case 'textDocument/documentSymbol': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? [] : documentSymbols(text));
      }
      case 'workspace/symbol':
        return later(m.id, symbols.query(p));
      case 'textDocument/codeLens': {
        const text = docs.get(p.textDocument?.uri);
        if (text === undefined) return reply(m.id, []);
        const lenses = [...reportLenses(p.textDocument.uri, roots), ...docLens(text, p.textDocument.uri, fileOf(p.textDocument.uri), shown.get(p.textDocument.uri), roots), ...codeLenses(text), ...checklistLenses(text), ...tocLenses(text, p.textDocument.uri)];
        // The backlink lenses wait for the workspace link index, built on the first ask.
        return later(m.id, backlinks.lenses(text, p.textDocument.uri).then((more) => [...lenses, ...more]));
      }
      case 'textDocument/definition': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? null : (footnoteDefinition(text, p.textDocument.uri, p.position) ?? definition(text, p.textDocument.uri, p.position, (uri) => docs.get(uri))));
      }
      case 'textDocument/references': {
        const text = docs.get(p.textDocument?.uri);
        if (text === undefined) return reply(m.id, []);
        const declaration = p.context?.includeDeclaration === true;
        const notes = footnoteReferences(text, p.textDocument.uri, p.position, declaration);
        if (notes) return reply(m.id, notes);
        // A heading, block id or title: the links to it across the folder, from the backlink index; else a #link's in-doc ones.
        return later(m.id, backlinks.references(text, p.textDocument.uri, p.position, declaration).then((found) => found ?? references(text, p.textDocument.uri, p.position, declaration)));
      }
      case 'textDocument/prepareRename': {
        const text = docs.get(p.textDocument?.uri);
        return answer(m.id, text === undefined ? null : (prepareTitleRename(text, p.position) ?? prepareTagRename(text, p.position) ?? prepareRename(text, p.position)));
      }
      case 'textDocument/rename': {
        const text = docs.get(p.textDocument?.uri);
        const title = text === undefined ? null : renameTitle(text, p.textDocument.uri, p.position, p.newName, roots, (uri) => docs.get(uri));
        const tag = text === undefined || title ? null : renameTag(text, p.textDocument.uri, p.position, p.newName, roots, (uri) => docs.get(uri));
        // A tag renamed onto one already used merges into it; the editor says so beside the edit.
        if (tag?.notice) send(frame({ jsonrpc: '2.0', method: 'window/showMessage', params: { type: 3, message: `portable-doc: ${tag.notice}` } }));
        return answer(m.id, text === undefined ? null : (title ?? (tag && (tag.refused ? tag : tag.edit)) ?? rename(text, p.textDocument.uri, p.position, p.newName)));
      }
      case 'textDocument/formatting': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? null : formatting(text, canonicalFor(fileOf(p.textDocument.uri)), unitFor(p.options)));
      }
      case 'textDocument/willSaveWaitUntil': {
        // The config is read again on each save, so a changed lsp.onSave counts from the next one.
        const text = docs.get(p.textDocument?.uri);
        const file = text === undefined ? null : fileOf(p.textDocument.uri);
        return reply(m.id, file === null ? [] : willSaveEdits(text, onSaveFor(file), { lint: lintOptions(file), ordered: canonicalFor(file) }));
      }
      case 'textDocument/rangeFormatting': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? null : rangeFormatting(text, p.range, canonicalFor(fileOf(p.textDocument.uri)), unitFor(p.options)));
      }
      case 'textDocument/foldingRange': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? null : foldingRanges(text));
      }
      case 'textDocument/documentLink': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? [] : documentLinks(text, p.textDocument.uri));
      }
      case 'textDocument/inlayHint': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? [] : [...inlayHints(text, p.range), ...footnoteHints(text, p.range), ...varHints(text, p.range, fileOf(p.textDocument.uri)), ...lockHints(text, p.range)]);
      }
      case 'textDocument/semanticTokens/full': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? null : semanticTokens(text));
      }
      case 'textDocument/documentHighlight': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? [] : documentHighlights(text, p.position));
      }
      case 'textDocument/linkedEditingRange': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? null : linkedEditingRanges(text, p.position));
      }
      case 'textDocument/selectionRange': {
        const text = docs.get(p.textDocument?.uri);
        return reply(m.id, text === undefined ? null : selectionRanges(text, p.positions));
      }
      case 'workspace/executeCommand': {
        if (p.command === SHOW_BACKLINKS) return later(m.id, backlinks.locations(p.arguments));
        if (p.command === PREVIEW) return previewed.run(p.arguments, (uri) => docs.get(uri), fileOf).then((r) => m.id !== undefined && answer(m.id, r), (error) => m.id !== undefined && send(frame({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(error?.message ?? error) } })));
        if (p.command === SHOW_REPORT) return health.run(p.arguments, roots).then((r) => m.id !== undefined && answer(m.id, r), (error) => m.id !== undefined && send(frame({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(error?.message ?? error) } })));
        if (p.command === FIX_LINKS_FOLDER || p.command === FIX_ALL_FOLDER) {
          // The edit goes to the editor as workspace/applyEdit and the summary as a message; the reply holds both.
          const links = p.command === FIX_LINKS_FOLDER;
          const textOf = (uri) => docs.get(uri);
          const run = (links ? fixLinksInFolder(p.arguments, roots, textOf) : fixAllInFolder(p.arguments, roots, lintOptions, textOf)).then((r) => {
            if (r.refused) return r;
            if (Object.keys(r.edit.changes).length) send(frame({ jsonrpc: '2.0', id: `portable-doc-fix-${links ? 'links' : 'all'}-${++fixAsks}`, method: 'workspace/applyEdit', params: { label: links ? FIX_LINKS_TITLE : FIX_ALL_TITLE, edit: r.edit } }));
            send(frame({ jsonrpc: '2.0', method: 'window/showMessage', params: { type: 3, message: `portable-doc: ${r.message}` } }));
            return r;
          });
          return run.then((r) => m.id !== undefined && answer(m.id, r), (error) => m.id !== undefined && send(frame({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(error?.message ?? error) } })));
        }
        if (p.command === REFRESH_CONTENTS) {
          // The edit goes to the editor as workspace/applyEdit; the reply only says it was sent.
          const [uri] = Array.isArray(p.arguments) ? p.arguments : [];
          const text = docs.get(uri);
          const edit = text === undefined ? null : refreshEdit(text, uri);
          if (!edit) return m.id === undefined ? undefined : refuse(m.id, 'the contents are up to date, or refreshed they would not validate');
          send(frame({ jsonrpc: '2.0', id: `portable-doc-toc-${++tocAsks}`, method: 'workspace/applyEdit', params: { label: 'Refresh contents', edit } }));
          return m.id === undefined ? undefined : reply(m.id, null);
        }
        if (p.command !== COPY_LINK) return m.id === undefined ? undefined : send(frame({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `${p.command} is not a command portable-doc has` } }));
        const [uri, position] = Array.isArray(p.arguments) ? p.arguments : [];
        const text = docs.get(uri);
        return reply(m.id, text === undefined ? null : headingLink(text, uri, position, roots));
      }
      case 'workspace/willRenameFiles': {
        const { edit, message: text } = willRenameFiles(p, roots, (uri) => docs.get(uri));
        if (text) message(text);
        return reply(m.id, edit);
      }
      default:
        if (m.id !== undefined && m.method !== undefined) send(frame({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `${m.method} is not handled` } }));
    }
  };
  const receive = framer((m) => {
    try {
      handle(m);
    } catch (error) {
      if (m.id !== undefined) send(frame({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(error?.message ?? error) } }));
    }
  });
  return { receive, done, end: () => finish(shutdown ? 0 : 1) };
}
