// The docs-site playground: a JSON editor, a live render with @portable-doc/react
// beside its HTML, Markdown and text, live checks with @portable-doc/validate,
// and Markdown pasted in as a new doc. Bundled into one file by build.mjs.
import { useEffect, useRef, useState } from 'react';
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
import { appendBlock, copyText, currentNamesIn, shiftLines, shortcutOf } from './editing.js';
import { outputsOf } from './outputs.js';
import { headingsOf } from './outline.js';
import { linksOf } from './links.js';
import { findIn } from './find.js';
import { sizeOf } from './size.js';
import { codeHref } from './code-link.js';
import { opening, useEditorDoc } from './ways-in.js';
import { MarkdownBox, Outputs } from './panes.jsx';

const explain = explainWith(readCodes(codesMarkdown));
const renderOptions = { blocks: { ...fieldBlocks, ...embedBlocks() } };
const LONG_LINK = 8000;
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = MAC ? 'Cmd' : 'Ctrl';
const pretty = (value) => JSON.stringify(value, null, 2);
// Engine messages for a blown stack differ by browser and mean nothing to a reader.
const plainWords = (error) => (error instanceof RangeError && /call stack|recursion/i.test(error.message) ? 'the doc nests too deep to draw' : error.message);

// Everything the page shows for one text. `previous` supplies the last good render.
function viewOf(text, previous) {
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
    return { html: renderPortableDocument(blocks, renderOptions), ...outputsOf(parsed.value), doc: parsed.value, blocks: blocks.length, checks, more, outline, links, size, parseError: null, renderError: null, stale: false };
  } catch (error) {
    return { ...previous, checks, more, outline, links, size, parseError: null, renderError: plainWords(error), stale: true };
  }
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

// The doc's headings, indented by level; one click selects a heading's block in the JSON.
// Follows the last good parse, so it stays put while the JSON is broken.
function Outline({ headings, onJump }) {
  if (headings.length === 0) return <p className="pg-hint" data-state="no-headings">No headings in this doc.</p>;
  return (
    <ul className="pg-outline">
      {headings.map((heading, index) => (
        <li key={`${index}:${heading.path}`} style={{ paddingLeft: `${(heading.level - 1) * 16}px` }}>
          <button type="button" className="pg-jump" title="Select it in the JSON" onClick={() => onJump(heading.path)}>
            {heading.text === '' ? <em>(no text)</em> : heading.text}
          </button>
        </li>
      ))}
    </ul>
  );
}

// The doc's links, as `portable-doc links` lists them: address, words, and one click selects the
// block in the JSON. An empty address, or one the renderers refuse to link, is marked. Follows the
// last good parse, as the Outline does.
function Links({ links, onJump }) {
  if (links.list.length === 0) return <p className="pg-hint" data-state="no-links">No links in this doc.</p>;
  return (
    <ul className="pg-outline pg-links">
      {links.list.map((link, index) => (
        <li key={`${index}:${link.path}`}>
          <button type="button" className="pg-jump" title="Select its block in the JSON" onClick={() => onJump(link.path)}>
            {link.unsafe ? <strong className="pg-link-bad" title="The renderers draw no link for this address">{link.href === '' ? 'no address' : 'unsafe'}</strong> : null}
            <code className="pg-error-path">{link.href === '' ? '(no address)' : link.href}</code>
            <span className="pg-error-text">{link.text === '' ? <em>(no text)</em> : link.text}</span>
          </button>
        </li>
      ))}
      {links.more > 0 ? <li className="pg-errors-more">{links.more} more {links.more === 1 ? 'link' : 'links'}, not listed</li> : null}
    </ul>
  );
}

