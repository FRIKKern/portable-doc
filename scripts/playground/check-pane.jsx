// The playground's Check tab: validate, lint and the doc's own links in one list, as portable-doc check
// and MCP check give them (check.js), under the top-level section each sits in. Chips filter by check and
// by rule; a click selects the row's block in the JSON; Fix does what the Lint tab's Fix does.
import { useMemo, useState } from 'react';
import { CHECK_NAMES, bySection, filterRows, ruleCounts } from './check.js';
import { lintFixOf } from './lint.js';

function Chips({ label, all, items, picked, onPick }) {
  return (
    <p className="pg-hint" role="group" aria-label={label}>
      <button type="button" aria-pressed={picked === null} onClick={() => onPick(null)}>{all}</button>
      {items.map(([name, count]) => (
        <button key={name} type="button" aria-pressed={picked === name} onClick={() => onPick(picked === name ? null : name)}>{`${name} ${count}`}</button>
      ))}
    </p>
  );
}

export function Check({ view, onJump, onFix, say }) {
  const found = view.check;
  const [check, setCheck] = useState(null);
  const [rule, setRule] = useState(null);
  const fixable = useMemo(() => (view.stale || !found?.counts?.lint ? false : lintFixOf(view.doc).fixes.length > 0), [view.doc, view.stale, found]);
  if (!found) return <p className="pg-hint" data-state="no-check">Nothing checked yet: the JSON does not parse.</p>;
  if (found.over) return <p className="pg-hint" data-state="over-limit">Not checked: the doc is over the playground's size limit.</p>;
  const ofCheck = filterRows(found.rows, { check });
  const rules = ruleCounts(ofCheck);
  const shown = filterRows(ofCheck, { rule: rules.some(([r]) => r === rule) ? rule : null });
  const skipped = Object.keys(found.skipped);
  const fix = () => {
    const done = onFix?.();
    if (done?.error) say?.(`Not fixed: ${done.error}.`);
  };
  return (
    <>
      {view.parseError ? <p className="pg-round-trip" data-state="stale">These are the problems in the last JSON that parsed.</p> : null}
      {skipped.length ? <p className="pg-hint" data-state="skipped">{`${skipped.join(' and ')} wait: the doc does not validate; fix the validate rows first.`}</p> : null}
      <Chips label="Filter by check" all="All checks" items={CHECK_NAMES.filter((c) => c in found.counts).map((c) => [c, found.counts[c]])} picked={check} onPick={(c) => (setCheck(c), setRule(null))} />
      {rules.length > 1 ? <Chips label="Filter by rule" all="All rules" items={rules} picked={rule} onPick={setRule} /> : null}
      {fixable && onFix ? (
        <p>
          <button type="button" title="Repair what portable-doc lint --fix repairs, as one change Undo takes back" onClick={fix}>Fix</button>
        </p>
      ) : null}
      {shown.length === 0 ? <p className="pg-hint" data-state="no-problems">{found.rows.length === 0 ? 'No problems: validate, lint and links find nothing.' : 'No problems match the filter.'}</p> : null}
      {bySection(shown).map(({ section, at, rows }) => (
        <section key={at} aria-label={section}>
          <h3>{section}</h3>
          <ul className="pg-outline pg-lint">
            {rows.map((row, index) => (
              <li key={`${index}:${row.check}:${row.path}`}>
                <button type="button" className="pg-jump" title="Select its block in the JSON" onClick={() => onJump?.(row.target)}>
                  <strong>{row.check}</strong> {row.rule} <code className="pg-error-path">{row.path}</code> <span className="pg-error-text">{row.message}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
