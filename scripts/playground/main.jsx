// The docs-site playground: a JSON editor, a live render with @portable-doc/react
// beside its HTML, Markdown and text, live checks with @portable-doc/validate,
// and Markdown pasted in as a new doc or edited in place (markdown-mode.js). Bundled into one file by build.mjs.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { validate } from '@portable-doc/validate';
import { renderPortableDocument } from '../../packages/react/src/index.ts';
import { fieldBlocks } from '../../packages/react/src/field-blocks.ts';
import { embedBlocks } from '../../packages/react/src/embed.ts';
import { explainWith, readCodes } from '../../packages/mcp/explain-words.js';
import codesMarkdown from '../../packages/validate/CODES.md';
import { blocksOf, lineColumn, offsetOf, parseJson, rangeOfPointer } from './parse.js';
import { isExampleHash, shareHashOf } from './share.js';
import { canonicalIn } from './canonical.js';
import { appendBlock, copyText, currentNamesIn, replaceRange, shiftLines, shortcutOf } from './editing.js';
import { blockAt, blockPathOf, setBlock, setField } from './block-form.js';
import { nameOf, outputsOf, splitFlavor, storedFlavor, storeFlavor, withFlavor } from './outputs.js';
import { EXPORT_FORMATS, exportFileOf, isExportable, sectionDoc } from './section-export.js';
import { copyRich, richCopyOf, sectionCopyOf } from './rich-copy.js';
import { canRegrade, headingsOf, moveSection, regradeHeading } from './outline.js';
import { outlineSizes, summaryLine } from './outline-sizes.js';
import { contentsOf } from './contents.js';
import { CONTENTS_DEPTH, CONTENTS_DEPTHS, contentsButton, contentsState, insertContents, refreshContents } from './toc-button.js';
import { linksOf } from './links.js';
import { ID_PREFIX, targetIdOf } from './anchor-jump.js';
import { sizeOf } from './size.js';
import { codeHref } from './code-link.js';
import { opening, useEditorDoc } from './ways-in.js';
import { ACCEPT, OPEN_LABEL } from './file-types.js';
import { edit, folderZip, linkIn, readFolder, switchTo, undoIn } from './folder.js';
import { folderIndex, searchFolder } from './folder-search.js';
import { folderLinks, linkedHere } from './folder-links.js';
import { moveAcross, undoMove } from './folder-move.js';
import { pickTag, shownDocs, tagsPanel } from './tags-panel.js';
import { renameTag, undoRename } from './tags-rename.js';
import { relinkAcross, relinkPlan, undoRelink } from './folder-relink.js';
import { FindPane, FORMAT_TABS, MarkdownBox, Outputs, save, ShortcutsPanel } from './panes.jsx';
import { splitView, tabView, topIndexOf, viewIn, viewTab, withView } from './share-view.js';
import { actionOf, comboOf, keysFor, MAC, pageActionOf } from './shortcuts.js';
import { BlockForm } from './block-form.jsx';
import { lintFixOf } from './lint.js';
import { budgetOf, lintOptionsOf, readSettings, settingsFromLink, splitSettings, storedSettings, storeSettings, withSettings } from './settings.js';
import { SettingsPane } from './settings-pane.jsx';
import { citedOf, readReferences, referencesSource, splitCite, storedCite, storeCite, withCite } from './cite.js';
import { CitePane } from './cite-pane.jsx';
import { replaceIn } from './find.js';
import { pastedHtml, plainPasteKey } from './paste-html.js';
import { pastedTable } from './paste-table.js';
import { droppedImage, imageFileIn, imageRefusal } from './image-drop.js';
import { lostLine, lostWarning, MARKDOWN_PAUSE_MS, markdownModeOf, readBack } from './markdown-mode.js';
import { draftAge, pageStorage } from './draft.js';
import { EDIT_SNAPSHOT_MS, keepVersion, readVersions, restoreEdit, versionDoc } from './versions.js';
import { VersionsPane } from './versions-pane.jsx';
import { clearRecent, keepRecent, readRecent, RECENT_PAUSE_MS, removeRecent } from './recent.js';
import { RecentPane } from './recent-pane.jsx';
import { GotoPalette } from './goto-pane.jsx';
import { CommandPalette } from './command-pane.jsx';
import { actionById, recentActions, rememberAction, runAction, THEME_ROWS } from './actions.js';
import { linkEdit, linkTargets } from './link-picker.js';
import { MARK_KEYS, markEdit } from './format-keys.js';
import { LinkPicker } from './link-picker.jsx';
import { ImportNotices } from './import-notices.jsx';
import { ReadAloud } from './read-aloud-pane.jsx';
import { Present } from './present-pane.jsx';
import { ImagesPane } from './images-pane.jsx';
import { CompareOutputs } from './dual-view.jsx';
import { slideHash, splitSlide } from './present.js';
import { applyTheme, storedTheme, storeTheme } from './theme.js';
import { fillVars } from '../../packages/cli/vars.js';
import { moveInList, wireReorder } from './reorder.js';
import { BLOCK_ATTR, blockAtLine, blockAtOffset, blockAtTop, blockLines, blockMark, lineOfBlock, readSync, saveSync, scrollSync, tagBlocks, topOfBlock } from './scroll-sync.js';

// The drag data a heading carries in the Outline: its JSON pointer.
const DRAG_TYPE = 'application/x-portable-doc-heading';

const explain = explainWith(readCodes(codesMarkdown));
const renderOptions = { blocks: { ...fieldBlocks, ...embedBlocks() }, headingIds: true, idPrefix: ID_PREFIX };
const LONG_LINK = 8000;
const renderSlide = (blocks) => renderPortableDocument(blocks, { blocks: renderOptions.blocks });
// Present keeps the slide shown in the hash (#slide-n, or &slide-n after a link) without a hashchange.
const showSlide = (n) => {
  const { hash } = splitSlide(location.hash);
  const want = n === null ? hash : slideHash(hash, n);
  try {
    if (want !== location.hash) history.replaceState(history.state, '', `${location.pathname}${location.search}${want}`);
  } catch {
    // as dropHash: a file:// page may refuse; the slide still shows
  }
};
const MOD = MAC ? 'Cmd' : 'Ctrl';
const pretty = (value) => JSON.stringify(value, null, 2);
// The doc's errors in plain words, each with its path, as the Check pane lists them.
const checkOf = (doc) => {
  const result = validate(doc);
  return result.ok ? [] : explain(result.errors, doc);
};
// Engine messages for a blown stack differ by browser and mean nothing to a reader.
const plainWords = (error) => (error instanceof RangeError && /call stack|recursion/i.test(error.message) ? 'the doc nests too deep to draw' : error.message);

// Everything the page shows for one text. `previous` supplies the last good render. With Citations on
// (`citing`, cite.js) the preview and output tabs show `out`, the doc with its citations as references,
// and with the settings' vars (`vars`, portable-doc.json's) filled, as render fills them.
function viewOf(text, previous, citing = { style: '', references: null }, vars = null) {
  const parsed = parseJson(text);
  if (!parsed.ok) return { ...previous, parseError: parsed.error, stale: true };
  const blocks = blocksOf(parsed.value);
  const result = validate(parsed.value);
  const checks = result.ok ? [] : explain(result.errors, parsed.value);
  // Past MAX_ERRORS validate only counts the rest; the page counts them too.
  const more = result.ok ? 0 : (result.more ?? 0);
  const outline = headingsOf(parsed.value);
  const links = linksOf(parsed.value);
  const size = sizeOf(parsed.value);
  try {
    const cited = citedOf(fillVars(parsed.value, vars).doc, citing.style, citing.references);
    const outputs = outputsOf(cited.doc);
    // Round-trip Markdown reads back as the doc as written: render --cite is not for --round-trip either.
    if (cited.doc !== parsed.value) outputs.roundTrip = outputsOf(parsed.value).roundTrip;
    return { html: renderPortableDocument(tagBlocks(blocksOf(cited.doc)), { ...renderOptions, blockAttributes: blockMark }), ...outputs, doc: parsed.value, out: cited.doc, citeRows: cited.rows, blocks: blocks.length, checks, more, outline, links, size, parseError: null, renderError: null, stale: false };
  } catch (error) {
    return { ...previous, checks, more, outline, links, size, parseError: null, renderError: plainWords(error), stale: true };
  }
}

// Opens the link picker on the words selected in the preview, or says how to select some.
function linkPicker(setLinking, setStatus) {
  const words = previewWords();
  return words ? setLinking(words) : setStatus(`Select words in the Render preview, then press ${keysFor('Mod+K', MAC)} to link them.`);
}

// The words selected in the Render preview inside one top-level block: { block, words, offset }, offset
// where they start in the block's text as shown; null for no selection there.
function previewWords() {
  const selection = window.getSelection?.();
  const panel = document.getElementById('pg-panel-render');
  if (!selection || selection.isCollapsed || !selection.rangeCount || !panel || panel.hidden) return null;
  const range = selection.getRangeAt(0);
  const markOf = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.(`[${BLOCK_ATTR}]`) ?? null;
  const marked = markOf(range.startContainer);
  if (!marked || marked !== markOf(range.endContainer) || !panel.contains(marked)) return null;
  const before = document.createRange();
  before.setStart(marked, 0);
  before.setEnd(range.startContainer, range.startOffset);
  const raw = range.toString();
  const words = raw.trim();
  return words ? { block: Number(marked.getAttribute(BLOCK_ATTR)), words, offset: before.toString().length + raw.length - raw.trimStart().length } : null;
}

function dropHash() {
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch {
    // Some file:// setups refuse history changes; the old hash then stays.
  }
}

// An error's code: a link to its entry on codes.html, in a new tab so the doc stays; a code
// codes.html has no entry for stays text. It sits beside the jump button, since a link
// cannot go inside a button.
function CodeChip({ code }) {
  const href = codeHref(code);
  if (href === null) return <code className="pg-error-code">{code}</code>;
  return <a className="pg-error-code" href={href} target="_blank" rel="noopener" title={`What ${code} means`}>{code}</a>;
}

function Checks({ view, onJump, onJumpTo }) {
  if (view.parseError) {
    const { line, column, message } = view.parseError;
    return (
      <div className="pg-banner pg-bad" data-state="json-error">
        <strong>Not valid JSON.</strong> {line ? `Line ${line}, column ${column}: ` : ''}{message}. The render shows the last good JSON.
        {line ? <> <button type="button" className="pg-show" title="Put the caret there in the JSON" onClick={() => onJumpTo(line, column)}>Show me</button></> : null}
      </div>
    );
  }
  const notice = view.renderError ? <div className="pg-banner pg-bad" data-state="render-error"><strong>The renderer failed:</strong> {view.renderError}</div> : null;
  if (view.checks.length === 0) {
    return <>{notice}<div className="pg-banner pg-ok" data-state="valid"><strong>Valid.</strong> {view.blocks} {view.blocks === 1 ? 'block' : 'blocks'}, no errors.</div></>;
  }
  const more = view.more ?? 0;
  const count = view.checks.length + more;
  return (
    <>
      {notice}
      <div className="pg-banner pg-bad" data-state="invalid"><strong>{count} {count === 1 ? 'error' : 'errors'}.</strong> The renderer still draws what it can.</div>
      <ol className="pg-errors">
        {view.checks.map((check, index) => (
          <li key={`${index}:${check.path}`}>
            <CodeChip code={check.code} />
            <button type="button" className="pg-jump" title="Select it in the JSON" onClick={() => onJump(check.path)}>
              <code className="pg-error-path">{check.path || '(the doc)'}</code>
              <span className="pg-error-text">{check.text}</span>
            </button>
          </li>
        ))}
        {more > 0 ? <li className="pg-errors-more">{more} more {more === 1 ? 'error' : 'errors'}, not listed</li> : null}
      </ol>
    </>
  );
}

