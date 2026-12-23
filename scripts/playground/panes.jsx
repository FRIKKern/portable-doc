// The playground's output tabs (the live render, then its HTML, email HTML, Markdown, text and
// every other text format of the formats table: LaTeX, Confluence, man page and more; what changed
// since the doc was opened, every block with its path, lint's problems, check's problems and each section's readability) and the box that
// turns pasted Markdown into a doc, and the Find pane.
import { useEffect, useMemo, useRef, useState } from 'react';
import { changesOf } from './changes.js';
import { compareWith, secondDoc } from './compare.js';
import { ACCEPT } from './file-types.js';
import { MAX_REPLACEMENTS, findIn } from './find.js';
import { MAX_DOC_BYTES, overCap } from './share.js';
import { Lint } from './lint-pane.jsx';
import { Check } from './check-pane.jsx';
import { checkTabOf, checkTitleOf, newRowsOf, openedOf } from './check.js';
import { Readability } from './readability-pane.jsx';
import { copyText } from './editing.js';
import { epubOf } from './epub.js';
import { pastedHtml, plainPasteKey } from './paste-html.js';
import { copyOf, downloadOf, emailHtmlOf, flavorChoicesOf, flavoredMarkdownOf, knownFlavor, markdownWithAnchors, writerRowsOf } from './outputs.js';
import { DOWNLOAD_TABS } from './actions.js';
import { treeOf } from './tree.js';
import { withoutMarks } from './scroll-sync.js';
import { emailTextOf } from './wrap.js';
import { actionOf, MAC, shortcutGroups } from './shortcuts.js';

// The text tabs come from the formats table (packages/cli/text-formats.js), so a writer added there is a tab here.
const WRITERS = writerRowsOf();
const TABS = [
  ...DOWNLOAD_TABS,
  ['changes', 'Changes'],
  ['blocks', 'Blocks'],
  ['lint', 'Lint'],
  ['check', 'Check'],
  ['readability', 'Readability'],
];

const LABELS = Object.fromEntries(TABS);
// The tabs that list rather than write the doc: nothing to copy or download from them.
const LISTS = ['changes', 'blocks', 'lint', 'check', 'readability'];
/** The output tabs that write the doc in a format (HTML, Markdown, Text and the rest), as a share link's view names them. */
export const FORMAT_TABS = TABS.map(([id]) => id).filter((id) => id !== 'render' && !LISTS.includes(id));
// The tabs Copy takes from, as "Render, HTML, ... or AsciiDoc".
const copyable = TABS.filter(([id]) => !LISTS.includes(id)).map(([, label]) => label);
const COPYABLE = `${copyable.slice(0, -1).join(', ')} or ${copyable.at(-1)}`;

