// The playground's Check tab: validate, lint and the doc's own links in one list, as MCP check and
// portable-doc check give them, by top-level section; chips filter by check and rule, a click selects
// the block in the JSON, and lint's Fix button repairs here too. Follows the last good render.
import { useMemo, useState } from 'react';
import { CHECKS, filterRows, groupRows, rulesOf } from './check.js';
import { FixLint } from './lint-pane.jsx';

// A chip set's toggle: a name in it goes, a name not in it joins.
const toggled = (set, name) => {
  const next = new Set(set);
  if (!next.delete(name)) next.add(name);
  return next;
};

function Chips({ label, names, on, onToggle }) {
  return (
    <p className="pg-chips" role="group" aria-label={label}>
      {names.map((name) => (
        <button key={name} type="button" aria-pressed={on.has(name)} onClick={() => onToggle(name)}>{name}</button>
      ))}
    </p>
  );
}

export function Check({ view, json, onJump, onFix }) {
  const [checks, setChecks] = useState(() => new Set());
  const [rules, setRules] = useState(() => new Set());
  const found = view.check;
  const shown = useMemo(() => (found ? filterRows(found.rows, { checks, rules }) : []), [found, checks, rules]);
  if (found === undefined) return <p className="pg-hint" data-state="no-doc">Nothing to check yet: the JSON in the editor has not parsed.</p>;
  if (found === null) return <p className="pg-hint" data-state="too-big">This doc is over the playground's size limit, so the Check tab does not check it; portable-doc check does.</p>;
  // A render error leaves the rows fresh; only JSON that does not parse leaves the last good ones.
  const stale = view.parseError ? <p className="pg-round-trip" data-state="stale">These are the problems in the last good render: the JSON in the editor now does not parse.</p> : null;
  const skipped = Object.entries(found.skipped).map(([check, why]) => <p key={check} className="pg-hint" data-state="skipped">{check} not run: {why}.</p>);
  const fix = <FixLint view={view} json={json} onFix={onFix} button={found.rows.some((r) => r.check === 'lint')} />;
  if (found.rows.length === 0) return <>{stale}{fix}{skipped}<p className="pg-hint" data-state="no-problems">No problems: validate, lint and the doc's own links all pass.</p></>;
  return (
    <>
      {stale}
      {fix}
      {skipped}
      <Chips label="Checks" names={CHECKS.filter((c) => checks.has(c) || found.rows.some((r) => r.check === c))} on={checks} onToggle={(name) => setChecks((set) => toggled(set, name))} />
      <Chips label="Rules" names={[...new Set([...rulesOf(found.rows), ...rules])]} on={rules} onToggle={(name) => setRules((set) => toggled(set, name))} />
      {shown.length === 0 ? <p className="pg-hint" data-state="filtered">No problem matches the chips picked.</p> : null}
      {groupRows(shown, found.sections).map((group) => (
        <section key={group.path || 'doc'} aria-label={group.heading ?? (group.path ? 'Before the first heading' : 'The doc')}>
          <h3 className="pg-hint">{group.heading ?? (group.path ? 'Before the first heading' : 'The doc')}</h3>
          <ul className="pg-outline pg-lint" aria-label="Problems">
            {group.rows.map((row, index) => (
              <li key={`${index}:${row.check}:${row.path}`}>
                <button type="button" className="pg-jump" title="Select its block in the JSON" onClick={() => onJump?.(row.jump)}>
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
