// The Import notices panel: after an import into the playground, each notice with its code, the message
// `portable-doc import` prints and its line in the source (rows from import-notices.js). A click on a
// notice with a line opens a read-only view of the imported file's text scrolled to that line and marking
// it; "Select its block" selects the block a notice's path names in the JSON. Hidden for a clean import.
import { useEffect, useRef, useState } from 'react';
import { noticePanel, sourceWindow } from './import-notices.js';

function SourceView({ name, source, line }) {
  const marked = useRef(null);
  const view = sourceWindow(source, line);
  useEffect(() => marked.current?.scrollIntoView?.({ block: 'center' }), [source, line]);
  // Each line is a text node: the file's HTML is shown as written, never rendered.
  return (
    <pre className="pg-source" aria-label={`${name}, line ${view.marked}`} tabIndex={0}>
      {view.lines.map((text, i) => {
        const at = view.from + i;
        const here = at === view.marked;
        return (
          <span key={at} ref={here ? marked : undefined} className={here ? 'pg-source-line pg-marked' : 'pg-source-line'} data-line={at} aria-current={here ? 'true' : undefined}>
            <span className="pg-source-at">{at}</span>
            {text}
            {'\n'}
          </span>
        );
      })}
    </pre>
  );
}

function Row({ row, open, onOpen, onJump }) {
  return (
    <li data-code={row.code} className={open ? 'pg-selected' : undefined}>
      {row.line === null ? (
        <span className="pg-notice-text">{row.message}</span>
      ) : (
        <button type="button" className="pg-jump" title="Show this line of the imported file" aria-expanded={open} onClick={onOpen}>
          <span className="pg-notice-line">line {row.line}</span> {row.message}
        </button>
      )}
      {row.meaning ? <small className="pg-hint">{row.meaning}</small> : null}
      {row.block ? (
        <button type="button" className="pg-show" title="Select the block this notice belongs to in the JSON" onClick={() => onJump(row.block)}>
          Select its block
        </button>
      ) : null}
    </li>
  );
}

/** `notes`: { name, source, notices } of the last import, or null; `onJump(path)` selects a block in the JSON. */
export function ImportNotices({ notes, onJump }) {
  // The open notice belongs to the import it was opened in; a new import opens none.
  const [picked, setPicked] = useState({ notes: null, key: null });
  const open = picked.notes === notes ? picked.key : null;
  const setOpen = (key) => setPicked({ notes, key });
  const panel = notes ? noticePanel(notes.notices) : null;
  if (!panel) return null;
  const rows = panel.groups.flatMap((group) => group.rows);
  const shown = rows.find((row) => row.key === open);
  const list = (group) => (
    <ul className="pg-outline pg-notices">
      {group.rows.map((row) => (
        <Row key={row.key} row={row} open={row.key === open} onOpen={() => setOpen(row.key === open ? null : row.key)} onJump={onJump} />
      ))}
    </ul>
  );
  return (
    <section className="pg-pane pg-notices-pane" aria-labelledby="pg-import-notices">
      <h2 id="pg-import-notices">Import notices</h2>
      <p className="pg-hint">
        {panel.count} {panel.count === 1 ? 'notice' : 'notices'} from {notes.name}: what did not come through as written.
      </p>
      {panel.groups.map((group) =>
        group.code === null ? (
          <div key="all">{list(group)}</div>
        ) : (
          <details key={group.code} className="pg-notice-group" data-code={group.code}>
            <summary>
              {group.code} ({group.count})
            </summary>
            {list(group)}
          </details>
        ),
      )}
      {shown ? <SourceView name={notes.name} source={notes.source} line={shown.line} /> : null}
    </section>
  );
}
