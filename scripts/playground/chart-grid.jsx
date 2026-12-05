// The Fields pane's chart grid: a chart's kind and axis bounds as fields and its data as a grid like
// the table grid's, a column per series (its name in the head), a row per point (its x label first).
// A value that is not a number is marked on its cell and not written. Each edit goes to
// `onChange(path, change, what)` as the table grid's do: one Undo step, and the preview redraws.
import { useState } from 'react';
import { actionOf, MAC } from './shortcuts.js';
import { KINDS, addRow, addSeries, chartGridOf, removeRow, removeSeries, setAxis, setKind, setRowLabel, setSeriesLabel, setValue } from './chart-grid.js';

const LABEL = -1; // the column of x labels, and the row of series names

export function ChartGrid({ block, path, onChange }) {
  const [refused, setRefused] = useState(null);
  const [bad, setBad] = useState({});
  const grid = chartGridOf(block);
  if (grid.error) return <p className="pg-hint" data-state="no-chart-grid">This chart cannot be shown as a grid: {grid.error}.</p>;
  const edit = (change, what, id) => {
    const error = onChange(path, change, what)?.error ?? null;
    if (id) setBad(({ [id]: _old, ...rest }) => (error ? { ...rest, [id]: error } : rest));
    else setRefused(error);
    return !error;
  };
  const columns = [LABEL, ...grid.series.map((_, s) => s)];
  // A cell commits when left or on Enter; a value that is not a number stays typed, marked, unwritten.
  const cell = (r, c) => {
    const id = `pg-chart-${r}-${c}`;
    const name = c === LABEL ? 'x label' : `series ${c + 1}`;
    const what = r === LABEL ? `name of ${name}` : `${name}, row ${r + 1}`;
    const shown = r === LABEL ? grid.series[c].label : c === LABEL ? grid.labels[r] : grid.series[c].cells[r];
    const change = (text) => (r === LABEL ? (b) => setSeriesLabel(b, c, text) : c === LABEL ? (b) => setRowLabel(b, r, text) : (b) => setValue(b, c, r, text));
    const commit = (e) => (e.target.value === shown ? setBad(({ [id]: _old, ...rest }) => rest) : edit(change(e.target.value), what, id));
    return (
      <>
        <input
          key={shown}
          id={id}
          className="pg-find pg-cell"
          aria-label={what}
          aria-invalid={bad[id] ? 'true' : undefined}
          aria-describedby={bad[id] ? `${id}-bad` : undefined}
          defaultValue={shown}
          onBlur={commit}
          onKeyDown={(e) => {
            if (actionOf('table', e, MAC) !== 'commit') return;
            e.preventDefault();
            commit(e);
          }}
        />
        {bad[id] ? <span id={`${id}-bad`} className="pg-banner pg-bad" role="alert" data-state="chart-cell-bad">{bad[id]}</span> : null}
      </>
    );
  };
  const setBound = (key, e) => e.target.value !== grid.axes[key] && edit((b) => setAxis(b, key, e.target.value), `axis ${key}`);
  const bound = (key) => (
    <label>
      Axis {key} <input key={grid.axes[key]} className="pg-find" data-state={`chart-${key}`} defaultValue={grid.axes[key]} onBlur={(e) => setBound(key, e)} onKeyDown={(e) => actionOf('fields', e, MAC) === 'commit' && setBound(key, e)} />
    </label>
  );
  return (
    <div className="pg-grid" data-state="chart-grid">
      <label>
        Kind <select data-state="chart-kind" value={grid.kind} onChange={(e) => edit((b) => setKind(b, e.target.value), 'the kind')}>
          {[...new Set([...KINDS, grid.kind])].map((k) => <option key={k} value={k} disabled={!KINDS.includes(k)}>{k}</option>)}
        </select>
      </label>{' '}
      {bound('min')} {bound('max')}
      {refused ? <span className="pg-banner pg-bad" role="alert" data-state="chart-refused">{refused}</span> : null}
      <table className="pg-grid-table" aria-label="Chart data: a column per series, a row per point">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c === LABEL ? 'x label' : (
                  <>
                    {cell(LABEL, c)}
                    <button type="button" aria-label={`Remove series ${c + 1}`} title="Remove this series" onClick={() => edit((b) => removeSeries(b, c), `removing series ${c + 1}`)}>−</button>
                  </>
                )}
                <button type="button" aria-label={c === LABEL ? 'Add a series first' : `Add a series right of series ${c + 1}`} title="Add a series" onClick={() => edit((b) => addSeries(b, c), 'the new series')}>+</button>
              </th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {grid.labels.map((_, r) => (
            <tr key={r}>
              {columns.map((c) => <td key={c}>{cell(r, c)}</td>)}
              <td>
                <button type="button" aria-label={`Add a row below row ${r + 1}`} title="Add a row below" onClick={() => edit((b) => addRow(b, r), 'the new row')}>+</button>
                <button type="button" aria-label={`Remove row ${r + 1}`} title="Remove this row" onClick={() => edit((b) => removeRow(b, r), `removing row ${r + 1}`)}>−</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {grid.rows === 0 ? <button type="button" onClick={() => edit((b) => addRow(b, -1), 'the new row')}>Add a row</button> : null}
    </div>
  );
}
