// The Go to palette over the editor: a filter box and the entries goto.js lists. Typing filters on
// each keystroke for a doc under the playground's size limit; past it, Enter filters first.
// Up and Down move, Enter picks (onPick gets the block path), Escape or a click outside closes.
import { useEffect, useMemo, useState } from 'react';
import { filterEntries, MAX_ENTRIES, paletteKey } from './goto.js';

export function GotoPalette({ entries, live, onPick, onClose }) {
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const shown = useMemo(() => filterEntries(entries, live ? typed : query).slice(0, MAX_ENTRIES), [entries, live, typed, query]);
  useEffect(() => document.getElementById(`pg-goto-${index}`)?.scrollIntoView({ block: 'nearest' }), [index]);
  const onKeyDown = (event) => {
    if (event.key === 'Enter' && !live && typed !== query) {
      event.preventDefault();
      setQuery(typed);
      setIndex(0);
      return;
    }
    const next = paletteKey(shown, index, event.key);
    if (!next) return;
    event.preventDefault();
    if (next.path !== undefined) onPick(next.path);
    else if (next.close) onClose();
    else setIndex(next.index);
  };
  return (
    <div className="pg-goto-back" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="pg-goto" role="dialog" aria-modal="true" aria-label="Go to">
        <input
          className="pg-find"
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="pg-goto-list"
          aria-activedescendant={shown[index] ? `pg-goto-${index}` : undefined}
          aria-label="Go to a heading, block id or problem"
          placeholder={live ? 'Go to a heading, id or problem' : 'Go to: type, then Enter to filter (a big doc)'}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        {shown.length === 0 ? <p className="pg-hint" data-state="goto-none">Nothing matches.</p> : null}
        <ul id="pg-goto-list" className="pg-outline pg-goto-list" role="listbox" aria-label="Go to">
          {shown.map((entry, i) => (
            <li key={`${entry.kind}:${entry.path}:${i}`} id={`pg-goto-${i}`} role="option" aria-selected={i === index} onMouseDown={(event) => event.preventDefault()} onClick={() => onPick(entry.path)}>
              <span className="pg-goto-kind">{entry.kind}</span> {entry.label} <code className="pg-error-path">{entry.detail}</code>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
