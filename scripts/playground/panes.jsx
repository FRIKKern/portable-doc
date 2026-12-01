// The playground's output tabs (the live render, then its HTML, Markdown and
// text, and what changed since the doc was opened) and the box that turns pasted
// Markdown into a doc.
import { useRef, useState } from 'react';
import { downloadOf } from './outputs.js';
import { valueText } from './changes.js';

const TABS = [
  ['render', 'Render'],
  ['html', 'HTML'],
  ['markdown', 'Markdown'],
  ['text', 'Text'],
  ['changes', 'Changes'],
];

const LABELS = Object.fromEntries(TABS);

/** Saves `file` ({ name, type, text }) through a Blob and a throwaway link. */
function save(file) {
  const url = URL.createObjectURL(new Blob([file.text], { type: file.type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const NO_CHANGES = { state: 'none', line: 'Nothing to compare with.', changes: [], stale: false };
const SIGN = { added: '+', removed: '-', moved: '>', changed: '~', doc: '~' };

// One changed field: its words with removals struck and additions marked, else old → new.
function Field({ field }) {
  return (
    <li>
      <code>{field.path || '(value)'}</code>:{' '}
      {field.words
        ? field.words.map((word, index) => (word.op === '-' ? <del key={index}>{word.text}</del> : word.op === '+' ? <ins key={index}>{word.text}</ins> : <span key={index}>{word.text}</span>))
        : <>{valueText(field.from)} → {valueText(field.to)}</>}
    </li>
  );
}

// The Changes tab: one line saying what changed, then each block that differs, as portable-doc diff lists them.
function Changes({ changes }) {
  return (
    <>
      <p className="pg-round-trip" data-state={`changes-${changes.state}`}>
        {changes.line}
        {changes.stale ? ' (from the last JSON that parsed)' : ''}
      </p>
      {changes.changes.length === 0 ? null : (
        <ul className="pg-changes" aria-label="Changed blocks">
          {changes.changes.map((change, index) => (
            <li key={index} data-kind={change.kind}>
              <strong>{SIGN[change.kind]} {change.kind}</strong>{' '}
              {change.kind === 'doc' ? "the doc's own fields" : <><code>{change.type ?? '(no type)'}</code>{change.id === null ? '' : ` ${change.id}`} {change.kind === 'moved' ? `[${change.from}] → [${change.to}]` : `at [${change.kind === 'removed' ? change.from : change.to}]`}</>}
              {change.fields.length === 0 ? null : (
                <ul>
                  {change.fields.map((field, at) => <Field key={at} field={field} />)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * The live render and the doc's HTML, Markdown and text, one tab each. Arrow keys, Home and
 * End move between tabs. Changes lists, from `changes` (changesOf), what differs since the doc was
 * opened. Download saves the open tab: the doc's `json` on Render, else the
 * tab's output, named after the view's parsed `doc`; `say` puts a line in the status.
 * `downloadRef.current` is set to the same download, for the editor's Ctrl/Cmd+S.
 */
export function Outputs({ view, changes = NO_CHANGES, json, say, onRenderClick, downloadRef }) {
  const [tab, setTab] = useState('render');
  const buttons = useRef({});
  const choose = (id) => {
    setTab(id);
    buttons.current[id]?.focus();
  };
  const onKeyDown = (event) => {
    const at = TABS.findIndex(([id]) => id === tab);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    choose(TABS[(next + TABS.length) % TABS.length][0]);
  };
  const [roundTrip, setRoundTrip] = useState(false);
  // With Round-trip ticked the Markdown tab shows, and Download saves, the round-trip Markdown.
  const lost = roundTrip ? (view.roundTrip?.lost ?? []) : null;
  const shown = roundTrip ? { ...view, markdown: view.roundTrip?.markdown ?? '' } : view;
  const sources = { html: shown.html, markdown: shown.markdown, text: shown.text };
  const download = () => {
    const file = downloadOf(tab, shown, json, new URL('playground/paper-surface.css', document.baseURI).href, view.doc);
    if (!file) return say?.(`Nothing to download: the ${LABELS[tab]} tab is empty.`);
    save(file);
    say?.(`Saved ${file.name}${view.stale && tab !== 'render' ? ' from the last good render' : ''}.`);
  };
  if (downloadRef) downloadRef.current = download;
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
              {label}
            </button>
          ))}
        </div>
        {view.stale ? <span className="pg-stale">last good render</span> : null}
        <button type="button" className="pg-download" onClick={download}>Download</button>
      </div>
      <div className="pg-render" role="tabpanel" id="pg-panel-render" aria-labelledby="pg-tab-render" hidden={tab !== 'render'} tabIndex={0} onClick={onRenderClick}>
        <div className="bp-paper-surface bp-paper-article" dangerouslySetInnerHTML={{ __html: view.html }} />
      </div>
      {Object.entries(sources).map(([id, source]) => (
        <div key={id} className="pg-source" role="tabpanel" id={`pg-panel-${id}`} aria-labelledby={`pg-tab-${id}`} hidden={tab !== id} tabIndex={0}>
          {id === 'markdown' ? (
            <label className="pg-round-trip">
              <input type="checkbox" checked={roundTrip} onChange={(event) => setRoundTrip(event.target.checked)} /> Round-trip: Markdown that import reads back as the same blocks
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
        <Changes changes={changes} />
      </div>
    </section>
  );
}

/** A box for Markdown; "Make a doc" hands its text to `onDoc`, which replaces the doc in the editor. */
export function MarkdownBox({ onDoc, onClose }) {
  const [markdown, setMarkdown] = useState('');
  return (
    <section className="pg-paste" aria-labelledby="pg-paste-title">
      <h2 id="pg-paste-title">Paste Markdown</h2>
      <textarea
        className="pg-editor pg-markdown"
        value={markdown}
        spellCheck={false}
        autoFocus
        aria-labelledby="pg-paste-title"
        aria-describedby="pg-paste-hint"
        placeholder={'# A heading\n\nSome **bold** text, a [link](https://example.com) and a list:\n\n- [x] done\n- [ ] next'}
        onChange={(event) => setMarkdown(event.target.value)}
      />
      <p id="pg-paste-hint" className="pg-hint">GitHub Markdown: headings, lists and task lists, tables, code fences, quotes and callouts. The new doc replaces the one in the editor.</p>
      <div className="pg-bar">
        <button type="button" disabled={markdown.trim() === ''} onClick={() => onDoc(markdown)}>Make a doc</button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </section>
  );
}