// Find: each block, nested ones too, whose plain text holds some words, as MCP find lists them:
// type, id, snippet; a click selects the block in the JSON. Searches the last good parse.
function FindPane({ doc, onJump }) {
  const [words, setWords] = useState('');
  const found = findIn(doc, words);
  const none = words.trim() !== '' && found.list.length === 0;
  return (
    <>
      <input type="search" className="pg-link" value={words} placeholder="Words to find" aria-label="Words to find" onChange={(event) => setWords(event.target.value)} />
      {none ? <p className="pg-hint" data-state="no-matches">No block holds these words.</p> : null}
      <ul className="pg-outline pg-links">
        {found.list.map((match, index) => (
          <li key={`${index}:${match.path}`}>
            <button type="button" className="pg-jump" title="Select its block in the JSON" onClick={() => onJump(match.path)}>
              <code className="pg-error-path">{match.id === null ? match.type : `${match.type} ${match.id}`}</code>
              <span className="pg-error-text">{match.snippet}</span>
            </button>
          </li>
        ))}
        {found.more > 0 ? <li className="pg-errors-more">{found.more} more {found.more === 1 ? 'block' : 'blocks'}, not listed</li> : null}
      </ul>
    </>
  );
}

function App({ examples, initial }) {
  const { text, settled, status, undo, take, say: setStatus, base } = useEditorDoc(initial);
  const [view, setView] = useState(() => viewOf(initial.text, { html: '', markdown: '', text: '', blocks: 0, checks: [], more: 0, outline: [], links: { list: [], more: 0 } }));
  const [exampleId, setExampleId] = useState(initial.exampleId);
  const [link, setLink] = useState('');
  const [pasting, setPasting] = useState(false);
  const tabOut = useRef(false);
  const fileInput = useRef(null);
  const editor = useRef(null);
  const download = useRef(null);

  useEffect(() => setView((previous) => viewOf(settled, previous)), [settled]);

  useEffect(() => {
    // A link the page itself just set (share's location.hash fallback) keeps its box.
    const onHash = () =>
      take('link', location.hash).then((entered) => {
        if (!entered) return;
        setExampleId('');
        setLink((shown) => (shown === location.href ? shown : ''));
      });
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
  const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
  const dragOver = (event) => {
    if (hasFiles(event)) event.preventDefault();
  };
  const dropFile = (event) => {
    const [file] = event.dataTransfer?.files ?? [];
    if (!file) return;
    event.preventDefault();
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
  const share = async () => {
    const parsed = parseJson(text);
    let hash;
    try {
      hash = await shareHashOf(parsed.ok ? JSON.stringify(parsed.value) : text, examples.find((example) => example.id === exampleId));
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
    const copied = await copyText(url);
    const long = url.length > LONG_LINK ? ' It is long; some apps cut links this long.' : '';
    const where = parsed.ok ? '' : parsed.error.line ? `line ${parsed.error.line}, column ${parsed.error.column}: ` : '';
    const broken = parsed.ok ? '' : ` The JSON does not parse (${where}${parsed.error.message}); the link opens it as typed.`;
    const kind = isExampleHash(hash) ? ' It is an example link: it opens the example as it ships.' : '';
    setStatus(`${copied ? 'Link copied' : 'Link ready below (copy it by hand)'}: ${url.length} characters.${kind}${long}${broken}`);
  };
  const copyHtml = async () => {
    if (!view.html) return setStatus('Nothing to copy: there is no rendered HTML yet.');
    const from = view.stale ? ' of the last good render' : '';
    setStatus((await copyText(view.html)) ? `Copied ${view.html.length} characters of HTML${from}.` : 'The browser refused to copy.');
  };
  const onKeyDown = (event) => {
    const shortcut = shortcutOf(event, MAC);
    if (shortcut) {
      event.preventDefault();
      tabOut.current = false;
      if (shortcut === 'format') format();
      else if (shortcut === 'share') share();
      else download.current?.();
      return;
    }
    if (event.key === 'Escape') {
      tabOut.current = true;
      return;
    }
    if (event.key === 'Shift') return;
    const plainTab = event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!plainTab || tabOut.current) {
      tabOut.current = false;
      return;
    }
    event.preventDefault();
    shiftLines(event.currentTarget, event.shiftKey);
  };
  // Puts the editor's selection at start..end and scrolls its line into view.
  const selectIn = (area, start, end) => {
    area.focus();
    area.setSelectionRange(start, end);
    const lineHeight = parseFloat(getComputedStyle(area).lineHeight);
    if (lineHeight > 0) area.scrollTop = Math.max(0, (lineColumn(area.value, start).line - 1) * lineHeight - area.clientHeight / 3);
  };
  // A check's or a heading's path selected in the editor and scrolled to; a path gone since selects its nearest parent.
  const jump = (path) => {
    const area = editor.current;
    const range = area ? rangeOfPointer(area.value, path) : null;
    if (range) selectIn(area, range.start, range.end);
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
  // out the editor. Only plain in-page anchors stay here.
  const openLinksElsewhere = (event) => {
    const anchor = event.target.closest?.('a[href]');
    const href = anchor?.getAttribute('href');
    if (!anchor || (href.startsWith('#') && !href.startsWith('#doc='))) return;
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
        <button type="button" onClick={format}>Format JSON</button>
        <button type="button" title="Lay the JSON out as portable-doc format --canonical does" onClick={typeFirst}>Type and id first</button>
        <button type="button" onClick={share}>Share link</button>
        <button type="button" onClick={copyHtml}>Copy HTML</button>
        <button type="button" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>Paste Markdown</button>
        <button type="button" onClick={() => fileInput.current?.click()}>Open file</button>
        <input ref={fileInput} type="file" hidden accept=".json,.md,.markdown,application/json,text/markdown" aria-label="Open a .json or .md file" onChange={pickFile} />
        <span className="pg-status" role="status">{status}</span>
        {undo !== null ? (
          <span className="pg-undo" aria-live="polite">
            Replaced your doc. <button type="button" className="pg-show" title="Put back the doc this one replaced" onClick={undoReplace}>Undo</button>
          </span>
        ) : null}
      </div>
      {link ? <input className="pg-link" readOnly value={link} aria-label="Share link" onFocus={(event) => event.target.select()} /> : null}
      {pasting ? <MarkdownBox onDoc={fromMarkdown} onClose={() => setPasting(false)} /> : null}
      <div className="pg-grid">
        <div className="pg-column">
          <section className="pg-pane" aria-labelledby="pg-json">
            <h2>
              <span id="pg-json">JSON</span>
              <select className="pg-add" value="" onChange={addBlock} aria-label="Add block">
                <option value="">Add block…</option>
                {blockTypes.map((example) => <option key={example.id} value={example.id}>{example.label}</option>)}
              </select>
              <button type="button" onClick={useCurrentNames}>Use current names</button>
            </h2>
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
              onDragOver={dragOver}
              onDrop={dropFile}
            />
            <p id="pg-keys" className="pg-hint">Tab indents, Shift+Tab outdents. Press Escape, then Tab, to leave the editor. Drop a .json or .md file here to open it. {MOD}+Shift+F formats, {MOD}+S downloads the open tab, {MOD}+Shift+L makes a share link.</p>
          </section>
          <section className="pg-pane pg-checks" aria-labelledby="pg-check" aria-live="polite">
            <h2 id="pg-check">Check</h2>
            <Checks view={view} onJump={jump} onJumpTo={jumpTo} />
            <Size view={view} />
          </section>
          <section className="pg-pane pg-outline-pane" aria-labelledby="pg-outline">
            <h2 id="pg-outline">Outline</h2>
            <Outline headings={view.outline ?? []} onJump={jump} />
          </section>
          <section className="pg-pane pg-links-pane" aria-labelledby="pg-links">
            <h2 id="pg-links">Links</h2>
            <Links links={view.links ?? { list: [], more: 0 }} onJump={jump} />
          </section>
          <section className="pg-pane pg-find-pane" aria-labelledby="pg-find">
            <h2 id="pg-find">Find</h2>
            <FindPane doc={view.doc} onJump={jump} />
          </section>
        </div>
        <Outputs view={view} json={text} base={base} say={setStatus} onRenderClick={openLinksElsewhere} onJump={jump} downloadRef={download} />
      </div>
    </>
  );
}

function followTheme() {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const apply = () => {
    document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light';
  };
  apply();
  dark.addEventListener('change', apply);
}

async function start() {
  followTheme();
  const examples = JSON.parse(document.getElementById('pd-examples').textContent);
  const initial = await opening(examples, location.hash);
  if (initial.broken) dropHash(); // a reload then opens the page, not the same broken link
  createRoot(document.getElementById('playground')).render(<App examples={examples} initial={initial} />);
}

start();