// The Check pane's budget rows: each limit the Settings' budget sets that a valid doc passes, as
// portable-doc check lists them. A click selects the doc or the section in the JSON.
function Budget({ problems, onJump }) {
  if (!problems.length) return null;
  return (
    <>
      <div className="pg-banner pg-bad" data-state="over-budget"><strong>Over budget: {problems.length} {problems.length === 1 ? 'problem' : 'problems'}.</strong> From the Settings' budget, counted as portable-doc check counts it.</div>
      <ol className="pg-errors">
        {problems.map((problem, index) => (
          <li key={`${index}:${problem.path}`}>
            <code className="pg-error-code">budget {problem.rule}</code>
            <button type="button" className="pg-jump" title="Select it in the JSON" onClick={() => onJump(problem.path)}>
              <code className="pg-error-path">{problem.path || '(the doc)'}</code>
              <span className="pg-error-text">{problem.message}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}

// The Check pane's last line: the doc's words, headings, links and reading time, as portable-doc
// stats counts them. While the JSON does not parse it keeps the last good numbers, tagged.
function Size({ view }) {
  if (!view.size) return null;
  return (
    <p className="pg-hint pg-size" data-state="size">
      {view.size.line}
      {view.parseError ? <> <span className="pg-stale">last good render</span></> : null}
    </p>
  );
}

// A section's words and minutes in the Outline, its budget state (near, over) in words and colour
// and each limit's percent in its tooltip; nothing for a heading with no size.
function SectionSize({ size }) {
  if (!size) return null;
  return (
    <span className="pg-size" data-budget={size.state ?? undefined} data-outsized={size.outsized ? '' : undefined} title={size.title}>
      {size.words} words · {size.minutes} min{size.state ? ` · ${size.state}` : ''}
      {size.outsized ? ` · ${size.outsized.times ? `${size.outsized.times}x` : 'far'} longer than siblings` : ''}
    </span>
  );
}

// The doc's headings, indented by level; one click selects a heading's block in the JSON.
// Follows the last good parse, so it stays put while the JSON is broken. Copy contents copies
// them as a linked Markdown list, as `portable-doc outline --markdown` prints it. Each top-level
// heading's Export section menu saves that heading and its blocks as a doc of their own (section-export.js).
// The selected heading's Move up and Move down (or Alt+Up, Alt+Down, or a drag onto another heading)
// move it with its section among same-level headings under the same parent (moveSection in outline.js).
// Its Promote and Demote (Shift+Alt+Left, Shift+Alt+Right) move it and every heading in its section one
// level, shown only when every level stays 1 to 6 and no heading jump opens (regradeHeading in outline.js).
// With a folder open, its Move to… (or a drag onto a doc in the file list) moves the section to that doc.
// Each top-level heading shows its section's words and minutes, coloured near or over the Settings'
// budget and marked when far longer than its siblings, under a line with the doc's (outline-sizes.js);
// `sizes` is null or { tooBig } when not counted.
function Outline({ headings, doc, sizes, onJump, onExport, onMove, onRegrade, onCopySection, moveTargets = null, onMoveTo }) {
  const [copied, setCopied] = useState('');
  const [numbered, setNumbered] = useState(false);
  const [selected, setSelected] = useState(null);
  const dragged = useRef(null);
  const list = useRef(null);
  const refocus = useRef(false);
  // After a move the outline catches up with the doc; the moved heading keeps the keyboard focus.
  useEffect(() => {
    if (!refocus.current || !selected) return;
    refocus.current = false;
    [...(list.current?.querySelectorAll('li') ?? [])].find((li) => li.dataset.path === selected)?.querySelector('.pg-jump')?.focus();
  }, [headings]);
  // One move at a time: until the outline has caught up, its paths still name the old places.
  const move = (path, where) => {
    if (refocus.current) return;
    const to = onMove?.(path, where);
    if (!to) return;
    setSelected(to);
    refocus.current = true;
  };
  // Promote (-1) or demote (1): the heading stays at its path, so it stays selected.
  const regrade = (path, step) => {
    if (refocus.current || !onRegrade?.(path, step)) return;
    setSelected(path);
    refocus.current = true;
  };
  const regradable = useMemo(() => (onRegrade && selected ? { up: canRegrade(doc, selected, -1), down: canRegrade(doc, selected, 1) } : {}), [doc, selected, Boolean(onRegrade)]);
  const keyMove = (event, path) => {
    const where = actionOf('outline', event, MAC);
    if (!where) return;
    event.preventDefault();
    if (where === 'promote' || where === 'demote') regrade(path, where === 'promote' ? -1 : 1);
    else move(path, where);
  };
  const ours = (event) => dragged.current !== null && [...(event.dataTransfer?.types ?? [])].includes(DRAG_TYPE);
  if (headings.length === 0) return <p className="pg-hint" data-state="no-headings">No headings in this doc.</p>;
  const copy = async () => {
    const n = headings.length;
    setCopied((await copyText(contentsOf(headings))) ? `Copied ${n} heading${n === 1 ? '' : 's'}` : 'The browser refused to copy.');
  };
  return (
    <>
      <p className="pg-hint">
        <button type="button" title="Copy a Markdown list linking each heading's anchor" onClick={copy}>Copy contents</button>{' '}
        <label title="Number each heading 1, 1.1, 1.2 as outline --numbered does"><input type="checkbox" data-state="outline-numbered" checked={numbered} onChange={(e) => setNumbered(e.target.checked)} /> Numbered</label>{' '}
        <span role="status" data-state="contents-copied">{copied}</span>
      </p>
      {sizes?.doc ? (
        <p className="pg-hint pg-size" data-state="outline-sizes" data-budget={sizes.doc.state ?? sizes.intro?.state ?? undefined} title={[sizes.doc.title, sizes.intro ? `intro: ${sizes.intro.title}` : null].filter(Boolean).join('\n')}>
          {summaryLine(sizes)}
        </p>
      ) : null}
      <ul className="pg-outline" ref={list}>
        {headings.map((heading, index) => (
          <li
            key={`${index}:${heading.path}`}
            data-path={heading.path}
            className={heading.path === selected ? 'pg-selected' : undefined}
            style={{ paddingLeft: `${(heading.level - 1) * 16}px` }}
            draggable={Boolean(onMove)}
            onDragStart={(e) => {
              dragged.current = heading.path;
              e.dataTransfer.setData(DRAG_TYPE, heading.path);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => (dragged.current = null)}
            onDragOver={(e) => ours(e) && e.preventDefault()}
            onDrop={(e) => {
              if (!ours(e)) return;
              e.preventDefault();
              e.stopPropagation();
              const from = dragged.current;
              dragged.current = null;
              if (from !== heading.path) move(from, heading.path);
            }}
            onKeyDown={(e) => keyMove(e, heading.path)}
          >
            <button type="button" className="pg-jump" title="Select it in the JSON; Alt+Up and Alt+Down move its section" onClick={() => (setSelected(heading.path), onJump(heading.path))}>
              {numbered ? `${heading.number} ` : null}
              {heading.text === '' ? <em>(no text)</em> : heading.text}
            </button>
            <SectionSize size={sizes?.rows?.get(heading.path)} />
            {onMove && heading.path === selected ? (
              <span className="pg-move">
                {' '}
                <button type="button" data-state="move-up" aria-label={`Move section ${heading.text} up`} title="Move this heading and its blocks above the previous heading of its level (Alt+Up)" onClick={() => move(heading.path, 'up')}>Move up</button>{' '}
                <button type="button" data-state="move-down" aria-label={`Move section ${heading.text} down`} title="Move this heading and its blocks below the next heading of its level (Alt+Down)" onClick={() => move(heading.path, 'down')}>Move down</button>
                {regradable.up ? (
                  <>
                    {' '}
                    <button type="button" data-state="promote" aria-label={`Promote section ${heading.text}`} title="Move this heading and every heading in its section one level up (Shift+Alt+Left)" onClick={() => regrade(heading.path, -1)}>Promote</button>
                  </>
                ) : null}
                {regradable.down ? (
                  <>
                    {' '}
                    <button type="button" data-state="demote" aria-label={`Demote section ${heading.text}`} title="Move this heading and every heading in its section one level down (Shift+Alt+Right)" onClick={() => regrade(heading.path, 1)}>Demote</button>
                  </>
                ) : null}
                {onCopySection && isExportable(heading.path) ? (
                  <>
                    {' '}
                    <button type="button" data-state="copy-section" aria-label={`Copy section ${heading.text} as rich text`} title="Copy this heading and its blocks as rich text, to paste formatted into a doc or an email" onClick={() => onCopySection(heading.path)}>Copy section</button>
                  </>
                ) : null}
                {onMoveTo && moveTargets?.[0] && isExportable(heading.path) ? (
                  <>
                    {' '}
                    <select data-state="move-to-doc" aria-label={`Move section ${heading.text} to another doc`} title="Move this heading and its blocks to the end of another doc of the folder; links to them follow" value="" onChange={(e) => e.target.value !== '' && onMoveTo(heading.path, Number(e.target.value))}>
                      <option value="">Move to…</option>
                      {moveTargets.map((t) => <option key={t.index} value={t.index}>{t.path}</option>)}
                    </select>
                  </>
                ) : null}
              </span>
            ) : null}
            {onExport && isExportable(heading.path) ? (
              <select className="pg-export" data-state="export-section" aria-label={`Export section ${heading.text}`} title="Save this heading and its blocks as a doc of their own" value="" onChange={(e) => onExport(heading.path, e.target.value)}>
                <option value="">Export section…</option>
                {EXPORT_FORMATS.map(([format, label]) => <option key={format} value={format}>{label}</option>)}
              </select>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

// The doc's links, as `portable-doc links` lists them: address, words, and one click selects the
// block in the JSON. An empty address, one the renderers refuse to link, or a #name with no
// heading or block id in the doc, is marked. Follows the last good parse, as the Outline does.
// With an Open folder (folder-links.js) its links to the folder's docs are checked as links --check checks
// them, a dead one with its reason and closest match, a click on a live one opening that doc at its heading,
// and `folderDead` counts the dead links of every doc in the folder.
function Links({ links, onJump, folderDead = null, open = null, onFollow }) {
  const count = folderDead === null ? null : (
    <p className="pg-hint" data-state="folder-dead-links" title="The #name, relative .json and [[wikilink]] links of every doc in the folder, checked as links --check checks them">
      Dead links in folder: {folderDead}
    </p>
  );
  if (links.list.length === 0) return <>{count}<p className="pg-hint" data-state="no-links">No links in this doc.</p></>;
  return (
    <>
      {count}
      <ul className="pg-outline pg-links">
        {links.list.map((link, index) => {
          const follow = onFollow && link.to && link.to.index !== open ? () => onFollow(link.to) : null;
          return (
            <li key={`${index}:${link.path}`}>
              <button type="button" className="pg-jump" title={follow ? 'Open the doc it links to, at its heading' : 'Select its block in the JSON'} onClick={follow ?? (() => onJump(link.path))}>
                {link.unsafe ? <strong className="pg-link-bad" title="The renderers draw no link for this address">{link.href === '' ? 'no address' : 'unsafe'}</strong> : null}
                {link.dead ? <strong className="pg-link-bad" title={link.reason ? 'links --check reports it missing' : 'No heading or block id in this doc has this name'}>{link.reason ?? 'no target'}</strong> : null}
                <code className="pg-error-path">{link.href === '' ? '(no address)' : link.href}</code>
                <span className="pg-error-text">{link.text === '' ? <em>(no text)</em> : link.text}</span>
                {link.near ? <span className="pg-hint" data-state="link-near"> did you mean <code>{link.near}</code>?</span> : null}
              </button>
            </li>
          );
        })}
        {links.more > 0 ? <li className="pg-errors-more">{links.more} more {links.more === 1 ? 'link' : 'links'}, not listed</li> : null}
      </ul>
    </>
  );
}

function App({ examples, initial, startSettings, startFlavor, startCite, startSlide = null, startView = null }) {
  // The last import's { name, source, notices } for the Import notices panel; any other doc coming in clears it.
  const [importNotes, setImportNotes] = useState(null);
  // Where the editor's doc goes in Recent (recent.js): its entry id, its folder path, and `quiet`, a text
  // not kept until it changes (the doc the page opened on, a share link or an example, a doc reopened).
  // `recentBack` is the doc it replaced, so an Undo back to that text goes on in that doc's entry.
  const recentAt = useRef({ id: null, path: null, quiet: initial.text });
  const recentBack = useRef(null);
  const recentNew = (next, before) => {
    recentBack.current = { at: recentAt.current, text: before };
    recentAt.current = next;
  };
  const onEnter = (way, entered) => {
    if (way !== 'typed') recentNew({ id: null, path: null, quiet: way === 'link' || way === 'example' ? entered : null }, textNow.current);
  };
  const { text, settled, status, undo, take, say: setStatus, base } = useEditorDoc(initial, setImportNotes, onEnter);
  // The Settings' portable-doc.json: from the link, else from the last visit; kept as it is typed.
  const [settingsText, setSettingsText] = useState(startSettings.text);
  const settings = useMemo(() => readSettings(settingsText), [settingsText]);
  const lintOptions = useMemo(() => lintOptionsOf(settings.config), [settings]);
  useEffect(() => storeSettings(pageStorage(), settingsText), [settingsText]);
  // The Markdown tab's flavour: from the link, else from the last visit; kept per browser and put in share links.
  // The theme: System follows prefers-color-scheme; a Light or Dark pick is kept per browser.
  const [theme, setTheme] = useState(() => storedTheme(pageStorage()));
  useEffect(() => {
    storeTheme(pageStorage(), theme);
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => applyTheme(document.documentElement, theme, dark.matches);
    apply();
    dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  }, [theme]);
  const [flavor, setFlavor] = useState(startFlavor);
  useEffect(() => storeFlavor(pageStorage(), flavor), [flavor]);
  // Citations: the style from the link, else the last visit; the references doc pasted in the Settings, if any.
  const [cite, setCite] = useState(startCite);
  useEffect(() => storeCite(pageStorage(), cite), [cite]);
  const [pastedReferences, setPastedReferences] = useState('');
  useEffect(() => {
    if (startSettings.error) setStatus(`The link's settings are not used: ${startSettings.error}.`);
  }, []);
  const [view, setView] = useState(() => viewOf(initial.text, { html: '', markdown: '', text: '', blocks: 0, checks: [], more: 0, outline: [], links: { list: [], more: 0 } }));
  // The Outline's section sizes: counted once per pause (view.doc follows the settled text) or settings change.
  const sizes = useMemo(() => (view.doc ? outlineSizes(view.doc, settings.config) : null), [view.doc, settings]);
  const [exampleId, setExampleId] = useState(initial.exampleId);
  const [link, setLink] = useState('');
  // Share's "Include my view": the open tab, the selected block and the preview's top ride in the link.
  const [shareView, setShareView] = useState(true);
  const outputTab = useRef(null);
  // A link's view, put back once the doc it came with renders.
  const linkedView = useRef(startView);
  const [pasting, setPasting] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  // The Contents button's depth for a new toc block (1 to 4).
  const [tocDepth, setTocDepth] = useState(CONTENTS_DEPTH);
  // Scroll sync: the JSON and the Render preview keep the same top-level block at their tops, and a click
  // in the preview or a caret move in the editor picks that block in both. The toolbar turns it off, kept per viewer.
  const [syncOn, setSyncOn] = useState(() => readSync(pageStorage()));
  const [picked, setPicked] = useState(-1);
  const linesKept = useRef({ text: null, blocks: [] });
  const syncNow = useRef({ on: syncOn, follow: () => {} });
  const sync = useMemo(() => scrollSync({ on: () => syncNow.current.on, follow: (lead) => syncNow.current.follow(lead), frame: (fn) => requestAnimationFrame(fn) }), []);
  const [showGoto, setShowGoto] = useState(false);
  const [showCommands, setShowCommands] = useState(false);
  const [ranLast, setRanLast] = useState(() => recentActions(pageStorage()));
  // The link picker (Ctrl+K): null, or the words selected in the preview, { block, words, offset }.
  const [linking, setLinking] = useState(null);
  const [fieldsPath, setFieldsPath] = useState(null);
  // Edit as Markdown: null in JSON; { asking, lost } while the switch waits on its warning;
  // { markdown, typed, notices } in the mode, `typed` once the Markdown differs from what it opened on.
  const [markdownMode, setMarkdownMode] = useState(null);
  const tabOut = useRef(false);
  const plainPaste = useRef(false);
  const fileInput = useRef(null);
  const editor = useRef(null);
  const download = useRef(null);
  const compare = useRef(null);
  // The path of an image block just added, until the Fields pane shows it and its alt box takes the focus.
  const altFor = useRef(null);
  // Open folder: null, or the folder's docs (folder.js) with the one open in the editor; each settled text is that doc's edit.
  const [folder, setFolder] = useState(null);
  const folderInput = useRef(null);
  const headingTo = useRef(null);
  // Folder search: the folder's section index, each edit indexing only the doc it changed; a query reads the index alone.
  const searchKept = useRef(null);
  const searchIndex = useMemo(() => (searchKept.current = folder ? folderIndex(folder, searchKept.current) : null), [folder]);
  const [folderQuery, setFolderQuery] = useState('');
  const folderHits = useMemo(() => searchFolder(searchIndex, folderQuery), [searchIndex, folderQuery]);
  // Folder links: every doc's links checked against the folder, each edit reading again only the doc it changed.
  const linksKept = useRef(null);
  const folderLinkView = useMemo(() => (linksKept.current = folder ? folderLinks(folder, linksKept.current) : null), [folder]);
  // Folder tags: every tag with its count, each edit reading again only the doc it changed; a picked tag filters the file list.
  const tagsKept = useRef(null);
  const tagsView = useMemo(() => (tagsKept.current = folder ? tagsPanel(folder, tagsKept.current) : null), [folder]);
  const [pickedTag, setPickedTag] = useState(null);
  const [renamingTag, setRenamingTag] = useState(null);
  const [relinkAsk, setRelinkAsk] = useState({ domain: false, prefix: false, from: '', to: '' });
  const [relinkRows, setRelinkRows] = useState(null);
  const listedDocs = useMemo(() => (tagsView ? new Set(shownDocs(folder, tagsView, pickedTag)) : null), [folder, tagsView, pickedTag]);
  // lint's options with an Open folder: linked-heading-id counts the links of every doc in it, as lint <folder> does.
  const lintHere = useMemo(() => (folderLinkView ? { ...lintOptions, linkedAnchors: linkedHere(folder, folderLinkView.read) } : lintOptions), [lintOptions, folder, folderLinkView]);
  const selectTo = useRef(null);
  // The references doc, from the open folder or pasted, read again only when its text changes.
  const referencesAt = referencesSource({ folder, name: settings.config?.references ?? null, pasted: pastedReferences });
  const references = useMemo(() => readReferences(referencesAt), [referencesAt?.text, referencesAt?.from]);
  const citing = useMemo(() => ({ style: cite, references: references?.doc ?? null }), [cite, references]);
  const citeRowsOf = useMemo(() => (doc) => citedOf(doc, citing.style, citing.references).rows, [citing]);

  const vars = settings.config?.vars ?? null;
  useEffect(() => setView((previous) => viewOf(settled, previous, citing, vars)), [settled, citing, vars]);
  useEffect(() => setFolder((f) => f && edit(f, settled)), [settled]);
  // A link followed to another doc scrolls the preview to its heading once that doc renders.
  useEffect(() => {
    const heading = headingTo.current && document.getElementById(`${ID_PREFIX}${headingTo.current}`);
    if (!heading) return;
    headingTo.current = null;
    heading.scrollIntoView({ block: 'start' });
  }, [view]);
  // A share link's view: its tab opened, its block selected and its top block at the preview's top; a path gone since is left out.
  useEffect(() => {
    if (!linkedView.current || !view.doc) return;
    const here = viewIn(linkedView.current, view.doc);
    linkedView.current = null;
    outputTab.current?.setTab(viewTab(here));
    if (here.block) jump(here.block);
    if (here.top) {
      requestAnimationFrame(() => {
        const panel = renderPanel();
        const top = panel && !panel.hidden ? topOfBlock(topsIn(panel), topIndexOf(here.top)) : null;
        if (top !== null) panel.scrollTop = top;
      });
    }
  }, [view]);
  // A folder search hit in another doc selects its heading in the JSON once that doc is in the editor.
  useEffect(() => {
    if (!selectTo.current || !folder || editor.current?.value !== folder.docs[folder.open].text) return;
    const path = selectTo.current;
    selectTo.current = null;
    jump(path);
  }, [view]);
  useEffect(() => {
    if (!altFor.current || altFor.current !== fieldsPath || blockAt(view.doc, fieldsPath)?.type !== 'image') return;
    altFor.current = null;
    document.getElementById('pg-field-alt')?.focus();
  }, [view, fieldsPath]);

  // Versions: a snapshot on each download and share link, and ten minutes after the first edit since the last one.
  const [versions, setVersions] = useState(() => readVersions(pageStorage()));
  const textNow = useRef(text);
  textNow.current = text;
  const lastKept = useRef(initial.text);
  const editTimer = useRef(null);
  const keep = (why) => {
    lastKept.current = textNow.current;
    setVersions(keepVersion(pageStorage(), textNow.current, why));
  };
  useEffect(() => {
    if (settled === lastKept.current || editTimer.current) return;
    editTimer.current = setTimeout(() => {
      editTimer.current = null;
      keep('edits');
    }, EDIT_SNAPSHOT_MS);
  }, [settled]);
  useEffect(() => () => clearTimeout(editTimer.current), []);
  // Recent: the doc kept after RECENT_PAUSE_MS of quiet; a new doc coming in keeps the one before it at once.
  const [recent, setRecent] = useState(() => readRecent(pageStorage()));
  const [recentNote, setRecentNote] = useState('');
  const recentSave = useRef(null);
  const saveRecent = ({ at, text: kept }) => {
    at.quiet = null;
    const made = keepRecent(pageStorage(), { id: at.id, path: at.path, text: kept });
    if (!made) return setRecent(null);
    at.id = made.id;
    setRecent(made.list);
    setRecentNote(made.note);
  };
  useEffect(() => {
    const back = recentBack.current;
    if (back && settled === back.text && back.at !== recentAt.current) {
      back.at.quiet = settled;
      recentAt.current = back.at;
      recentBack.current = null;
    }
    const at = recentAt.current;
    const pending = recentSave.current;
    recentSave.current = null;
    if (pending) clearTimeout(pending.timer);
    if (pending && pending.at !== at) saveRecent(pending);
    if (settled === at.quiet) return;
    const save = { at, text: settled };
    save.timer = setTimeout(() => {
      recentSave.current = null;
      saveRecent(save);
    }, RECENT_PAUSE_MS);
    recentSave.current = save;
  }, [settled]);
  useEffect(() => () => clearTimeout(recentSave.current?.timer), []);
  // ? opens the Shortcuts panel from anywhere but a text field, where it types a ?.
  useEffect(() => {
    const onKey = (event) => {
      // Ctrl+P (Cmd+P on a Mac) opens Go to from anywhere, the editor too, in place of the browser's Print.
      if (!event.defaultPrevented && actionOf('everywhere', event, MAC) === 'goto') {
        event.preventDefault();
        return setShowGoto(true);
      }
      // Ctrl+Shift+P (Cmd+Shift+P on a Mac) opens the command palette from anywhere.
      if (!event.defaultPrevented && actionOf('everywhere', event, MAC) === 'commands') {
        event.preventDefault();
        return setShowCommands(true);
      }
      // Ctrl+K (Cmd+K on a Mac) with words selected in the preview opens the link picker.
      if (!event.defaultPrevented && pageActionOf(event, MAC) === 'link') {
        event.preventDefault();
        return linkPicker(setLinking, setStatus);
      }
      // Ctrl+B, I, E or Shift+X (Cmd on a Mac) with words selected in the preview toggles their mark; with none, the browser's own.
      const format = event.defaultPrevented ? null : pageActionOf(event, MAC);
      const selected = Object.hasOwn(MARK_KEYS, format ?? '') ? previewWords() : null;
      if (selected) {
        event.preventDefault();
        return formatWords.current(selected, format);
      }
      if (event.defaultPrevented || pageActionOf(event, MAC) !== 'shortcuts') return;
      event.preventDefault();
      setShowKeys(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const versionAt = (index) => {
    const version = versions.list?.[index];
    return version ? { version, when: `the version from ${draftAge(version.at, Date.now())}` } : null;
  };
  const compareVersion = (index) => {
    const picked = versionAt(index);
    const made = picked ? versionDoc(picked.version) : { error: 'that version is gone' };
    if (made.error) return setStatus(`Cannot compare: ${made.error}.`);
    compare.current?.({ doc: made.doc, name: picked.when });
    setStatus(`Comparing this doc with ${picked.when}.`);
  };
  // Restore: the version put in through the browser's own edit, so Undo takes it back as one change.
  const restoreVersion = (index) => {
    const picked = versionAt(index);
    const area = editor.current;
    if (!picked || !area) return setStatus(picked ? 'Cannot restore while editing as Markdown: switch to Edit as JSON first.' : 'Cannot restore: that version is gone.');
    const edit = restoreEdit(area.value, picked.version);
    if (edit.error) return setStatus(`Cannot restore: ${edit.error}.`);
    replaceRange(area, edit.start, edit.end, edit.replacement);
    setExampleId('');
    setStatus(`Restored ${picked.when}. Undo takes it back.`);
  };

  // Each pause in typing Markdown reads it back into the doc, so the render, checks and outline follow.
  // `modeText` is the JSON the mode itself last put in the editor; any other change (an example, a
  // file, a link, an Undo) is a new doc, so the mode closes and the editor shows its JSON.
  const modeText = useRef(null);
  const importMarkdown = (markdown) => {
    const back = readBack(markdown);
    if (back.error) setStatus(`${back.error}. The doc stays as it was.`);
    else if (take('typed', back.text)) modeText.current = back.text;
    setMarkdownMode((mode) => (mode && !mode.asking ? { ...mode, notices: back.notices } : mode));
  };
  useEffect(() => {
    if (!markdownMode?.typed) return undefined;
    const timer = setTimeout(() => importMarkdown(markdownMode.markdown), MARKDOWN_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [markdownMode?.markdown, markdownMode?.typed]);
  useEffect(() => {
    if (markdownMode && !markdownMode.asking && text !== modeText.current) setMarkdownMode(null);
  }, [text]);

  useEffect(() => {
    // A link the page itself just set (share's location.hash fallback) keeps its box.
    const onHash = () => {
      const { hash: viewless, view: linkView } = splitView(splitSlide(location.hash).hash, FORMAT_TABS);
      const { hash: rest, flavor: linkedFlavor } = splitFlavor(viewless);
      const { hash: inner, cite: linkedCite } = splitCite(rest);
      const { hash, field } = splitSettings(inner);
      const linked = field === null ? {} : settingsFromLink(field);
      return take('link', hash).then((entered) => {
        if (!entered) return;
        if (linked.text) setSettingsText(linked.text);
        if (linkedFlavor !== null) setFlavor(linkedFlavor);
        if (linkedCite !== null) setCite(linkedCite);
        if (linkView !== null) linkedView.current = linkView;
        setExampleId('');
        setLink((shown) => (shown === location.href ? shown : ''));
      });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const pick = (event) => {
    const example = examples.find((candidate) => candidate.id === event.target.value);
    if (!example || !take('example', example)) return;
    setExampleId(example.id);
    setLink('');
    dropHash();
  };
  const fromMarkdown = (markdown) => {
    if (!take('markdown', markdown)) return;
    setExampleId('');
    setLink('');
    setPasting(false);
    dropHash();
  };
  const fromHtml = (html) => {
    if (!take('html', html)) return;
    setExampleId('');
    setLink('');
    setPasting(false);
    dropHash();
  };
  const openFile = async (file) => {
    if (!file || !(await take('file', file))) return;
    setExampleId('');
    setLink('');
    dropHash();
  };
  const pickFile = (event) => {
    const [file] = event.target.files ?? [];
    event.target.value = ''; // the same file can be picked again
    openFile(file);
  };
  const openFolder = async (list) => {
    setStatus('Reading the folder…');
    const read = await readFolder(list);
    if (!read.docs.length) return setStatus(read.message || 'The folder holds no doc the playground opens.');
    setImportNotes(null);
    setMarkdownMode(null);
    setPickedTag(null);
    setFolder(read);
    take('typed', read.docs[0].text);
    recentAt.current = { id: null, path: read.docs[0].path, quiet: null };
    setExampleId('');
    setLink('');
    dropHash();
    setStatus(`Opened ${read.docs.length} ${read.docs.length === 1 ? 'doc' : 'docs'} from the folder.${read.message ? ` ${read.message}` : ''}`);
  };
  const pickFolder = (event) => {
    const list = [...(event.target.files ?? [])];
    event.target.value = '';
    if (list.length) openFolder(list);
  };
  // A doc of the folder into the editor, its own edits kept; `heading` (an anchor) scrolled to in the preview.
  const openDoc = (index, heading = null) => {
    const next = switchTo(folder, index, text);
    setFolder(next);
    if (index === folder.open) return heading && document.getElementById(`${ID_PREFIX}${heading}`)?.scrollIntoView({ block: 'start' });
    headingTo.current = heading;
    take('typed', next.docs[index].text);
    recentAt.current = { id: null, path: next.docs[index].path, quiet: null };
    setStatus(`Opened ${next.docs[index].path}.`);
  };
  // A Recent doc back in the editor through the browser's own edit, so Undo takes it back; a folder's doc through its open folder.
  const openRecent = (id) => {
    const entry = recent?.find((e) => e.id === id);
    if (!entry) return setStatus('Cannot reopen: that recent doc is gone.');
    if (entry.path) {
      const index = folder ? folder.docs.findIndex((d) => d.path === entry.path) : -1;
      return index === -1 ? setStatus(`Open its folder again to reopen ${entry.path}.`) : openDoc(index);
    }
    const area = editor.current;
    if (folder || !area) return setStatus(folder ? `Close the folder to reopen ${entry.title}.` : 'Cannot reopen while editing as Markdown: switch to Edit as JSON first.');
    recentNew({ id: entry.id, path: null, quiet: entry.text }, area.value);
    replaceRange(area, 0, area.value.length, entry.text);
    setExampleId('');
    setLink('');
    dropHash();
    setStatus(`Reopened ${entry.title}. Undo takes it back.`);
  };
  // A folder search hit: its doc opened, the preview at its heading and the heading selected in the JSON.
  const openHit = (hit) => {
    if (hit.index === folder.open) {
      openDoc(hit.index, hit.anchor);
      if (hit.pointer !== null) jump(hit.pointer);
      return;
    }
    selectTo.current = hit.pointer;
    openDoc(hit.index, hit.anchor);
  };
  // A live link in the Links pane to another doc of the folder: that doc opened at its heading, as a search hit opens.
  const followLink = (to) => openHit({ index: to.index, anchor: to.heading?.id ?? null, pointer: to.heading?.path ?? null });
  const undoInDoc = () => {
    const back = undoIn(folder, text);
    if (!back) return setStatus('Nothing to undo in this doc.');
    setFolder(back.folder);
    take('typed', back.text);
  };
  // Move to…: the open doc's section at `path` into doc `index`, as move-section moves it (folder-move.js); Undo move takes it back in every doc.
  const moveToDoc = (path, index) => {
    const moved = moveAcross(folder, path, index, text);
    if (moved.error) return setStatus(`Cannot move that section: ${moved.error}.`);
    setFolder(moved.folder);
    take('typed', moved.text);
    setStatus(moved.message);
  };
  const undoLastMove = () => {
    const back = undoMove(folder);
    if (!back) return setStatus('No move to undo: a doc it changed was edited since.');
    setFolder(back.folder);
    take('typed', back.text);
    setStatus('Took the move back in every doc it changed.');
  };
  // Rename…: a tag renamed in every doc of the folder, as tags --rename renames it (tags-rename.js); Undo rename takes it back in every doc.
  const renameTagNow = (from, to) => {
    const renamed = renameTag(folder, from, to, text);
    if (renamed.error) return setStatus(`Cannot rename #${from}: ${renamed.error}.`);
    setFolder(renamed.folder);
    take('typed', renamed.text);
    setRenamingTag(null);
    setPickedTag((picked) => (picked === from ? to.trim().replace(/^#/, '') : picked));
    setStatus(renamed.message);
  };
  const undoLastRename = () => {
    const back = undoRename(folder);
    if (!back) return setStatus('No rename to undo: a doc it changed was edited since.');
    setFolder(back.folder);
    take('typed', back.text);
    setStatus('Took the rename back in every doc it changed.');
  };
  // Relink: an address (or prefix) or a domain moved in every doc, as relink and relink --domain move them (folder-relink.js);
  // Preview relink lists each change, Apply relink makes them all as one step, Undo relink takes it back in every doc.
  const askRelink = (change) => {
    setRelinkAsk((ask) => ({ ...ask, ...change }));
    setRelinkRows(null);
  };
  const previewRelink = () => {
    const plan = relinkPlan(folder, relinkAsk, text);
    if (plan.error) return setStatus(`Cannot relink: ${plan.error}.`);
    setRelinkRows(plan.rows);
  };
  const applyRelink = () => {
    const done = relinkAcross(folder, relinkAsk, text);
    if (done.error) return setStatus(`Cannot relink: ${done.error}.`);
    setFolder(done.folder);
    take('typed', done.text);
    setRelinkRows(null);
    setStatus(done.message);
  };
  const undoLastRelink = () => {
    const back = undoRelink(folder);
    if (!back) return setStatus('No relink to undo: a doc it changed was edited since.');
    setFolder(back.folder);
    take('typed', back.text);
    setStatus('Took the relink back in every doc it changed.');
  };
  const isHeadingDrag = (event) => [...(event.dataTransfer?.types ?? [])].includes(DRAG_TYPE);
  const downloadAll = async () => {
    const next = switchTo(folder, folder.open, text);
    setFolder(next);
    save(await folderZip(next));
    setStatus(`Downloaded ${next.docs.length} ${next.docs.length === 1 ? 'doc' : 'docs'} as docs.zip.`);
  };
  const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
  const dragOver = (event) => {
    if (hasFiles(event)) event.preventDefault();
  };
  // An image file dropped or pasted goes in as an image block after the block the caret is in, through
  // the browser's own edit so Undo takes it back; the Fields pane opens on it with its alt box focused.
  const addImage = async (area, file) => {
    const refused = imageRefusal(file);
    if (refused) return setStatus(`Cannot add the image: ${refused}.`);
    let bytes;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      return setStatus(`Cannot add the image: ${file.name || 'the file'} could not be read.`);
    }
    const added = droppedImage(file, bytes, area.value, area.selectionStart);
    if (added.error) return setStatus(`Cannot add the image: ${added.error}.`);
    replaceRange(area, 0, area.value.length, added.text);
    const range = rangeOfPointer(area.value, added.at);
    if (range) area.setSelectionRange(range.start, range.start);
    setExampleId('');
    altFor.current = added.at;
    setFieldsPath(added.at);
    setStatus(added.status);
  };
  const dropFile = (event) => {
    const files = event.dataTransfer?.files;
    const image = imageFileIn(files);
    if (image) {
      event.preventDefault();
      return addImage(event.currentTarget, image);
    }
    const [file] = files ?? [];
    if (!file) return;
    event.preventDefault();
    if (files[1]) return openFolder(files);
    openFile(file);
  };
  const format = () => {
    const parsed = parseJson(text);
    if (!parsed.ok) {
      const where = parsed.error.line ? `line ${parsed.error.line}, column ${parsed.error.column}: ` : '';
      return setStatus(`Cannot format: ${where}${parsed.error.message}.`);
    }
    if (take('typed', pretty(parsed.value))) setStatus('Formatted.');
  };
  // Type and id first: the doc laid out as `portable-doc format --canonical` lays it out, through the typed way.
  const typeFirst = () => {
    const laid = canonicalIn(text);
    if (laid.error) return setStatus(`Cannot reorder: ${laid.error}.`);
    if (!laid.moved && !laid.envelope) return setStatus('Already in order: each block has its type and id first.');
    if (!take('typed', laid.text)) return;
    setStatus(laid.moved ? `Reordered keys in ${laid.moved} block${laid.moved === 1 ? '' : 's'}.` : 'Reordered the title, meta and blocks keys.');
  };
  // What the writer is looking at, for a share link: the open output tab, the selected block and the block at the preview's top.
  const viewNow = () => {
    const panel = renderPanel();
    const at = panel && !panel.hidden ? blockAtTop(topsIn(panel), panel.scrollTop) : null;
    return { ...tabView(outputTab.current?.tab, FORMAT_TABS), block: fieldsPath ?? undefined, top: at ? `/blocks/${at.index}` : undefined };
  };
  const share = async () => {
    const parsed = parseJson(text);
    let hash;
    try {
      hash = withFlavor(withCite(withSettings(await shareHashOf(parsed.ok ? JSON.stringify(parsed.value) : text, examples.find((example) => example.id === exampleId)), settingsText), cite), flavor);
      hash = withView(hash, viewNow(), { formats: FORMAT_TABS, include: shareView, base: `${location.origin}${location.pathname}${location.search}`, limit: LONG_LINK });
    } catch (error) {
      return setStatus(`${error.message}.`);
    }
    try {
      history.replaceState(null, '', hash);
    } catch {
      location.hash = hash;
    }
    const url = location.href;
    setLink(url);
    keep('share');
    const copied = await copyText(url);
    const long = url.length > LONG_LINK ? ' It is long; some apps cut links this long.' : '';
    const where = parsed.ok ? '' : parsed.error.line ? `line ${parsed.error.line}, column ${parsed.error.column}: ` : '';
    const broken = parsed.ok ? '' : ` The JSON does not parse (${where}${parsed.error.message}); the link opens it as typed.`;
    const kind = isExampleHash(hash) ? ' It is an example link: it opens the example as it ships.' : '';
    const carried = splitSettings(splitCite(splitFlavor(hash).hash).hash).field === null ? '' : ' It carries the settings.';
    setStatus(`${copied ? 'Link copied' : 'Link ready below (copy it by hand)'}: ${url.length} characters.${kind}${carried}${long}${broken}`);
  };
  const onKeyDown = (event) => {
    plainPaste.current = plainPasteKey(event);
    const shortcut = shortcutOf(event, MAC);
    if (shortcut) {
      event.preventDefault();
      tabOut.current = false;
      if (shortcut === 'format') format();
      else if (shortcut === 'share') share();
      else download.current?.();
      return;
    }
    const action = actionOf('editor', event, MAC);
    if (action === 'leave') {
      tabOut.current = true;
      return;
    }
    if (comboOf(event, MAC) === 'Shift') return;
    if ((action !== 'indent' && action !== 'outdent') || tabOut.current) {
      tabOut.current = false;
      return;
    }
    event.preventDefault();
    shiftLines(event.currentTarget, action === 'outdent');
  };
  // Puts the editor's selection at start..end and scrolls its line into view; focus false leaves the focus where it is.
  const selectIn = (area, start, end, focus = true) => {
    if (focus) area.focus();
    area.setSelectionRange(start, end);
    const lineHeight = parseFloat(getComputedStyle(area).lineHeight);
    if (lineHeight > 0) area.scrollTop = Math.max(0, (lineColumn(area.value, start).line - 1) * lineHeight - area.clientHeight / 3);
  };
  // HTML on the clipboard (a web page, Google Docs) goes in as blocks after the block the caret is
  // in, or as a new doc in an empty editor, through the browser's own edit so Undo takes it back.
  // Plain text, JSON copied from a code editor, a paste inside a JSON string, and Shift+paste paste as text as before.
  const pasteHtml = (event) => {
    const plain = plainPaste.current;
    plainPaste.current = false;
    const area = event.currentTarget;
    const image = plain ? undefined : imageFileIn(event.clipboardData?.files);
    if (image) {
      event.preventDefault();
      return addImage(area, image);
    }
    const html = plain ? '' : (event.clipboardData?.getData('text/html') ?? '');
    const text = plain ? '' : (event.clipboardData?.getData('text/plain') ?? '');
    // A spreadsheet range goes in as one table block; one cell pastes as text.
    const pasted = pastedTable(html, text, area.value, area.selectionStart) ?? pastedHtml(html, area.value, area.selectionStart, undefined, text);
    if (!pasted || pasted.plain) return;
    event.preventDefault();
    if (pasted.newDoc) return fromHtml(html);
    if (pasted.error) return setStatus(`Cannot paste: ${pasted.error}.`);
    replaceRange(area, 0, area.value.length, pasted.text);
    const range = rangeOfPointer(area.value, pasted.at);
    if (range) selectIn(area, range.start, range.start);
    setExampleId('');
    setStatus(pasted.status);
  };
  // A check's or a heading's path selected in the editor and scrolled to; a path gone since selects its nearest parent.
  const jump = (path) => {
    // The Fields pane follows the block a jump lands in; a jump to the doc itself leaves it be.
    const picked = blockPathOf(view.doc, path);
    if (picked) setFieldsPath(picked);
    const area = editor.current;
    const range = area ? rangeOfPointer(area.value, path) : null;
    if (range) selectIn(area, range.start, range.end);
  };
  // Scroll sync's pieces: the editor's block lines (read again only when its text changes), the
  // preview's marked blocks in its scroll space, and the follower moved to the leader's block.
  const linesNow = (area) => {
    if (linesKept.current.text !== area.value) linesKept.current = { text: area.value, blocks: blockLines(area.value) };
    return linesKept.current.blocks;
  };
  const renderPanel = () => document.getElementById('pg-panel-render');
  const refocus = useRef(null);
  const topsIn = (panel) => {
    const base = panel.getBoundingClientRect().top - panel.scrollTop;
    return [...panel.querySelectorAll(`[${BLOCK_ATTR}]`)].map((el) => {
      const box = el.getBoundingClientRect();
      return { index: Number(el.getAttribute(BLOCK_ATTR)), top: box.top - base, height: box.height };
    });
  };
  const follow = (lead) => {
    const area = editor.current;
    const panel = renderPanel();
    const lineHeight = area ? parseFloat(getComputedStyle(area).lineHeight) : 0;
    if (!panel || panel.hidden || !(lineHeight > 0)) return;
    const blocks = linesNow(area);
    if (lead === 'editor') {
      const at = blockAtLine(blocks, area.scrollTop / lineHeight + 1);
      const top = at ? topOfBlock(topsIn(panel), at.index, at.fraction) : null;
      if (top !== null) panel.scrollTop = top;
    } else {
      const at = blockAtTop(topsIn(panel), panel.scrollTop);
      const line = at ? lineOfBlock(blocks, at.index, at.fraction) : null;
      if (line !== null) area.scrollTop = (line - 1) * lineHeight;
    }
  };
  syncNow.current = { on: syncOn, follow };
  useEffect(() => {
    const area = editor.current;
    const panel = renderPanel();
    if (!syncOn || !area || !panel) return undefined;
    const fromEditor = () => sync.scrolled('editor');
    const fromPreview = () => sync.scrolled('preview');
    area.addEventListener('scroll', fromEditor, { passive: true });
    panel.addEventListener('scroll', fromPreview, { passive: true });
    return () => {
      area.removeEventListener('scroll', fromEditor);
      panel.removeEventListener('scroll', fromPreview);
    };
  }, [syncOn, markdownMode]);
  // The picked block outlined in the preview; a new render draws it again.
  useEffect(() => {
    const panel = renderPanel();
    if (!panel) return;
    for (const el of panel.querySelectorAll('.pg-picked')) el.classList.remove('pg-picked');
    if (syncOn && picked !== -1) panel.querySelector(`[${BLOCK_ATTR}="${picked}"]`)?.classList.add('pg-picked');
  }, [picked, syncOn, view.html]);
  const pickAtCaret = (event) => {
    if (syncOn) setPicked(blockAtOffset(linesNow(event.currentTarget), event.currentTarget.selectionStart));
  };
  // A click on a block in the preview (not on a link) puts the editor's caret on its first line; a nested
  // block picks its top-level block. A click that ends a text selection leaves the focus in the preview.
  const clickRender = (event) => {
    openLinksElsewhere(event);
    if (!syncOn || event.defaultPrevented || event.target.closest?.('a[href]')) return;
    const marked = event.target.closest?.(`[${BLOCK_ATTR}]`);
    const area = editor.current;
    const index = marked && event.currentTarget.contains(marked) ? Number(marked.getAttribute(BLOCK_ATTR)) : -1;
    const block = area && index !== -1 ? linesNow(area)[index] : null;
    if (!block) return;
    sync.hold('preview');
    selectIn(area, block.start, block.start, window.getSelection?.()?.isCollapsed !== false);
    setPicked(index);
  };
  // The link picker's pick: the selected words linked through the browser's own edit, so one Undo takes it back.
  const linkWords = (href) => {
    const area = editor.current;
    const at = linking;
    setLinking(null);
    if (!at || !area || editingMarkdown) return setStatus('Cannot link while editing as Markdown: switch to Edit as JSON first.');
    const made = linkEdit(area.value, { ...at, href });
    if (made.error) return setStatus(`Cannot link: ${made.error}.`);
    replaceRange(area, made.start, made.end, made.text);
    setStatus(`Linked “${at.words}” to ${href}.`);
  };
  // A formatting key's toggle on the selected words, through the browser's own edit, so one Undo takes it back.
  const formatWords = useRef(null);
  formatWords.current = (at, action) => {
    const area = editor.current;
    if (!area || editingMarkdown) return setStatus('Cannot format while editing as Markdown: switch to Edit as JSON first.');
    const made = markEdit(area.value, { ...at, action });
    if (made.error) return setStatus(`Cannot format: ${made.error}.`);
    replaceRange(area, made.start, made.end, made.text);
    const { label } = MARK_KEYS[action];
    setStatus(made.on ? `Marked “${at.words}” ${label}.` : `Took ${label} off “${at.words}”.`);
  };
  const linkTo = useMemo(() => (linking ? linkTargets({ outline: view.outline ?? [], index: searchIndex, open: folder ? folder.docs[folder.open].path : null }) : []), [linking, view.outline, searchIndex, folder]);
  const toggleSync = () => {
    saveSync(pageStorage(), !syncOn);
    setSyncOn(!syncOn);
  };
  // Move a heading's section in the Outline: one edit through the browser's own, so Undo takes it back
  // and the Changes tab shows moved blocks; the editor's selection follows the heading. The heading's new path, or null.
  const moveHeading = (path, where) => {
    const area = editor.current;
    if (!area) return null;
    const moved = moveSection(area.value, path, where);
    if (moved.error) {
      setStatus(`Cannot move that section: ${moved.error}.`);
      return null;
    }
    replaceRange(area, moved.start, moved.end, moved.replacement);
    const range = rangeOfPointer(area.value, moved.path);
    if (range) selectIn(area, range.start, range.end, false);
    setFieldsPath(moved.path);
    setStatus(`Moved the heading and ${moved.count - 1} block${moved.count === 2 ? '' : 's'} under it.`);
    return moved.path;
  };
  // Promote (-1) or demote (1) a heading's section in the Outline: one edit through the browser's own, so
  // Undo takes it back; the editor's selection follows the heading. Whether it changed.
  const regradeOutline = (path, step) => {
    const area = editor.current;
    if (!area) return false;
    const done = regradeHeading(area.value, path, step);
    const verb = step < 0 ? 'promote' : 'demote';
    if (done.error) {
      setStatus(`Cannot ${verb} that section: ${done.error}.`);
      return false;
    }
    replaceRange(area, done.start, done.end, done.replacement);
    const range = rangeOfPointer(area.value, path);
    if (range) selectIn(area, range.start, range.end, false);
    setFieldsPath(path);
    const under = done.count - 1;
    setStatus(`${step < 0 ? 'Promoted' : 'Demoted'} the heading${under ? ` and ${under} heading${under === 1 ? '' : 's'} under it` : ''} one level.`);
    return true;
  };
  // Export section: the heading at `path` and its blocks saved as their own doc in `format`, links
  // out of it pointing at the doc's own download name; the editor's doc stays as it is.
  const exportSection = (path, format) => {
    if (!format || view.doc === undefined) return;
    const cut = sectionDoc(view.doc, path, `${nameOf(view.doc).slug}.json`);
    if (!cut) return setStatus('Nothing to export: that heading starts no section.');
    let html = '';
    try {
      if (format === 'html') html = renderPortableDocument(blocksOf(cut.doc), renderOptions);
    } catch (error) {
      return setStatus(`Could not export the section: ${plainWords(error)}.`);
    }
    const file = exportFileOf(format, cut.doc, html, new URL('playground/paper-surface.css', document.baseURI).href);
    if (!file) return setStatus('Nothing to export: the section is empty in that format.');
    save(file);
    const moved = cut.links.length ? ` ${cut.links.length} ${cut.links.length === 1 ? 'link' : 'links'} now point back at the doc.` : '';
    setStatus([`Saved ${file.name}${view.stale ? ' from the last good render' : ''}.${moved}`, ...cut.notes].join(' '));
  };
  // Copy as rich text, the whole doc or (from the Outline) one section: email-style HTML and plain
  // text on the clipboard at once, or the text alone when the browser blocks rich copying.
  const copyAsRich = async (path) => {
    if (view.doc === undefined) return setStatus('Nothing to copy: the JSON does not parse yet.');
    const payload = path === undefined ? richCopyOf(view.doc) : sectionCopyOf(view.doc, path);
    if (!payload) return setStatus(path === undefined ? 'Nothing to copy: the doc is over the size limit.' : 'Nothing to copy: that heading starts no section.');
    const what = path === undefined ? 'the doc' : 'the section';
    const copied = await copyRich(payload);
    if (copied.result === 'rich') setStatus(`Copied ${what} as rich text${view.stale ? ' from the last good render' : ''}: it pastes formatted into a doc or an email.`);
    else if (copied.result === 'plain') setStatus(copied.note.replace('the doc', what));
    else setStatus('The browser refused to copy.');
  };
  // Read aloud's block, selected in the editor as it is spoken; the focus stays on the pane's buttons.
  const markBlock = (path) => {
    const area = editor.current;
    const range = area ? rangeOfPointer(area.value, path) : null;
    if (range) selectIn(area, range.start, range.end, false);
  };
  // The parse error's line and column, counted as parseJson does: after a leading byte order mark.
  const jumpTo = (line, column) => {
    const area = editor.current;
    if (!area) return;
    const bom = area.value.startsWith('\uFEFF') ? 1 : 0;
    const at = bom + offsetOf(area.value.slice(bom), line, column);
    selectIn(area, at, at);
  };
  // Links in the render open in a new tab, a `#doc=` link too, so a doc cannot swap
  // out the editor. A plain `#name` scrolls the render to its heading; the URL stays put.
  const openLinksElsewhere = (event) => {
    const anchor = event.target.closest?.('a[href]');
    const href = anchor?.getAttribute('href');
    const hit = folder && anchor && !editingMarkdown ? linkIn(folder, href) : null;
    if (hit) return event.preventDefault(), openDoc(hit.index, hit.heading?.id ?? null);
    const id = anchor ? targetIdOf(href) : null;
    const heading = id ? document.getElementById(id) : null;
    if (id) event.preventDefault();
    if (heading && event.currentTarget.contains(heading)) heading.scrollIntoView({ block: 'start' });
    if (id || !anchor || (href.startsWith('#') && !href.startsWith('#doc='))) return;
    event.preventDefault();
    window.open(anchor.href, '_blank', 'noopener');
  };
  // Puts back the doc an example, file, Markdown or link replaced; typing it in clears the offer.
  const undoReplace = () => {
    if (!take('typed', undo)) return;
    setExampleId('');
    setLink('');
    dropHash();
    setStatus('Brought back your doc.');
  };
  // The Fields pane's change: the block rewritten in the editor through the browser's own edit, so Undo takes it back.
  const setBlockField = (path, key, value) => {
    const area = editor.current;
    if (!area) return { error: 'the editor is not ready' };
    const next = setField(area.value, path, key, value, checkOf);
    if (next.error) return next;
    replaceRange(area, next.start, next.end, next.replacement);
    return {};
  };
  // The Images pane's pick: the image selected in the JSON and, with scroll sync on, its block outlined in the preview.
  const pickImage = (path) => {
    jump(path);
    const area = editor.current;
    if (syncOn && area) setPicked(blockAtOffset(linesNow(area), area.selectionStart));
  };
  // The table grid's change: the whole block from `change(block)`, written back the same way.
  const changeBlock = (path, change, what) => {
    const area = editor.current;
    if (!area) return { error: 'the editor is not ready' };
    const next = setBlock(area.value, path, change, checkOf, what);
    if (next.error) return next;
    replaceRange(area, next.start, next.end, next.replacement);
    return {};
  };
  // The Lint tab's Fix: lint --fix's repairs on the editor's doc, put in through the browser's own
  // edit so Undo takes them back as one change; `footnotes` as --fix-footnotes. { text, fixes } with the text it left, or { text, error }.
  const fixLint = ({ footnotes = false } = {}) => {
    const area = editor.current;
    if (!area) return null;
    const parsed = parseJson(area.value);
    if (!parsed.ok) return { text: area.value, error: 'the JSON in the editor does not parse' };
    const fixed = lintFixOf(parsed.value, { ...lintHere, footnotes });
    if (fixed.error || !fixed.fixes.length) return { text: area.value, error: fixed.error ?? 'lint --fix finds nothing to repair in it' };
    const next = pretty(fixed.doc);
    replaceRange(area, 0, area.value.length, next);
    setStatus(`Fixed ${fixed.fixes.length} lint ${fixed.fixes.length === 1 ? 'problem' : 'problems'}.`);
    return { text: next, fixes: fixed.fixes };
  };
  // The Find pane's Replace: portable-doc replace's rewrite on the editor's doc, put in through the
  // browser's own edit so Undo takes back a whole Replace all as one change.
  const replaceWords = (from, to, opts) => {
    const area = editor.current;
    if (!area) return { error: 'The editor is not ready.' };
    const parsed = parseJson(area.value);
    if (!parsed.ok) return { error: 'The JSON in the editor does not parse.' };
    const done = replaceIn(parsed.value, from, to, opts);
    if (!done.error && done.replaced) replaceRange(area, 0, area.value.length, pretty(done.doc));
    return done;
  };
  // Edit as Markdown: the doc as round-trip Markdown; a doc with blocks Markdown cannot keep asks first.
  const openMarkdown = (sure) => {
    const parsed = parseJson(text);
    if (!parsed.ok) return setStatus('Cannot edit as Markdown: the JSON does not parse.');
    const opened = markdownModeOf(parsed.value);
    if (opened.error) return setStatus(`Cannot edit as Markdown: ${opened.error}.`);
    if (opened.lost.length && !sure) return setMarkdownMode({ asking: true, lost: opened.lost });
    modeText.current = text;
    setMarkdownMode({ markdown: opened.markdown, typed: false, notices: [] });
    setStatus('Editing as Markdown. Each pause in typing updates the doc.');
  };
  // Back to the JSON, with any Markdown typed since the last pause read in first.
  const closeMarkdown = () => {
    if (markdownMode?.typed) importMarkdown(markdownMode.markdown);
    setMarkdownMode(null);
  };
  const editingMarkdown = markdownMode !== null && !markdownMode.asking;
  // Move handles on the Render preview's list items and table rows (reorder.js): each move one edit
  // through the browser's own, as the Outline's section moves, so Undo takes it back. An error, or null.
  const moveEntry = (list, from, to) => {
    const area = editor.current;
    const moved = area ? moveInList(area.value, list, from, to) : { error: 'the editor is not ready' };
    if (moved.error) return `Cannot move that: ${moved.error}.`;
    replaceRange(area, moved.start, moved.end, moved.replacement);
    refocus.current = moved.path;
    return null;
  };
  useEffect(() => {
    const panel = renderPanel();
    if (!panel || editingMarkdown || view.stale || view.doc === undefined) return undefined;
    const focus = refocus.current;
    refocus.current = null;
    return wireReorder(panel, view.doc, { onMove: moveEntry, say: setStatus, focus, mac: MAC });
  }, [view.html, view.doc, editingMarkdown]);
  const groups = [...new Set(examples.map((example) => example.group))];
  // The Add block menu: each golden block type, appended to the doc through the typed way, so the cap holds.
  const blockTypes = examples.filter((example) => example.group === 'Block types');
  const addBlock = (event) => {
    const example = blockTypes.find((candidate) => candidate.id === event.target.value);
    if (!example) return;
    const added = appendBlock(text, example.doc.blocks[0]);
    if (added.error) return setStatus(`Cannot add a block: ${added.error}.`);
    if (!take('typed', added.text)) return;
    setExampleId('');
    setStatus(`Added a ${example.label} block.`);
  };
  // The Contents button: a toc block added at the caret, or a stale one refreshed, as toc --write builds it,
  // put in through the browser's own edit so Undo takes it back in one step.
  const contents = useMemo(() => contentsState(settled), [settled]);
  const contentsNow = contentsButton(contents);
  const doContents = () => {
    const area = editor.current;
    if (!area || editingMarkdown) return;
    const done = contents === 'stale' ? refreshContents(area.value) : insertContents(area.value, area.selectionStart, tocDepth);
    if (done.error) return setStatus(`Cannot change the contents: ${done.error}.`);
    replaceRange(area, done.start, done.end, done.replacement);
    setStatus(done.status);
  };
  // What each row of the actions table (actions.js) does: the toolbar's buttons and the command palette run these.
  const run = {
    format,
    'type-first': typeFirst,
    share,
    'copy-rich': () => copyAsRich(),
    'paste-markdown': () => setPasting(!pasting),
    'open-file': () => fileInput.current?.click(),
    'open-folder': () => folderInput.current?.click(),
    'scroll-sync': toggleSync,
    shortcuts: () => setShowKeys(true),
    contents: doContents,
    goto: () => setShowGoto(true),
    link: () => linkPicker(setLinking, setStatus),
    'fix-all': () => {
      const fixed = editingMarkdown ? { error: 'the doc is open as Markdown' } : fixLint();
      if (fixed?.error) setStatus(`Nothing fixed: ${fixed.error}.`);
    },
    download: (tab) => download.current?.(tab),
    theme: setTheme,
  };
  // A toolbar button drawn from its row: its name and title, unless `attrs` give a label or title of the moment.
  const bar = (id, { label, ...attrs } = {}) => {
    const row = actionById(id);
    return <button type="button" title={row.title} onClick={() => runAction(id, run)} {...attrs}>{label ?? row.name}</button>;
  };
  const runCommand = (id) => {
    setRanLast(rememberAction(pageStorage(), id));
    runAction(id, run);
  };
  // Use current names: each field stored under an old name moved to its current one, through the typed way.
  const useCurrentNames = () => {
    const named = currentNamesIn(text);
    if (named.error) return setStatus(`Cannot rename: ${named.error}.`);
    if (!named.moved && !named.dropped) return setStatus('No old field names: the doc already uses the current ones.');
    if (!take('typed', named.text)) return;
    const fields = (n) => `${n} field${n === 1 ? '' : 's'}`;
    const lost = named.dropped ? ` Dropped ${fields(named.dropped)} whose current name already held a value.` : '';
    setStatus(`Moved ${fields(named.moved)} to ${named.moved === 1 ? 'its' : 'their'} current name.${lost}`);
  };

  return (
    <>
      <div className="pg-bar" role="toolbar" aria-label="Playground">
        <label className="pg-pick">
          <span>Example</span>
          <select value={exampleId} onChange={pick}>
            {exampleId === '' ? <option value="">Your doc</option> : null}
            {groups.map((group) => (
              <optgroup key={group} label={group}>
                {examples.filter((example) => example.group === group).map((example) => <option key={example.id} value={example.id}>{example.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        {bar('format')}
        {bar('type-first')}
        {bar('share')}
        <label className="pg-pick" title="Put the open tab, the selected block and where the preview is scrolled in the share link">
          <input type="checkbox" checked={shareView} onChange={(event) => setShareView(event.target.checked)} /> Include my view
        </label>
        {bar('copy-rich')}
        {bar('paste-markdown', { 'aria-expanded': pasting })}
        <span className="pg-open">
          {bar('open-file', { 'aria-describedby': 'pg-open-note' })}
          <input ref={fileInput} type="file" hidden accept={ACCEPT} aria-label={OPEN_LABEL} aria-describedby="pg-open-note" onChange={pickFile} />
          <span id="pg-open-note" className="pg-open-note">Check the document for passwords and keys before you share it.</span>
        </span>
        {bar('open-folder')}
        <input ref={folderInput} type="file" hidden multiple webkitdirectory="" aria-label="Open a folder of docs" onChange={pickFolder} />
        {bar('scroll-sync', { 'aria-pressed': syncOn })}
        {bar('shortcuts', { 'aria-haspopup': 'dialog' })}
        <label className="pg-pick">
          <span>Theme</span>
          <select value={theme} title="Follow the system's light or dark setting, or pick one; kept in this browser" onChange={(event) => setTheme(event.target.value)}>
            {THEME_ROWS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <span className="pg-pick">
          {bar('contents', { 'data-state': 'contents', title: contentsNow.title, disabled: contentsNow.disabled || editingMarkdown, label: contentsNow.label })}
          {contents === 'none' ? (
            <select value={tocDepth} title="How many heading levels a new contents block lists" aria-label="Contents depth" onChange={(event) => setTocDepth(Number(event.target.value))}>
              {CONTENTS_DEPTHS.map((depth) => <option key={depth} value={depth}>{depth === 1 ? '1 level' : `${depth} levels`}</option>)}
            </select>
          ) : null}
        </span>
        <span className="pg-status" role="status">{status}</span>
        {contentsNow.note ? <span className="pg-hint" data-state="contents-stale">{contentsNow.note}</span> : null}
        {undo !== null ? (
          <span className="pg-undo" aria-live="polite">
            Replaced your doc. <button type="button" className="pg-show" title="Put back the doc this one replaced" onClick={undoReplace}>Undo</button>
          </span>
        ) : null}
      </div>
      {link ? <input className="pg-link" readOnly value={link} aria-label="Share link" onFocus={(event) => event.target.select()} /> : null}
      <RecentPane recent={recent} note={recentNote} onOpen={openRecent} onRemove={(id) => setRecent(removeRecent(pageStorage(), id))} onClear={() => { setRecent(clearRecent(pageStorage())); setRecentNote(''); }} />
      {showKeys ? <ShortcutsPanel onClose={() => setShowKeys(false)} /> : null}
      {linking ? <LinkPicker targets={linkTo} words={linking.words} onPick={linkWords} onClose={() => setLinking(null)} /> : null}
      {showGoto ? <GotoPalette view={view} lintOptions={lintHere} onJump={jump} onClose={() => setShowGoto(false)} /> : null}
      {showCommands ? <CommandPalette recent={ranLast} onRun={runCommand} onClose={() => setShowCommands(false)} /> : null}
      {pasting ? <MarkdownBox onDoc={fromMarkdown} onHtml={fromHtml} onClose={() => setPasting(false)} /> : null}
      <div className="pg-grid">
        <div className="pg-column">
          {folder ? (
            <section className="pg-pane pg-folder-pane" aria-labelledby="pg-folder">
              <h2>
                <span id="pg-folder">Folder</span>
                <button type="button" title="Every doc as JSON in one zip" onClick={downloadAll}>Download all</button>
                <button type="button" title="Step back one edit in this doc" onClick={undoInDoc}>Undo in this doc</button>
                {folder.lastMove ? <button type="button" data-state="undo-move" title="Take the last section move back in every doc it changed" onClick={undoLastMove}>Undo move</button> : null}
                {folder.lastRename ? <button type="button" data-state="undo-rename" title="Take the last tag rename back in every doc it changed" onClick={undoLastRename}>Undo rename</button> : null}
                {folder.lastRelink ? <button type="button" data-state="undo-relink" title="Take the last relink back in every doc it changed" onClick={undoLastRelink}>Undo relink</button> : null}
                <button type="button" title="Later edits of the doc left in the editor are a Recent doc of their own" onClick={() => { setFolder(null); recentAt.current = { id: null, path: null, quiet: text }; }}>Close folder</button>
              </h2>
              {folder.message ? <p className="pg-hint" data-state="folder-left-out">{folder.message}</p> : null}
              <input type="search" className="pg-find" data-state="folder-search-box" value={folderQuery} onChange={(event) => setFolderQuery(event.target.value)} placeholder="Search every doc in the folder" aria-label="Search every doc in the folder" disabled={editingMarkdown || !searchIndex?.index} title={searchIndex?.index ? 'Ranks each heading section as portable-doc search does' : 'The folder is past the folder limits, so it is not indexed'} />
              {folderQuery.trim() && searchIndex?.index ? (
                <ul className="pg-errors" aria-label="Folder search results" data-state="folder-search">
                  {folderHits.length ? folderHits.map((hit) => (
                    <li key={`${hit.file}#${hit.path ?? ''}`}>
                      <button type="button" className="pg-show" disabled={editingMarkdown} title="Open the doc at this heading" onClick={() => openHit(hit)}>{hit.anchor === null ? hit.file : `${hit.file}#${hit.anchor}`}</button>{' '}
                      <span className="pg-hint">{hit.heading ?? '(before the first heading)'}{hit.snippet ? ` · ${hit.snippet}` : ''}</span>
                    </li>
                  )) : <li className="pg-hint">No section holds those words.</li>}
                </ul>
              ) : null}
              {tagsView?.rows[0] ? (
                <details className="pg-tags" open data-state="folder-tags">
                  <summary>Tags</summary>
                  <ul className="pg-errors" aria-label="Tags in the folder">
                    {tagsView.rows.map((row) => (
                      <li key={row.tag} data-depth={row.depth} style={{ paddingInlineStart: `${row.depth * 1.25}em` }}>
                        <button type="button" className="pg-show" aria-pressed={pickedTag === row.tag} title={pickedTag === row.tag ? 'Show every doc again' : `Show only the docs tagged ${row.tag}`} onClick={() => setPickedTag((picked) => pickTag(picked, row.tag))}>{pickedTag === row.tag ? <strong>#{row.name}</strong> : `#${row.name}`}</button>{' '}
                        <span className="pg-hint">{row.count}</span>
                        {row.similar[0] ? <span className="pg-hint" data-state="tag-similar" title="portable-doc tags --similar groups these: they differ only by case, a plural s or a hyphen"> · similar: {row.similar.map((t) => `#${t}`).join(', ')}</span> : null}{' '}
                        {renamingTag === row.tag ? (
                          <form style={{ display: 'inline' }} data-state="tag-rename" onSubmit={(e) => { e.preventDefault(); renameTagNow(row.tag, e.currentTarget.elements.to.value); }}>
                            <input name="to" defaultValue={row.tag} aria-label={`New name for #${row.tag}`} autoFocus />{' '}
                            <button type="submit">Rename</button>{' '}
                            <button type="button" onClick={() => setRenamingTag(null)}>Cancel</button>
                          </form>
                        ) : (
                          <button type="button" className="pg-show" disabled={editingMarkdown} title={`Rename #${row.tag} in every doc of the folder, nested tags too, as portable-doc tags --rename does`} onClick={() => setRenamingTag(row.tag)}>Rename…</button>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <details className="pg-relink" data-state="folder-relink">
                <summary>Relink</summary>
                <form onSubmit={(e) => { e.preventDefault(); previewRelink(); }}>
                  <select value={relinkAsk.domain ? 'domain' : 'address'} onChange={(e) => askRelink({ domain: e.target.value === 'domain' })} aria-label="Relink an address or a domain">
                    <option value="address">Address</option>
                    <option value="domain">Domain</option>
                  </select>{' '}
                  <input value={relinkAsk.from} onChange={(e) => askRelink({ from: e.target.value })} placeholder={relinkAsk.domain ? 'old.example.com' : './old.json'} aria-label={relinkAsk.domain ? 'Old host' : 'Old address'} />{' '}
                  <input value={relinkAsk.to} onChange={(e) => askRelink({ to: e.target.value })} placeholder={relinkAsk.domain ? 'new.example.com' : './new.json'} aria-label={relinkAsk.domain ? 'New host' : 'New address'} />{' '}
                  {relinkAsk.domain ? null : (
                    <label title="Move every address under the old one, keeping the rest, as relink --prefix does">
                      <input type="checkbox" checked={relinkAsk.prefix} onChange={(e) => askRelink({ prefix: e.target.checked })} /> prefix
                    </label>
                  )}{' '}
                  <button type="submit" disabled={editingMarkdown} title="List each link this would change in every doc; nothing is fetched">Preview relink</button>
                </form>
                {relinkRows ? (
                  <>
                    <ul className="pg-errors" aria-label="Links the relink would change" data-state="relink-preview">
                      {relinkRows[0] ? relinkRows.map((row, i) => (
                        <li key={`${row.file}${row.path}${i}`}>
                          <button type="button" className="pg-show" disabled={editingMarkdown} title="Open this doc" onClick={() => openDoc(row.index)}>{row.file}</button>{' '}
                          <span className="pg-hint">{row.path}: {row.from} → {row.to}</span>
                        </li>
                      )) : <li className="pg-hint">No link in the folder would change.</li>}
                    </ul>
                    {relinkRows[0] ? <button type="button" disabled={editingMarkdown} title="Make every change listed, as one step Undo relink takes back" onClick={applyRelink}>Apply relink</button> : null}
                  </>
                ) : null}
              </details>
              <ul className="pg-errors" aria-label="Docs in the folder">
                {folder.docs.map((doc, index) => [doc, index]).filter(([, index]) => listedDocs?.has(index) ?? true).map(([doc, index]) => (
                  <li
                    key={doc.path}
                    onDragOver={(e) => index !== folder.open && !editingMarkdown && isHeadingDrag(e) && e.preventDefault()}
                    onDrop={(e) => {
                      if (index === folder.open || editingMarkdown || !isHeadingDrag(e)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      moveToDoc(e.dataTransfer.getData(DRAG_TYPE), index);
                    }}
                  >
                    <button type="button" className="pg-show" aria-current={index === folder.open ? 'true' : undefined} disabled={editingMarkdown} onClick={() => openDoc(index)}>{index === folder.open ? <strong>{doc.path}</strong> : doc.path}</button>{' '}
                    <span className="pg-hint">{doc.problems === 0 ? 'no problems' : `${doc.problems} ${doc.problems === 1 ? 'problem' : 'problems'}`}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <section className="pg-pane" aria-labelledby="pg-json">
            <h2>
              <span id="pg-json">JSON</span>
              <select className="pg-add" value="" onChange={addBlock} aria-label="Add block">
                <option value="">Add block…</option>
                {blockTypes.map((example) => <option key={example.id} value={example.id}>{example.label}</option>)}
              </select>
              <button type="button" onClick={useCurrentNames} disabled={editingMarkdown}>Use current names</button>
              <button type="button" aria-pressed={editingMarkdown} title="Edit the doc as round-trip Markdown; each pause in typing updates the doc" onClick={() => (editingMarkdown ? closeMarkdown() : openMarkdown(false))}>
                {editingMarkdown ? 'Edit as JSON' : 'Edit as Markdown'}
              </button>
            </h2>
            {markdownMode?.asking ? (
              <div className="pg-banner pg-bad" data-state="markdown-lost">
                <strong>{lostWarning(markdownMode.lost)}</strong>
                <ul className="pg-round-trip pg-lost" aria-label="Blocks Markdown cannot keep">
                  {markdownMode.lost.map((block) => <li key={block.path}><code>{lostLine(block)}</code></li>)}
                </ul>
                <button type="button" onClick={() => openMarkdown(true)}>Edit as Markdown anyway</button>{' '}
                <button type="button" onClick={() => setMarkdownMode(null)}>Cancel</button>
              </div>
            ) : null}
            {editingMarkdown ? (
              <>
                <textarea
                  className="pg-editor pg-markdown"
                  value={markdownMode.markdown}
                  spellCheck={false}
                  autoFocus
                  aria-label="The doc as Markdown"
                  onChange={(event) => {
                    const markdown = event.target.value;
                    setMarkdownMode((mode) => ({ ...mode, markdown, typed: true }));
                    setExampleId('');
                  }}
                />
                {markdownMode.notices.length ? (
                  <ul className="pg-round-trip pg-lost" aria-label="Import notices" data-state="markdown-notices">
                    {markdownMode.notices.map((line, index) => <li key={index}>{line}</li>)}
                  </ul>
                ) : (
                  <p className="pg-hint">Each pause in typing reads the Markdown back into the doc. Edit as JSON shows the JSON again.</p>
                )}
              </>
            ) : (
              <textarea
                ref={editor}
                className="pg-editor"
                value={text}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                aria-label="PortableDoc JSON"
                aria-describedby="pg-keys"
                onChange={(event) => {
                  if (take('typed', event.target.value, false)) setExampleId('');
                }}
                onKeyDown={onKeyDown}
                onSelect={pickAtCaret}
                onPaste={pasteHtml}
                onDragOver={dragOver}
                onDrop={dropFile}
              />
            )}
            <p id="pg-keys" hidden={editingMarkdown} className="pg-hint">Tab indents, Shift+Tab outdents. Press Escape, then Tab, to leave the editor. Drop a .json or .md file here to open it, several to open them as a folder, or drop or paste a png, jpeg, gif or webp image to add it after the block the caret is in. Paste from a web page or Google Docs adds its blocks after the one the caret is in, and a range from a spreadsheet adds a table; Shift+paste pastes plain text. {MOD}+Shift+F formats, {MOD}+S downloads the open tab, {MOD}+Shift+L makes a share link. Shortcuts lists every key.</p>
          </section>
          <ImportNotices notes={importNotes} onJump={jump} />
          <section className="pg-pane pg-checks" aria-labelledby="pg-check" aria-live="polite">
            <h2 id="pg-check">Check</h2>
            <Checks view={view} onJump={jump} onJumpTo={jumpTo} />
            <Budget problems={view.doc && !view.parseError && view.checks.length === 0 ? budgetOf(view.doc, settings.config) : []} onJump={jump} />
            <Size view={view} />
          </section>
          <section className="pg-pane pg-settings-pane" aria-labelledby="pg-settings">
            <h2 id="pg-settings">Settings</h2>
            <SettingsPane text={settingsText} settings={settings} onText={setSettingsText} say={setStatus} />
            <CitePane style={cite} onStyle={setCite} pasted={pastedReferences} onPasted={setPastedReferences} references={references} />
          </section>
          <section className="pg-pane pg-outline-pane" aria-labelledby="pg-outline">
            <h2 id="pg-outline">Outline</h2>
            <Outline headings={view.outline ?? []} doc={view.doc} sizes={sizes} onJump={jump} onExport={exportSection} onMove={moveHeading} onRegrade={regradeOutline} onCopySection={copyAsRich} moveTargets={folder && !editingMarkdown ? folder.docs.flatMap((d, index) => (index === folder.open ? [] : [{ index, path: d.path }])) : null} onMoveTo={moveToDoc} />
          </section>
          <section className="pg-pane pg-read-pane" aria-labelledby="pg-read">
            <h2 id="pg-read">Read aloud</h2>
            <ReadAloud doc={view.doc} headings={view.outline ?? []} onBlock={markBlock} />
          </section>
          <section className="pg-pane pg-present-pane" aria-labelledby="pg-present">
            <h2 id="pg-present">Present</h2>
            <Present doc={view.out ?? view.doc} render={renderSlide} startSlide={startSlide} onSlide={showSlide} />
          </section>
          <section className="pg-pane pg-links-pane" aria-labelledby="pg-links">
            <h2 id="pg-links">Links</h2>
            <Links links={(folderLinkView && folderLinkView.docs[folder.open]) ?? view.links ?? { list: [], more: 0 }} onJump={jump} folderDead={folderLinkView ? folderLinkView.dead : null} open={folder ? folder.open : null} onFollow={editingMarkdown ? undefined : followLink} />
          </section>
          <section className="pg-pane pg-images-pane" aria-labelledby="pg-images">
            <h2 id="pg-images">Images</h2>
            <ImagesPane doc={view.doc} options={lintHere} onSetAlt={editingMarkdown ? undefined : (path, alt) => setBlockField(path, 'alt', alt)} onPick={pickImage} />
          </section>
          <section className="pg-pane pg-find-pane" aria-labelledby="pg-find">
            <h2 id="pg-find">Find</h2>
            <FindPane doc={view.doc} onJump={jump} onReplace={editingMarkdown ? undefined : replaceWords} />
          </section>
          <section className="pg-pane pg-fields-pane" aria-labelledby="pg-fields">
            <h2 id="pg-fields">Fields</h2>
            <BlockForm doc={view.doc} path={fieldsPath} onSet={setBlockField} onChange={changeBlock} onJump={jump} />
          </section>
          <section className="pg-pane pg-versions-pane" aria-labelledby="pg-versions">
            <h2 id="pg-versions">Versions</h2>
            <VersionsPane versions={versions} title={typeof view.doc?.title === 'string' ? view.doc.title : ''} onCompare={compareVersion} onRestore={restoreVersion} />
          </section>
        </div>
        <Outputs view={view} json={text} base={folder ? folder.docs[folder.open].base : base} say={setStatus} onRenderClick={clickRender} onJump={jump} onFix={editingMarkdown ? undefined : fixLint} downloadRef={download} onDownload={() => keep('download')} compareRef={compare} tabRef={outputTab} headingPrefix={ID_PREFIX} lintOptions={lintHere} flavor={flavor} onFlavor={setFlavor} citeRowsOf={citeRowsOf} />
      </div>
      <section className="pg-pane pg-compare-pane" aria-labelledby="pg-compare">
        <h2 id="pg-compare">Compare outputs</h2>
        <CompareOutputs view={view} flavor={flavor} />
      </section>
    </>
  );
}

async function start() {
  applyTheme(document.documentElement, storedTheme(pageStorage()), matchMedia('(prefers-color-scheme: dark)').matches);
  const examples = JSON.parse(document.getElementById('pd-examples').textContent);
  const { hash: linkHash, slide } = splitSlide(location.hash);
  const { hash: viewless, view } = splitView(linkHash, FORMAT_TABS);
  const { hash: rest, flavor } = splitFlavor(viewless);
  const { hash: inner, cite } = splitCite(rest);
  const { hash, field } = splitSettings(inner);
  const initial = await opening(examples, hash);
  if (initial.broken) dropHash(); // a reload then opens the page, not the same broken link
  const linked = field === null ? {} : settingsFromLink(field);
  const startSettings = linked.text ? { text: linked.text } : { text: storedSettings(pageStorage()), error: linked.error };
  createRoot(document.getElementById('playground')).render(<App examples={examples} initial={initial} startSettings={startSettings} startFlavor={flavor ?? storedFlavor(pageStorage())} startCite={cite ?? storedCite(pageStorage())} startSlide={slide} startView={initial.broken ? null : view} />);
}

start();
