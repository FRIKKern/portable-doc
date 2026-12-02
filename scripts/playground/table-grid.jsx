// The playground's table grid in the Fields pane: one box per cell, typed into in place, with row,
// column, head row and align controls. Tab and Shift+Tab move between cells; Enter in the last cell
// adds a row. A cell with marks or links shows its text and opens its JSON on a click. Each edit is the
// function from the table to its next JSON (table-grid.js), handed to `onChange(edit, label)`, the
// Fields pane's own edit, which runs it on the table as the JSON holds it then.
import { useEffect, useRef, useState } from 'react';
import { ALIGNS, HEAD, addColumn, addRow, gridOf, removeColumn, removeRow, setAlign, setCell, setHeadRow } from './table-grid.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

export function TableGrid({ block, path, onChange, onJump }) {
  const [refused, setRefused] = useState(null);
  const [focus, setFocus] = useState(null);
  const box = useRef(null);
  useEffect(() => {
    if (focus === null) return;
    box.current?.querySelector(`[data-cell="${focus}"]`)?.focus();
    setFocus(null);
  });
  const grid = gridOf(block);
  if (!grid) return null;
  const apply = (edit, label) => {
    const done = onChange(edit, label);
    setRefused(done?.error ?? null);
    return !done?.error;
  };
  const last = grid.rows.length - 1;
  const pointerOf = (r, c) => (r === HEAD ? `${path}/head/${c}` : `${path}/rows/${r}${isMap(block.rows[r]) ? '/cells' : ''}/${c}`);
  const move = (from, step) => {
    const cells = [...(box.current?.querySelectorAll('[data-cell]') ?? [])];
    cells[cells.indexOf(from) + step]?.focus();
  };
  const cellBox = (cell, r, c) => {
    const id = `${r}:${c}`;
    const label = `${r === HEAD ? 'Head' : `Row ${r + 1}`}, column ${c + 1}`;
    const keys = (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        move(e.currentTarget, e.shiftKey ? -1 : 1);
      }
    };
    if (!cell.plain) {
      return (
        <button type="button" className="pg-jump" data-cell={id} aria-label={`${label}: has marks or links, open its JSON`} title="Has marks or links: open its JSON" onClick={() => onJump?.(pointerOf(r, c))} onKeyDown={keys}>
          {cell.text === '' ? '(empty)' : cell.text} ✎
        </button>
      );
    }
    // Written once: a box whose value went in is not written again by the blur that follows.
    const commit = (e) => {
      const value = e.target.value;
      if (value === cell.text || e.target.dataset.done === value) return;
      e.target.dataset.done = value;
      apply((b) => setCell(b, r, c, value), 'the cell');
    };
    return (
      <input
        key={`${id}:${cell.text}`}
        className="pg-find"
        data-cell={id}
        aria-label={label}
        defaultValue={cell.text}
        onBlur={commit}
        onKeyDown={(e) => {
          keys(e);
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (r !== last || c !== grid.width - 1) return commit(e);
          const value = e.target.value;
          e.target.dataset.done = value;
          const edit = (b) => addRow(value === cell.text ? b : setCell(b, r, c, value), last + 1);
          if (apply(edit, 'the new row')) setFocus(`${last + 1}:0`);
        }}
      />
    );
  };
  const rowTools = (r) => (
    <td>
      <button type="button" aria-label={`Add a row below ${r === HEAD ? 'the head' : `row ${r + 1}`}`} title="Add a row below" onClick={() => apply((b) => addRow(b, r === HEAD ? 0 : r + 1), 'the new row')}>+ row</button>{' '}
      {r === HEAD ? null : <button type="button" aria-label={`Remove row ${r + 1}`} title="Remove this row" onClick={() => apply((b) => removeRow(b, r), 'removing the row')}>− row</button>}
    </td>
  );
  return (
    <div className="pg-grid" ref={box} data-state="table-grid">
      <div className="pg-grid-bar">
        <label>
          <input type="checkbox" checked={grid.head !== null} onChange={(e) => {
            const on = e.target.checked;
            apply((b) => setHeadRow(b, on), 'the head row');
          }} /> Head row
        </label>
        <button type="button" onClick={() => apply((b) => addRow(b, gridOf(b)?.rows.length ?? 0), 'the new row')}>Add row</button>
        <button type="button" onClick={() => apply((b) => addColumn(b, gridOf(b)?.width ?? 0), 'the new column')}>Add column</button>
      </div>
      <table aria-label="Table cells">
        <thead>
          <tr>
            {grid.align.map((align, c) => (
              <th key={c} scope="col">
                <select aria-label={`Column ${c + 1} align`} value={align} onChange={(e) => {
                  const to = e.target.value;
                  apply((b) => setAlign(b, c, to), 'the align');
                }}>
                  {ALIGNS.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>{' '}
                <button type="button" aria-label={`Add a column right of column ${c + 1}`} title="Add a column to the right" onClick={() => apply((b) => addColumn(b, c + 1), 'the new column')}>+</button>
                <button type="button" aria-label={`Remove column ${c + 1}`} title="Remove this column" disabled={grid.width < 2} onClick={() => apply((b) => removeColumn(b, c), 'removing the column')}>−</button>
              </th>
            ))}
            <th />
          </tr>
          {grid.head ? (
            <tr className="pg-head">
              {grid.head.map((cell, c) => <td key={c}>{cellBox(cell, HEAD, c)}</td>)}
              {rowTools(HEAD)}
            </tr>
          ) : null}
        </thead>
        <tbody>
          {grid.rows.map((cells, r) => (
            <tr key={r}>
              {cells.map((cell, c) => <td key={c}>{cellBox(cell, r, c)}</td>)}
              {rowTools(r)}
            </tr>
          ))}
        </tbody>
      </table>
      {refused ? <span className="pg-banner pg-bad" role="alert" data-state="grid-refused">{refused}</span> : null}
    </div>
  );
}
