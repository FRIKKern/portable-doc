// The Fields pane's grid for a table block: one box per cell, row and column buttons, the head row
// and each column's align. Each change is `onEdit(path, edit, what)`, the block rewritten as the form
// does it, so Undo, the Changes tab and the checks see it. A cell with marks or links shows its text
// and opens its JSON on a click. Tab and Shift+Tab move between cells; Enter in the last adds a row.
import { useEffect, useRef, useState } from 'react';
import { ALIGNS, addColumn, addRow, gridOf, removeColumn, removeRow, setAlign, setCell, setHeadRow } from './table-grid.js';

export function TableGrid({ block, path, onEdit, onJump }) {
  const [refused, setRefused] = useState(null);
  const [focusAt, setFocusAt] = useState(null);
  const box = useRef(null);
  const grid = gridOf(block);
  useEffect(() => {
    if (!focusAt || !box.current) return;
    box.current.querySelector(`[data-cell="${focusAt}"]`)?.focus();
    setFocusAt(null);
  }, [focusAt]);
  if (grid.why) return <p className="pg-hint" data-state="no-grid">The grid cannot show this table: {grid.why}. Edit it in the JSON.</p>;
  const edit = (fn, what) => {
    const done = onEdit(path, fn, what);
    setRefused(done?.error ?? null);
    return !done?.error;
  };
  const lines = [...(grid.head ? [{ row: -1, cells: grid.head }] : []), ...grid.rows.map((cells, row) => ({ row, cells }))];
  const commit = (row, col, value, shown) => {
    if (value !== shown) edit((b) => setCell(b, row, col, value), 'the cell');
  };
  const keyDown = (e, row, col, shown) => {
    const cells = [...box.current.querySelectorAll('[data-cell]')];
    const at = cells.indexOf(e.currentTarget);
    if (e.key === 'Tab') {
      const to = cells[at + (e.shiftKey ? -1 : 1)];
      if (!to) return;
      e.preventDefault();
      to.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const value = e.currentTarget.value;
      if (at !== cells.length - 1) return commit(row, col, value, shown);
      if (edit((b) => addRow(value === shown ? b : setCell(b, row, col, value), row), 'the new row')) setFocusAt(`${row + 1}:0`);
    }
  };
  return (
    <div ref={box} className="pg-grid" data-state="table-grid">
      <table aria-label="Table cells">
        <thead>
          <tr>
            <td>
              <label>
                <input type="checkbox" checked={grid.head !== null} onChange={(e) => edit((b) => setHeadRow(b, e.target.checked), 'the head row')} /> head row
              </label>
            </td>
            {grid.align.map((align, col) => (
              <td key={col}>
                <select aria-label={`Column ${col + 1} align`} value={align} onChange={(e) => edit((b) => setAlign(b, col, e.target.value), 'the align')}>
                  {ALIGNS.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
                <button type="button" aria-label={`Add a column right of column ${col + 1}`} onClick={() => edit((b) => addColumn(b, col), 'the new column')}>+</button>
                <button type="button" aria-label={`Remove column ${col + 1}`} onClick={() => edit((b) => removeColumn(b, col), 'removing the column')}>−</button>
              </td>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map(({ row, cells }) => (
            <tr key={row} data-head={row === -1 ? 'true' : undefined}>
              <td>
                {row === -1 ? <strong>head</strong> : <>
                  <button type="button" aria-label={`Add a row below row ${row + 1}`} onClick={() => edit((b) => addRow(b, row), 'the new row')}>+</button>
                  <button type="button" aria-label={`Remove row ${row + 1}`} onClick={() => edit((b) => removeRow(b, row), 'removing the row')}>−</button>
                </>}
              </td>
              {cells.map((cell, col) => (
                <td key={col}>
                  {cell.plain ? (
                    <input
                      key={cell.text}
                      className="pg-find"
                      data-cell={`${row}:${col}`}
                      aria-label={`${row === -1 ? 'Head' : `Row ${row + 1}`}, column ${col + 1}`}
                      style={{ textAlign: grid.align[col] }}
                      defaultValue={cell.text}
                      onBlur={(e) => e.target.isConnected && commit(row, col, e.target.value, cell.text)}
                      onKeyDown={(e) => keyDown(e, row, col, cell.text)}
                    />
                  ) : (
                    <button type="button" className="pg-jump" data-cell={`${row}:${col}`} title="Has marks or links: open its JSON" onClick={() => onJump?.(`${path}/${row === -1 ? 'head' : `rows/${row}`}/${col}`)}>
                      {cell.text || '(empty)'} ✎
                    </button>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {grid.width === 0 ? <button type="button" onClick={() => edit((b) => addColumn(b, -1), 'the new column')}>Add a column</button> : null}
      {grid.width > 0 && !grid.rows.length ? <button type="button" onClick={() => edit((b) => addRow(b, -1), 'the new row')}>Add a row</button> : null}
      {refused ? <span className="pg-banner pg-bad" role="alert" data-state="grid-refused">{refused}</span> : null}
    </div>
  );
}
