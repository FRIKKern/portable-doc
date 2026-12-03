// The playground's Check tab: validate, lint and the doc's own link problems in one list, as
// portable-doc check and MCP check give them, under each top-level section's heading. Chips filter
// by check and by rule; a row new since the doc was opened says so, and New only shows just those; a click
// selects the block in the JSON; lint's Fix works here too. Follows the
// last good render, as the Lint tab does, so it is checked once per pause in editing.
import { useMemo, useState } from 'react';
import { MAX_DOC_BYTES } from './share.js';
import { chipsOf, filterRows, groupRows } from './check.js';
import { lintFixOf } from './lint.js';

const nameOf = (group) => (group.rows[0].part < 0 ? '(the doc)' : group.section === null ? '(intro)' : group.section === '' ? '(no text)' : group.section);
const flip = (list, name) => (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]);

function Chips({ label, counts, chosen, onPick }) {
  return (
    <p className="pg-chips" role="group" aria-label={label}>
      {counts.map(([name, count]) => (
        <button key={name} type="button" aria-pressed={chosen.includes(name)} onClick={() => onPick(name)}>
          {name} {count}
        </button>
      ))}
    </p>
  );
}

/**
 * `found` is checkTabOf(view.doc), worked out once per pause by Outputs, which counts it in the tab's title; `fresh`
 * the set of its rows new since the doc was opened (newRowsOf); `options` are lint's, from the Settings.
 */
export function Check({ view, found, fresh = new Set(), onJump, onFix, options }) {
  const [checks, setChecks] = useState([]);
  const [rules, setRules] = useState([]);
  const [newOnly, setNewOnly] = useState(false);
  const [said, setSaid] = useState('');
  const fixable = useMemo(() => {
    const preview = view.stale ? null : lintFixOf(view.doc, options);
    return preview !== null && (preview.fixes.length !== 0 || preview.error !== undefined);
  }, [view.doc, view.stale, options]);
  const stale = view.stale ? <p className="pg-round-trip" data-state="stale">These are the problems in the last good render: the JSON in the editor now does not parse or draw.</p> : null;
  if (found.tooBig) return <>{stale}<p className="pg-hint" data-state="too-big">Not checked: the doc is over the editor's {MAX_DOC_BYTES / 1_000_000} MB.</p></>;
  const skipped = Object.keys(found.skipped).length ? <p className="pg-hint" data-state="skipped">Lint and links wait: the doc does not validate; fix the validate rows first.</p> : null;
  const fix = () => {
    const done = onFix?.();
    setSaid(done?.error ? `Not fixed: ${done.error}.` : done ? `Fixed ${done.fixes.length} as lint --fix does; Undo in the editor takes it back.` : '');
  };
  const button = fixable && onFix ? <p><button type="button" title="Repair what portable-doc lint --fix repairs, as one change Undo takes back" onClick={fix}>Fix</button> {said}</p> : null;
  if (found.rows.length === 0) return <>{stale}{skipped}<p className="pg-hint" data-state="no-problems">No problems: validate, lint and the doc's own links find nothing.</p></>;
  const counts = chipsOf(found.rows);
  const only = newOnly && fresh.size ? fresh : null;
  const shown = filterRows(found.rows, { checks, rules, fresh: only });
  return (
    <>
      {stale}
      {skipped}
      {button}
      <Chips label="Filter by check" counts={counts.checks} chosen={checks} onPick={(name) => setChecks(flip(checks, name))} />
      <Chips label="Filter by rule" counts={counts.rules} chosen={rules} onPick={(name) => setRules(flip(rules, name))} />
      {fresh.size ? (
        <p className="pg-chips">
          <button type="button" aria-pressed={Boolean(only)} title="Show only the problems that were not there when this doc was opened" onClick={() => setNewOnly(!only)}>
            New only {fresh.size}
          </button>
        </p>
      ) : null}
      {groupRows(shown).map((group) => (
        <section key={group.rows[0].part} aria-label={nameOf(group)}>
          <h3>{nameOf(group)}</h3>
          <ul className="pg-outline pg-lint">
            {group.rows.map((row, index) => (
              <li key={`${index}:${row.check}:${row.path}`} data-new={fresh.has(row) ? 'true' : undefined}>
                <button type="button" className="pg-jump" title="Select its block in the JSON" onClick={() => onJump?.(row.path)}>
                  {fresh.has(row) ? <><em className="pg-new">new</em> </> : null}<strong>{row.check}</strong> <strong>{row.rule}</strong> <code className="pg-error-path">{row.path || '(the doc)'}</code> <span className="pg-error-text">{row.message}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {shown.length === 0 ? <p className="pg-hint" data-state="filtered-out">No problem has the chosen check and rule{only ? ' and is new since the doc was opened' : ''}.</p> : null}
    </>
  );
}
