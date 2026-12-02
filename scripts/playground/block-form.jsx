// The playground's Fields pane: the fields of the block last selected (in the Blocks tab, the
// Outline, Find or a check), one input each, so a person changes a block without its JSON. A change
// goes to `onSet(path, key, value)`, which writes the block back and returns { error } when refused.
// A table's head and rows are edited in a grid (table-grid.jsx) through `onEdit(path, edit, what)`.
import { useState } from 'react';
import { blockAt, fieldsOf, shownOf, valueOf } from './block-form.js';
import { gridOf } from './table-grid.js';
import { TableGrid } from './table-grid.jsx';

function Input({ field, id, onValue }) {
  const { kind, value } = field;
  if (kind === 'checkbox') return <input id={id} type="checkbox" checked={value === true} onChange={(e) => onValue(e.target.checked)} />;
  if (kind === 'select') {
    return (
      <select id={id} value={value === undefined ? '' : String(field.options.indexOf(value))} onChange={(e) => onValue(e.target.value)}>
        <option value="">(not set)</option>
        {field.options.map((option, index) => <option key={index} value={String(index)}>{String(option)}</option>)}
      </select>
    );
  }
  // Text and numbers are written back when the box is left or Enter is pressed, not on each key.
  const shown = value === undefined ? '' : String(value);
  const commit = (e) => {
    if (e.target.value !== shown) onValue(e.target.value);
  };
  return (
    <input
      key={shown}
      id={id}
      className="pg-find"
      type={kind === 'number' ? 'number' : 'text'}
      defaultValue={shown}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit(e);
      }}
    />
  );
}

export function BlockForm({ doc, path, onSet, onEdit, onJump }) {
  const [refused, setRefused] = useState(null);
  const block = blockAt(doc, path);
  if (!block) return <p className="pg-hint" data-state="no-block">Pick a block in the Blocks tab, the Outline or Find to edit its fields here.</p>;
  const gridded = block.type === 'table' && onEdit !== undefined;
  const inGrid = gridded && !gridOf(block).why ? new Set(['head', 'rows']) : new Set();
  const fields = fieldsOf(block).filter((field) => !inGrid.has(field.key));
  const set = (field, input) => {
    const done = onSet(path, field.key, valueOf(field, input));
    setRefused(done?.error ? { path, key: field.key, text: done.error } : null);
  };
  return (
    <>
      <p className="pg-hint">
        <strong>{block.type}</strong> <code className="pg-error-path">{path}</code>
        {typeof block.id === 'string' && block.id !== '' ? <> id <code>{block.id}</code></> : null}
      </p>
      {gridded ? <TableGrid key={path} block={block} path={path} onEdit={onEdit} onJump={onJump} /> : null}
      {fields.length === 0 && !gridded ? <p className="pg-hint" data-state="no-fields">This block type has no fields to edit here.</p> : null}
      <ul className="pg-outline pg-fields" aria-label="Block fields">
        {fields.map((field) => {
          const id = `pg-field-${field.key}`;
          return (
            <li key={`${path}:${field.key}`}>
              <label htmlFor={field.kind === 'read-only' ? undefined : id}><code>{field.key}</code></label>{' '}
              {field.kind === 'read-only' ? <span id={id} className="pg-error-text">{shownOf(field.value)}, edit it in the JSON</span> : <Input field={field} id={id} onValue={(input) => set(field, input)} />}
              {refused && refused.path === path && refused.key === field.key ? <span className="pg-banner pg-bad" role="alert" data-state="field-refused">{refused.text}</span> : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
