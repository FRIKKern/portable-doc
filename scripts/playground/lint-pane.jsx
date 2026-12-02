// The playground's Lint tab: each problem `portable-doc lint` finds, with its fix; a click selects
// its block in the JSON. Follows the last good render, as the Blocks tab does. When lint --fix can
// repair some, a Fix button does (through `onFix`, one change the editor's Undo takes back) and the
// rows it fixed stay above the problems left while the editor holds the fixed doc. Its heading case
// picker holds headings to sentence or title case, as portable-doc.json lint.headingCase does.
import { useMemo, useState } from 'react';
import { lintFixOf, lintOf } from './lint.js';

function Fixed({ done, json }) {
  if (done === null || json !== done.text) return null;
  if (done.error) return <p className="pg-round-trip" data-state="fix-refused">Not fixed: {done.error}.</p>;
  return (
    <>
      <p className="pg-hint" data-state="fixed">
        Fixed {done.fixes.length} {done.fixes.length === 1 ? 'problem' : 'problems'} as lint --fix does; Undo in the editor takes it back.
      </p>
      <ul className="pg-outline pg-lint" aria-label="Fixed">
        {done.fixes.map((fix, index) => (
          <li key={`${index}:${fix.path}`}>
            <strong>{fix.rule}</strong> <code className="pg-error-path">{fix.path}</code> <span className="pg-error-text">{fix.before} → {fix.after}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Lint({ view, json, onJump, onFix }) {
  const [headingCase, setHeadingCase] = useState('');
  const options = headingCase === '' ? {} : { headingCase };
  const found = useMemo(() => lintOf(view.doc, undefined, options), [view.doc, headingCase]);
  // Fix shows when lint --fix would repair something, or would but the fixed doc does not validate (a click then says why).
  const fixable = useMemo(() => {
    const preview = view.stale ? null : lintFixOf(view.doc, options);
    return preview !== null && (preview.fixes.length !== 0 || preview.error !== undefined);
  }, [view.doc, view.stale, headingCase]);
  // What the last Fix did: { text, fixes } with the editor text it left, or { text, error } with the text it refused.
  const [done, setDone] = useState(null);
  const fix = () => setDone(onFix?.(options) ?? null);
  const picker = (
    <p>
      <label>
        Heading case{' '}
        <select value={headingCase} onChange={(e) => setHeadingCase(e.target.value)}>
          <option value="">not checked</option>
          <option value="sentence">sentence</option>
          <option value="title">title</option>
        </select>
      </label>
    </p>
  );
  const stale = view.stale ? <p className="pg-round-trip" data-state="stale">These are the problems in the last good render: the JSON in the editor now does not parse or draw.</p> : null;
  const button = fixable && onFix ? (
    <p>
      <button type="button" title="Repair what portable-doc lint --fix repairs, as one change Undo takes back" onClick={fix}>Fix</button>
    </p>
  ) : null;
  const fixed = <Fixed done={done} json={json} />;
  if (found.list.length === 0) return <>{stale}{picker}{fixed}<p className="pg-hint" data-state="no-problems">No problems: lint finds nothing to fix.</p></>;
  return (
    <>
      {stale}
      {picker}
      {fixed}
      {button}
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