/** Saves `file` ({ name, type, text }, `text` a string or bytes) through a Blob and a throwaway link. */
export function save(file) {
  const url = URL.createObjectURL(new Blob([file.text], { type: file.type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// One changed field: its path, then a word diff or "old → new".
function Field({ field }) {
  const words = field.words?.map((word, k) => (word.op === '-' ? <del key={k}>{word.text}</del> : word.op === '+' ? <ins key={k}>{word.text}</ins> : <span key={k}>{word.text}</span>));
  return <li><code>{field.path}</code>: {words ?? `${field.from} → ${field.to}`}</li>;
}

/**
 * Compare with…: a second doc opened or pasted (compare.js reads it), held by Outputs in `other` so it
 * outlasts a tab change, never in the editor or a share link. Swap turns the comparison round; Clear drops it.
 */
function CompareBar({ other, setOther, swapped, setSwapped, say }) {
  const [open, setOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState('');
  const take = (made) => {
    setError(made.error ?? '');
    if (made.error) return say?.(made.error);
    setOther(made);
    setSwapped(false);
    setOpen(false);
    setPasted('');
    say?.(`Comparing this doc with ${made.name}.`);
  };
  const openFile = async (file) => {
    if (!file) return;
    if (overCap(file.size ?? 0)) return take({ error: `${file.name} is too big to compare (over ${MAX_DOC_BYTES / 1_000_000} MB)` });
    let text;
    try {
      text = await file.text();
    } catch {
      return take({ error: `Could not read ${file.name}` });
    }
    take(secondDoc(text, file.name));
  };
  return (
    <div className="pg-round-trip pg-compare-bar">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Compare with…</button>
      {other ? (
        <>
          {' '}<button type="button" onClick={() => setSwapped(!swapped)}>Swap</button>
          {' '}<button type="button" onClick={() => { setOther(null); setError(''); say?.('Cleared the comparison: the tab lists the changes since the doc was opened.'); }}>Clear</button>
        </>
      ) : null}
      {open ? (
        <div className="pg-compare-box">
          <label>Open a file to compare: <input type="file" accept={ACCEPT} onChange={(event) => { openFile(event.target.files?.[0]); event.target.value = ''; }} /></label>
          <textarea className="pg-editor pg-markdown" aria-label="Paste a doc to compare: JSON or Markdown" placeholder="Or paste a doc here: JSON or Markdown" value={pasted} spellCheck={false} onChange={(event) => setPasted(event.target.value)} />
          <button type="button" disabled={!pasted.trim()} onClick={() => take(secondDoc(pasted))}>Compare</button>
        </div>
      ) : null}
      {error ? <span role="alert" className="pg-link-bad">{error}</span> : null}
    </div>
  );
}

/**
 * What changed between `base`, the JSON the editor was opened with, and the view's doc, block by block;
 * with a second doc in `compare.other`, what differs between the two, as diff --html shows it.
 */
export function Changes({ base, view, compare, say }) {
  const shown = useMemo(() => changesOf(base, view.doc), [base, view.doc]);
  const { other, swapped } = compare;
  const against = useMemo(() => (other && view.doc !== undefined ? compareWith(view.doc, other, swapped) : null), [other, swapped, view.doc]);
  const stale = view.stale ? <p className="pg-round-trip" data-state="stale">These are the changes in the last good render: the JSON in the editor now does not parse or draw.</p> : null;
  const bar = <CompareBar {...compare} say={say} />;
  if (against) {
    if (against.note) return <>{bar}{stale}<p className="pg-round-trip" data-state="no-changes">{against.note}</p></>;
    return <>{bar}{stale}<div className="pg-compare" data-state="compared" aria-label={against.title} dangerouslySetInnerHTML={{ __html: against.html }} /></>;
  }
  if (shown.note) return <>{bar}{stale}<p className="pg-round-trip" data-state="no-changes">{shown.note}</p></>;
  return (
    <>
      {bar}
      {stale}
      <p className="pg-round-trip" data-state="changes">{shown.summary}</p>
      <ul className="pg-round-trip pg-lost" aria-label="Changed blocks">
        {shown.rows.map((row, index) => (
          <li key={index} data-kind={row.kind}>
            <code>{row.sign}</code> {row.label}{row.moved ? `: moved ${row.moved}` : ''}
            {row.fields.length ? <ul>{row.fields.map((field, k) => <Field key={k} field={field} />)}</ul> : null}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Every block, nested ones too, as `portable-doc tree` lists them; a click selects one in the JSON through `onJump`. */
export function Blocks({ view, onJump }) {
  const shown = useMemo(() => treeOf(view.doc), [view.doc]);
  const stale = view.stale ? <p className="pg-round-trip" data-state="stale">These are the blocks in the last good render: the JSON in the editor now does not parse or draw.</p> : null;
  if (shown.rows.length === 0) return <>{stale}<p className="pg-hint" data-state="no-blocks">No blocks in this doc.</p></>;
  return (
    <>
      {stale}
      <ul className="pg-outline pg-tree" aria-label="Blocks">
        {shown.rows.map((row, index) => (
          <li key={`${index}:${row.path}`} style={{ paddingInlineStart: `${row.depth - 1}em` }}>
            <button type="button" className="pg-jump" title="Select it in the JSON" onClick={() => onJump?.(row.path)}>
              <strong>{row.type}</strong> <code className="pg-error-path">{row.path}</code>{row.id === null ? null : <> id <code>{row.id}</code></>} <span className="pg-error-text">{row.text}</span>
            </button>
          </li>
        ))}
        {shown.more > 0 ? <li className="pg-errors-more">{shown.more} more {shown.more === 1 ? 'block' : 'blocks'}, not listed</li> : null}
      </ul>
    </>
  );
}

/**
 * The live render and the doc's HTML, email HTML, Markdown, text and each other text format of
 * packages/cli/text-formats.js (LaTeX, Confluence, man page, wikitext, reStructuredText, Org, AsciiDoc), one tab
 * each. Arrow keys, Home and End move between tabs. Download saves the open tab: the doc's
 * `json` on Render, else the tab's output (with its row's extension: .tex for LaTeX, .adoc for AsciiDoc), named after the view's parsed `doc`; `say` puts a line in the status. Changes
 * lists what changed since `base`, the JSON the doc was opened with (null when it was not);
 * Blocks lists every block, Lint each problem lint finds, Check validate's, lint's and the doc's own links' problems (counted in its
 * title, with how many are new since `base`) and Readability each section's score; a click hands its path to `onJump`;
 * Lint's and Check's Fix calls `onFix` (none hides it), which gives { text, fixes } or { text, error }; `lintOptions` are lint's, from the Settings.
 * `downloadRef.current` is set to the same download, for the editor's Ctrl/Cmd+S; given a tab id it opens that tab and saves it. Copy puts
 * what the open tab shows on the clipboard (the doc's `json` on Render) and says how many characters.
 * Download EPUB saves the render as a one-chapter EPUB 3 book; `headingPrefix` starts its heading ids.
 * A saved Download calls `onDownload`; `compareRef.current(other)` opens Changes comparing with `other`.
 * The Markdown tab's Flavour picks a flavour of MARKDOWN_FLAVORS: `flavor` ('' Readable) and `onFlavor` when the page keeps it, else the pane does.
 * With Citations on, the output tabs write `view.out` (the doc with its citations as references, cite.js) and Check
 * adds `view.citeRows`; `citeRowsOf(doc)` gives those rows for the doc as it was opened.
 */
export function Outputs({ view, json, base = null, say, onRenderClick, onJump, onFix, downloadRef, onDownload, compareRef, tabRef, headingPrefix = '', lintOptions, flavor: pageFlavor, onFlavor, citeRowsOf = null }) {
  const [tab, setTab] = useState('render');
  // What the output tabs write: the doc with its citations as references when Citations is on.
  const out = view.out ?? view.doc;
  // Check's rows, worked out once per pause (view.doc changes only then), so its title can count them.
  const checked = useMemo(() => checkTabOf(view.doc, undefined, lintOptions, view.citeRows ?? []), [view.doc, view.citeRows, lintOptions]);
  // The problems of the doc as it was opened, kept until another doc is opened, and which of Check's rows are new since.
  const opened = useMemo(() => openedOf(base, lintOptions, citeRowsOf), [base, lintOptions, citeRowsOf]);
  const fresh = useMemo(() => (checked.tooBig ? new Set() : newRowsOf(opened, view.doc, checked.rows)), [opened, view.doc, checked]);
  const [other, setOther] = useState(null);
  const [swapped, setSwapped] = useState(false);
  const buttons = useRef({});
  const choose = (id) => {
    setTab(id);
    buttons.current[id]?.focus();
  };
  const onKeyDown = (event) => {
    const at = TABS.findIndex(([id]) => id === tab);
    const next = { next: at + 1, previous: at - 1, first: 0, last: TABS.length - 1 }[actionOf('tabs', event, MAC)];
    if (next === undefined) return;
    event.preventDefault();
    choose(TABS[(next + TABS.length) % TABS.length][0]);
  };
  const [roundTrip, setRoundTrip] = useState(false);
  // With Round-trip ticked the Markdown tab shows, and Download saves, the round-trip Markdown.
  const lost = roundTrip ? (view.roundTrip?.lost ?? []) : null;
  const [headingIds, setHeadingIds] = useState(false);
  // With Heading anchors ticked each heading ends in {#anchor}; round-trip Markdown cannot carry them, so ticking one unticks the other.
  const anchored = useMemo(() => (headingIds && out !== undefined ? markdownWithAnchors(out) : null), [headingIds, out]);
  const [ownFlavor, setOwnFlavor] = useState('');
  const flavor = knownFlavor(pageFlavor ?? ownFlavor);
  const setFlavor = onFlavor ?? setOwnFlavor;
  // In a flavour the tab shows, and Copy and Download take, toMarkdown's text for it; round-trip Markdown has none, so picking one unticks the other.
  const flavored = useMemo(() => (flavor && !roundTrip && out !== undefined ? flavoredMarkdownOf(out, flavor, { headingIds }) : null), [flavor, roundTrip, headingIds, out]);
  const [forEmail, setForEmail] = useState(false);
  // With For email ticked the Text tab shows, and Download saves, the text wrapped at 72 with links as notes.
  const emailText = useMemo(() => (forEmail && out !== undefined ? emailTextOf(out) : null), [forEmail, out]);
  // The Email tab's toEmailHtml, worked out only while it is open.
  const email = useMemo(() => (tab === 'email' && out !== undefined ? emailHtmlOf(out) : ''), [tab, out]);
  // The other text tabs (LaTeX, Confluence, man, ...): the open one's writer, worked out only while it is open.
  const written = useMemo(() => {
    const each = Object.fromEntries(WRITERS.map((row) => [row.name, '']));
    const row = WRITERS.find((r) => r.name === tab);
    if (row && out !== undefined) each[row.name] = row.write(out);
    return each;
  }, [tab, out]);
  const shown = { ...view, ...(roundTrip ? { markdown: view.roundTrip?.markdown ?? '' } : flavored !== null ? { markdown: flavored, flavor } : anchored === null ? {} : { markdown: anchored }), ...(emailText === null ? {} : { text: emailText }), email, ...written };
  const sources = { html: shown.html, email, markdown: shown.markdown, text: shown.text, ...written };
  const download = () => {
    if (tab === 'changes') return say?.('Nothing to download from the Changes tab: it lists what changed, block by block.');
    if (tab === 'blocks') return say?.('Nothing to download from the Blocks tab: it lists the blocks and their paths.');
    if (tab === 'lint') return say?.('Nothing to download from the Lint tab: it lists the problems lint finds and their fixes.');
    if (tab === 'check') return say?.('Nothing to download from the Check tab: it lists the problems validate, lint and the doc\'s own links find.');
    if (tab === 'readability') return say?.('Nothing to download from the Readability tab: it lists each section\'s readability score.');
    const file = downloadOf(tab, shown, json, new URL('playground/paper-surface.css', document.baseURI).href, out);
    if (!file) return say?.(`Nothing to download: the ${LABELS[tab]} tab is empty.`);
    save(file);
    say?.(`Saved ${file.name}${view.stale && tab !== 'render' ? ' from the last good render' : ''}.`);
    onDownload?.();
  };
  // Download as another tab's format (the command palette): open that tab, then save it once it shows.
  const [saveAs, setSaveAs] = useState(null);
  useEffect(() => {
    if (saveAs === null || saveAs !== tab) return;
    setSaveAs(null);
    download();
  }, [saveAs, tab]);
  if (downloadRef) downloadRef.current = (as) => (as && as !== tab ? (setTab(as), setSaveAs(as)) : download());
  // The open tab and its setter, for a share link's view.
  if (tabRef) tabRef.current = { tab, setTab };
  if (compareRef) {
    compareRef.current = (made) => {
      setOther(made);
      setSwapped(false);
      setTab('changes');
    };
  }
  // The book's style.css is the playground's paper-surface.css when the page can fetch it (not from disk).
  const downloadEpub = async () => {
    if (out === undefined || !view.html) return say?.('Nothing to put in a book: the render is empty.');
    const css = await fetch(new URL('playground/paper-surface.css', document.baseURI)).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    const file = await epubOf(out, withoutMarks(view.html), { css, prefix: headingPrefix });
    save(file);
    say?.(`Saved ${file.name}${view.stale ? ' from the last good render' : ''}.`);
  };
  const copy = async () => {
    if (LISTS.includes(tab)) return say?.(`Nothing to copy from the ${LABELS[tab]} tab: copy from the ${COPYABLE} tab.`);
    const copied = copyOf(tab, shown, json);
    if (!copied) return say?.(`Nothing to copy: the ${LABELS[tab]} tab is empty.`);
    const from = view.stale && tab !== 'render' ? ' of the last good render' : '';
    say?.((await copyText(copied.text)) ? `Copied ${copied.text.length} characters of ${copied.label}${from}.` : 'The browser refused to copy.');
  };
  return (
    <section className="pg-pane" aria-label="Output">
      <div className="pg-tabbar">
        <div className="pg-tabs" role="tablist" aria-label="Output" onKeyDown={onKeyDown}>
          {TABS.map(([id, label]) => (
            <button
              key={id}
              ref={(node) => {
                buttons.current[id] = node;
              }}
              type="button"
              role="tab"
              id={`pg-tab-${id}`}
              aria-controls={`pg-panel-${id}`}
              aria-selected={tab === id}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
            >
              {id === 'check' ? checkTitleOf(label, checked, fresh) : label}
            </button>
          ))}
        </div>
        {view.stale ? <span className="pg-stale">last good render</span> : null}
        <button type="button" className="pg-download" onClick={copy}>Copy</button>
        <button type="button" className="pg-download" onClick={download}>Download</button>
        <button type="button" className="pg-download" title="The render as an EPUB 3 e-book, as portable-doc book makes it" onClick={downloadEpub}>Download EPUB</button>
      </div>
      <div className="pg-render" role="tabpanel" id="pg-panel-render" aria-labelledby="pg-tab-render" hidden={tab !== 'render'} tabIndex={0} onClick={onRenderClick}>
        <div className="bp-paper-surface bp-paper-article" dangerouslySetInnerHTML={{ __html: view.html }} />
      </div>
      {Object.entries(sources).map(([id, source]) => (
        <div key={id} className="pg-source" role="tabpanel" id={`pg-panel-${id}`} aria-labelledby={`pg-tab-${id}`} hidden={tab !== id} tabIndex={0}>
          {id === 'markdown' ? (
            <label className="pg-round-trip">
              <input type="checkbox" checked={roundTrip} onChange={(event) => { setRoundTrip(event.target.checked); if (event.target.checked) { setHeadingIds(false); setFlavor(''); } }} /> Round-trip: Markdown that import reads back as the same blocks
            </label>
          ) : null}
          {id === 'markdown' ? (
            <label className="pg-round-trip">
              Flavour:{' '}
              <select value={flavor} onChange={(event) => { setFlavor(event.target.value); if (event.target.value) setRoundTrip(false); }}>
                {flavorChoicesOf().map(([name, label]) => (
                  <option key={name} value={name}>{label}</option>
                ))}
              </select>{' '}
              the Markdown a site reads: its callouts, links and front matter
            </label>
          ) : null}
          {id === 'markdown' ? (
            <label className="pg-round-trip">
              <input type="checkbox" checked={headingIds} onChange={(event) => { setHeadingIds(event.target.checked); if (event.target.checked) setRoundTrip(false); }} /> Heading anchors: each heading ends in {'{#anchor}'}
            </label>
          ) : null}
          {id === 'text' ? (
            <label className="pg-round-trip">
              <input type="checkbox" checked={forEmail} onChange={(event) => setForEmail(event.target.checked)} /> For email: wrapped at 72 columns, links as numbered notes
            </label>
          ) : null}
          <pre>{source || '(nothing to show)'}</pre>
          {id === 'markdown' && lost ? (
            lost.length === 0 ? (
              <p className="pg-round-trip">Every block is kept.</p>
            ) : (
              <ul className="pg-round-trip pg-lost" aria-label="Blocks not kept">
                {lost.map((block) => (
                  <li key={block.path}>
                    <code>{block.path}</code> {block.type ?? 'not a block'}: {block.reason}
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>
      ))}
      <div className="pg-source" role="tabpanel" id="pg-panel-changes" aria-labelledby="pg-tab-changes" hidden={tab !== 'changes'} tabIndex={0}>
        {tab === 'changes' ? <Changes base={base} view={view} compare={{ other, setOther, swapped, setSwapped }} say={say} /> : null}
      </div>
      <div className="pg-source" role="tabpanel" id="pg-panel-blocks" aria-labelledby="pg-tab-blocks" hidden={tab !== 'blocks'} tabIndex={0}>
        {tab === 'blocks' ? <Blocks view={view} onJump={onJump} /> : null}
      </div>
      <div className="pg-source" role="tabpanel" id="pg-panel-lint" aria-labelledby="pg-tab-lint" hidden={tab !== 'lint'} tabIndex={0}>
        {tab === 'lint' ? <Lint view={view} json={json} onJump={onJump} onFix={onFix} options={lintOptions} /> : null}
      </div>
      <div className="pg-source" role="tabpanel" id="pg-panel-check" aria-labelledby="pg-tab-check" hidden={tab !== 'check'} tabIndex={0}>
        {tab === 'check' ? <Check view={view} found={checked} fresh={fresh} onJump={onJump} onFix={onFix} options={lintOptions} /> : null}
      </div>
      <div className="pg-source" role="tabpanel" id="pg-panel-readability" aria-labelledby="pg-tab-readability" hidden={tab !== 'readability'} tabIndex={0}>
        {tab === 'readability' ? <Readability view={view} onJump={onJump} /> : null}
      </div>
    </section>
  );
}

/**
 * A box for Markdown; "Make a doc" hands its text to `onDoc`, which replaces the doc in the editor.
 * HTML pasted in (a web page, Google Docs) goes straight to `onHtml` as a new doc; Shift+paste pastes plain text.
 */
export function MarkdownBox({ onDoc, onHtml, onClose }) {
  const [markdown, setMarkdown] = useState('');
  const plain = useRef(false);
  return (
    <section className="pg-paste" aria-labelledby="pg-paste-title">
      <h2 id="pg-paste-title">Paste Markdown</h2>
      <p id="pg-paste-note" className="pg-paste-note">Pasted text is shown as it is. Look it over for passwords and keys before you share the page. Sharing the page shares it too.</p>
      <textarea
        className="pg-editor pg-markdown"
        value={markdown}
        spellCheck={false}
        autoFocus
        aria-labelledby="pg-paste-title"
        aria-describedby="pg-paste-note pg-paste-hint"
        placeholder={'# A heading\n\nSome **bold** text, a [link](https://example.com) and a list:\n\n- [x] done\n- [ ] next'}
        onChange={(event) => setMarkdown(event.target.value)}
        onKeyDown={(event) => {
          plain.current = plainPasteKey(event);
        }}
        onPaste={(event) => {
          const html = plain.current ? '' : (event.clipboardData?.getData('text/html') ?? '');
          plain.current = false;
          if (!pastedHtml(html, '', null, undefined, event.clipboardData?.getData('text/plain') ?? '')) return;
          event.preventDefault();
          onHtml(html);
        }}
      />
      <p id="pg-paste-hint" className="pg-hint">GitHub Markdown: headings, lists and task lists, tables, code fences, quotes and callouts. Paste from a web page or Google Docs keeps its headings, lists, links and tables; Shift+paste pastes plain text. The new doc replaces the one in the editor.</p>
      <div className="pg-bar">
        <button type="button" disabled={markdown.trim() === ''} onClick={() => onDoc(markdown)}>Make a doc</button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </section>
  );
}

// The blocks holding some words, nested ones too, as MCP find lists them: type, id and a snippet;
// one click selects the block in the JSON. Follows the last good render, as the Outline does.
// The Replace row rewrites the words through `onReplace` (portable-doc replace's matching), one Undo each.
export function FindPane({ doc, onJump, onReplace }) {
  const [words, setWords] = useState('');
  const [to, setTo] = useState('');
  const [opts, setOpts] = useState({ matchCase: false, word: false, regex: false });
  const [said, setSaid] = useState(null);
  const found = useMemo(() => findIn(doc ?? [], words), [doc, words]);
  const toggle = (key) => (event) => (setOpts({ ...opts, [key]: event.target.checked }), setSaid(null));
  const replace = (one) => {
    const done = onReplace(words, to, { ...opts, word: opts.word && !opts.regex, one });
    if (done.error) return setSaid({ error: done.error });
    const split = done.split ? ` ${done.split} more ${done.split === 1 ? 'is' : 'are'} split across text leaves, not changed.` : '';
    const stopped = done.stopped ? ` Stopped at ${MAX_REPLACEMENTS.toLocaleString('en')}; Replace all again for the rest.` : '';
    setSaid({ text: `${done.replaced ? `Replaced ${done.replaced}.` : 'Nothing to replace.'}${split}${stopped}` });
  };
  return (
    <>
      <input className="pg-find" type="search" value={words} placeholder="Words to find" aria-label="Words to find" onChange={(event) => (setWords(event.target.value), setSaid(null))} />
      {onReplace ? (
        <div className="pg-replace">
          <input className="pg-find" type="text" value={to} placeholder="Replace with" aria-label="Replace with" onChange={(event) => (setTo(event.target.value), setSaid(null))} />
          <div className="pg-bar">
            <label><input type="checkbox" checked={opts.matchCase} onChange={toggle('matchCase')} /> Match case</label>
            <label><input type="checkbox" checked={opts.word} disabled={opts.regex} onChange={toggle('word')} /> Whole word</label>
            <label><input type="checkbox" checked={opts.regex} onChange={toggle('regex')} /> Regex</label>
            <button type="button" disabled={words === ''} onClick={() => replace(true)}>Replace</button>
            <button type="button" disabled={words === ''} onClick={() => replace(false)}>Replace all</button>
          </div>
          {said ? <p className="pg-hint" role={said.error ? 'alert' : 'status'} data-state={said.error ? 'replace-error' : 'replaced'}>{said.error ?? said.text}</p> : null}
        </div>
      ) : null}
      {words.trim() !== '' && found.list.length === 0 ? <p className="pg-hint" data-state="no-finds">No block holds these words.</p> : null}
      <ul className="pg-outline pg-finds">
        {found.list.map((hit, index) => (
          <li key={`${index}:${hit.path}`}>
            <button type="button" className="pg-jump" title="Select its block in the JSON" onClick={() => onJump(hit.path)}>
              <code className="pg-error-path">{hit.type}{hit.id === null ? '' : ` #${hit.id}`}</code>
              <span className="pg-error-text">{hit.snippet}</span>
            </button>
          </li>
        ))}
        {found.more > 0 ? <li className="pg-errors-more">{found.more} more {found.more === 1 ? 'block' : 'blocks'}, not listed</li> : null}
      </ul>
    </>
  );
}

/** The Shortcuts panel: every row of the shortcuts table, grouped by pane, in the reader's platform's keys. */
export function ShortcutsPanel({ onClose }) {
  const box = useRef(null);
  useEffect(() => {
    const dialog = box.current;
    if (dialog?.showModal) dialog.showModal();
    else dialog?.setAttribute('open', '');
  }, []);
  const close = () => (box.current?.open && box.current.close ? box.current.close() : onClose());
  return (
    <dialog
      ref={box}
      className="pg-shortcuts"
      aria-modal="true"
      aria-labelledby="pg-shortcuts-title"
      data-state="shortcuts"
      onClose={onClose}
      onKeyDown={(event) => {
        if (actionOf('shortcuts', event, MAC) !== 'close') return;
        event.preventDefault();
        close();
      }}
    >
      <h2 id="pg-shortcuts-title">Keyboard shortcuts</h2>
      {shortcutGroups(MAC).map((group) => (
        <section key={group.pane} aria-label={group.label}>
          <h3>{group.label}</h3>
          <table>
            <tbody>
              {group.rows.map((row) => (
                <tr key={row.keys}>
                  <td><kbd>{row.keys}</kbd></td>
                  <td>{row.does}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <button type="button" autoFocus onClick={close}>Close</button>
    </dialog>
  );
}
