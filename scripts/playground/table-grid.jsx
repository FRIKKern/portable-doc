// The Fields pane's table grid: a table block as one input per cell, with buttons to add and remove
// rows and columns, a head row toggle, an align picker and a sort button per column, Transpose and
// Drop empty rows (portable-doc table's own edits). A cell that holds more than text (marks, links)
// shows its text as a button that opens its JSON. Each edit goes to
// `onChange(path, change, what)`, the same write-back the form uses, so Undo and the checks see it.
import { useEffect, useState } from 'react';
import { actionOf, MAC } from './shortcuts.js';
import { ALIGNS, addColumn, addRow, dropEmptyRows, gridOf, removeColumn, removeRow, setAlign, setCellText, sortBy, sortsDown, toggleHead, transpose } from './table-grid.js';

const HEAD = -1;
const cellId = (r, c) => `pg-cell-${r === HEAD ? 'h' : r}-${c}`;

export function TableGrid({ block, path, onChange, onJump }) {
  const [refused, setRefused] = useState(null);
  const [focus, setFocus] = useState(null);
  const [sorted, setSorted] = useState(null);
  useEffect(() => {
    if (!focus) return;
    document.getElementById(cellId(focus.r, focus.c))?.focus();
    setFocus(null);
  }, [focus]);
  const grid = gridOf(block);
  if (grid.error) return <p className="pg-hint" data-state="no-grid">This table cannot be shown as a grid: {grid.error}.</p>;
  const edit = (change, what) => {
    const done = onChange(path, change, what);
    setRefused(done?.error ? done.error : null);
    return !done?.error;
  };
  const order = [...(grid.head ? [HEAD] : []), ...grid.rows.map((_, r) => r)];
  const cells = order.length * grid.width;
  const lastRow = order.at(-1);
  // Tab and Shift+Tab walk the cells in reading order; Enter in the last cell adds a row and goes there.
  const move = (r, c, by) => {
    const at = order.indexOf(r) * grid.width + c + by;
    if (at >= 0 && at < cells) setFocus({ r: order[Math.floor(at / grid.width)], c: at % grid.width });
  };
  const cell = (view, r, c) => {
    const what = `${r === HEAD ? 'head' : `row ${r + 1}`}, column ${c + 1}`;
    if (view && !view.plain) {
      const pointer = r === HEAD ? `${path}/head/${c}` : `${path}/rows/${r}/${c}`;
      return (
        <button id={cellId(r, c)} type="button" className="pg-link pg-cell-json" title="This cell holds more than text: open its JSON" aria-label={`${what}: ${view.text}, open its JSON`} onClick={() => onJump?.(pointer)}>
          {view.text === '' ? '…' : view.text}
        </button>
      );
    }
    const shown = view ? view.text : '';
    const commit = (e) => {
      if (e.target.value === shown || e.target.value === e.target.dataset.sent) return true;
      e.target.dataset.sent = e.target.value;
      return edit((b) => setCellText(b, r, c, e.target.value), what);
    };
    return (
      <input
        key={shown}
        id={cellId(r, c)}
        className="pg-find pg-cell"
        aria-label={what}
        defaultValue={shown}
        style={{ textAlign: grid.aligns[c] }}
        onBlur={commit}
        onKeyDown={(e) => {
          const action = actionOf('table', e, MAC);
          if (action === 'next-cell' || action === 'previous-cell') {
            const back = action === 'previous-cell';
            const last = back ? order.indexOf(r) === 0 && c === 0 : r === lastRow && c === grid.width - 1;
            if (last) return;
            e.preventDefault();
            commit(e);
            move(r, c, back ? -1 : 1);
          } else if (action === 'commit') {
            e.preventDefault();
            if (!commit(e)) return;
            if (r === lastRow && c === grid.width - 1 && edit((b) => addRow(b, grid.rows.length - 1), 'the new row')) setFocus({ r: grid.rows.length, c: 0 });
          }
        }}
      />
    );
  };
  const columns = Array.from({ length: grid.width }, (_, c) => c);
  return (
    <div className="pg-grid" data-state="table-grid">
      <label>
        <input type="checkbox" checked={grid.head !== null} onChange={() => edit(toggleHead, 'the head row')} /> Head row
      </label>{' '}
      <button type="button" data-state="grid-transpose" title="Swap rows and columns, as portable-doc table transpose does" onClick={() => edit(transpose, 'transposing') && setSorted(null)}>Transpose</button>{' '}
      <button type="button" data-state="grid-drop-empty" title="Remove the body rows with no words, as portable-doc table drop-empty-rows does" onClick={() => edit(dropEmptyRows, 'dropping empty rows')}>Drop empty rows</button>
      {refused ? <span className="pg-banner pg-bad" role="alert" data-state="grid-refused">{refused}</span> : null}
      <table className="pg-grid-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col">
                <select aria-label={`Align column ${c + 1}`} value={grid.aligns[c]} onChange={(e) => edit((b) => setAlign(b, c, e.target.value), `align of column ${c + 1}`)}>
                  {ALIGNS.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
                <button
                  type="button"
                  data-state="grid-sort"
                  title={`Sort the rows by this column, ${sortsDown(sorted, c) ? 'largest' : 'smallest'} first; click again to turn it round`}
                  aria-label={`Sort by column ${c + 1}, ${sortsDown(sorted, c) ? 'descending' : 'ascending'}`}
                  onClick={() => {
                    const desc = sortsDown(sorted, c);
                    if (edit((b) => sortBy(b, c, desc), `sorting by column ${c + 1}`)) setSorted({ c, desc });
                  }}
                >
                  {sorted?.c === c ? (sorted.desc ? '↓' : '↑') : '⇅'}
                </button>
                <button type="button" title="Add a column to the right" aria-label={`Add a column right of column ${c + 1}`} onClick={() => edit((b) => addColumn(b, c), 'the new column')}>+</button>
                <button type="button" title="Remove this column" aria-label={`Remove column ${c + 1}`} disabled={grid.width === 1} onClick={() => edit((b) => removeColumn(b, c), `removing column ${c + 1}`)}>−</button>
              </th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {grid.head ? (
            <tr className="pg-grid-head">
              {columns.map((c) => <td key={c}>{cell(grid.head[c], HEAD, c)}</td>)}
              <td>
                <button type="button" title="Add a row below" aria-label="Add a row below the head row" onClick={() => edit((b) => addRow(b, -1), 'the new row')}>+</button>
              </td>
            </tr>
          ) : null}
          {grid.rows.map((row, r) => (
            <tr key={r}>
              {columns.map((c) => <td key={c}>{cell(row[c], r, c)}</td>)}
              <td>
                <button type="button" title="Add a row below" aria-label={`Add a row below row ${r + 1}`} onClick={() => edit((b) => addRow(b, r), 'the new row')}>+</button>
                <button type="button" title="Remove this row" aria-label={`Remove row ${r + 1}`} onClick={() => edit((b) => removeRow(b, r), `removing row ${r + 1}`)}>−</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {grid.rows.length === 0 ? <button type="button" onClick={() => edit((b) => addRow(b, -1), 'the new row')}>Add a row</button> : null}
    </div>
  );
}
