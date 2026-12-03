// The Go to palette: a filter box over the editor listing every heading, block id and problem
// (goto.js builds and filters the list). Up and Down move, Enter or a click selects the block in the
// JSON through `onJump`, as the Outline and Lint panes do, Escape closes. For a doc over the
// playground's size limit the list filters on Enter, not on each key.
import { useEffect, useMemo, useRef, useState } from 'react';
import { filterGoto, gotoEntries, gotoKey, KIND_NAMES } from './goto.js';
import { lintOf } from './lint.js';
import { treeOf } from './tree.js';
import { overCap } from './share.js';

export function GotoPalette({ view, onJump, onClose }) {
  const entries = useMemo(() => {
    const doc = view.doc;
    const blocks = doc === undefined ? [] : treeOf(doc).rows;
    const problems = doc === undefined ? [] : lintOf(doc).list;
    return gotoEntries({ outline: view.outline ?? [], blocks, checks: view.checks ?? [], problems });
  }, [view.doc, view.outline, view.checks]);
  const live = !overCap(view.size?.bytes ?? 0);
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const shown = useMemo(() => filterGoto(entries, live ? typed : query), [entries, live, typed, query]);
  const back = useRef(typeof document === 'undefined' ? null : document.activeElement);
  const list = useRef(null);
  useEffect(() => list.current?.children[index]?.scrollIntoView?.({ block: 'nearest' }), [index, shown]);

  const close = () => {
    back.current?.focus?.();
    onClose();
  };
  const go = (path) => {
    onClose();
    onJump(path);
  };
  const onKeyDown = (event) => {
    if (!live && event.key === 'Enter' && typed !== query) {
      event.preventDefault();
      setQuery(typed);
      setIndex(0);
      return;
    }
    const next = gotoKey(event.key, index, shown);
    if (!next) return;
    event.preventDefault();
    if (next.close) close();
    else if (next.path !== undefined) go(next.path);
    else setIndex(next.index);
  };
  const active = shown.length ? `pg-goto-${Math.min(index, shown.length - 1)}` : undefined;
  return (
    <div className="pg-goto-back" data-state="goto" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <div className="pg-goto" role="dialog" aria-label="Go to">
        <input
          className="pg-find"
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="pg-goto-list"
          aria-activedescendant={active}
          aria-label="Go to a heading, block id or problem"
          placeholder={live ? 'Go to a heading, block id or problem' : 'Type, then Enter to filter (a big doc)'}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        {shown.length === 0 ? <p className="pg-hint" data-state="goto-none">Nothing here matches.</p> : null}
        <ul id="pg-goto-list" className="pg-outline pg-goto-list" role="listbox" ref={list}>
          {shown.map((entry, i) => (
            <li key={`${entry.kind}:${entry.path}:${i}`} id={`pg-goto-${i}`} role="option" aria-selected={i === index} onMouseDown={(event) => event.preventDefault()} onClick={() => go(entry.path)}>
              <span className="pg-goto-kind">{KIND_NAMES[entry.kind]}</span> {entry.label} <code className="pg-error-path">{entry.detail}</code>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
