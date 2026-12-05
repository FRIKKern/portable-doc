// The playground's Fields pane: the fields of the block last selected (in the Blocks tab, the
// Outline, Find or a check), one input each, so a person changes a block without its JSON. A change
// goes to `onSet(path, key, value)`, which writes the block back and returns { error } when refused.
// A table also gets a grid of its cells, and a chart one of its series and points, written back whole
// through `onChange(path, change, what)`.
import { useState } from 'react';
import { blockAt, fieldsOf, shownOf, valueOf } from './block-form.js';
import { ChartGrid } from './chart-grid.jsx';
import { TableGrid } from './table-grid.jsx';
import { actionOf, MAC } from './shortcuts.js';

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
        if (actionOf('fields', e, MAC) === 'commit') commit(e);
      }}
    />
  );
}

export function BlockForm({ doc, path, onSet, onChange, onJump }) {
  const [refused, setRefused] = useState(null);
  const block = blockAt(doc, path);
  if (!block) return <p className="pg-hint" data-state="no-block">Pick a block in the Blocks tab, the Outline or Find to edit its fields here.</p>;
  const fields = fieldsOf(block);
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
      {block.type === 'table' && onChange ? <TableGrid block={block} path={path} onChange={onChange} onJump={onJump} /> : null}
      {block.type === 'chart' && onChange ? <ChartGrid block={block} path={path} onChange={onChange} /> : null}
      {fields.length === 0 ? <p className="pg-hint" data-state="no-fields">This block type has no fields to edit here.</p> : null}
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
