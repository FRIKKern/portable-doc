// The playground's Lint tab: each problem `portable-doc lint` finds, with its fix; a click selects
// its block in the JSON. Follows the last good render, as the Blocks tab does.
import { useMemo } from 'react';
import { lintOf } from './lint.js';

export function Lint({ view, onJump }) {
  const found = useMemo(() => lintOf(view.doc), [view.doc]);
  const stale = view.stale ? <p className="pg-round-trip" data-state="stale">These are the problems in the last good render: the JSON in the editor now does not parse or draw.</p> : null;
  if (found.list.length === 0) return <>{stale}<p className="pg-hint" data-state="no-problems">No problems: lint finds nothing to fix.</p></>;
  return (
    <>
      {stale}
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
    </>
  );
}
