// The playground's Lint tab: each problem `portable-doc lint` finds, with its fix; a click selects
// its block in the JSON. Follows the last good render, as the Blocks tab does. Fix repairs what
// `lint --fix` repairs in the editor's doc as one edit, and lists each change above what is left.
import { useMemo, useState } from 'react';
import { canFix, fixOf, lintOf } from './lint.js';

// `json` is the editor's text; `onReplace(text)` puts a whole new doc in the editor and says
// whether the browser's Undo holds it (true), it went in without one (false), or it could not (null).
export function Lint({ view, json, onJump, onReplace }) {
  const found = useMemo(() => lintOf(view.doc), [view.doc]);
  // The last Fix: { rows, text, before, undoable } once applied, or { error, at } (the text it read) when it was not.
  const [fixed, setFixed] = useState(null);
  const stale = view.stale ? <p className="pg-round-trip" data-state="stale">These are the problems in the last good render: the JSON in the editor now does not parse or draw.</p> : null;
  const fix = () => {
    const next = fixOf(json);
    if (next.error) return setFixed({ error: `Not fixed: ${next.error}.`, at: json });
    const undoable = onReplace?.(next.text);
    if (undoable === null || undoable === undefined) return setFixed({ error: 'Not fixed: the editor did not take the fixed doc.', at: json });
    setFixed({ rows: next.rows, text: next.text, before: json, undoable });
  };
  // The rows, or why not, stay while the editor holds the doc they are about; an edit since drops them.
  const current = fixed?.rows && fixed.text === json ? fixed : null;
  const revert = () => {
    onReplace?.(current.before);
    setFixed(null);
  };
  return (
    <>
      {stale}
      {!view.stale && canFix(found.list) ? (
        <p className="pg-hint">
          <button type="button" title="Repair what portable-doc lint --fix repairs: heading jumps, empty paragraphs" onClick={fix}>Fix</button>
        </p>
      ) : null}
      {fixed?.error && fixed.at === json ? <p className="pg-round-trip" data-state="not-fixed" role="status">{fixed.error}</p> : null}
      {current ? (
        <>
          <p className="pg-hint" data-state="fixed" role="status">
            Fixed {current.rows.length} {current.rows.length === 1 ? 'problem' : 'problems'}.{' '}
            {current.undoable ? 'Undo in the editor takes the fix back.' : <button type="button" className="pg-show" title="Put back the doc as it was before Fix" onClick={revert}>Revert</button>}
          </p>
          <ul className="pg-outline pg-lint" aria-label="Fixed">
            {current.rows.map((row, index) => (
              <li key={`${index}:${row.path}`}>
                <strong>{row.rule}</strong> <code className="pg-error-path">{row.path}</code> <span className="pg-error-text">{row.before} → {row.after}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {found.list.length === 0 ? (
        <p className="pg-hint" data-state="no-problems">No problems: lint finds nothing to fix.</p>
      ) : (
        <ul className="pg-outline pg-lint" aria-label="Problems">
          {found.list.map((problem, index) => (
            <li key={`${index}:${problem.path}`}>
              <button type="button" className="pg-jump" title="Select its block in the JSON" onClick={() => onJump?.(problem.path)}>
                <strong>{problem.rule}</strong> <code className="pg-error-path">{problem.path}</code> <span className="pg-error-text">{problem.message}</span>
              </button>
            </li>
          ))}
          {found.more > 0 ? <li className="pg-errors-more">{found.more} more {found.more === 1 ? 'problem' : 'problems'}, not listed</li> : null}
        </ul>
      )}
    </>
  );
}
