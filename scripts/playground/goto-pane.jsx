// The Go to palette: a filter box over the editor listing every heading, block id and Check-tab problem
// (goto.js builds and filters the list). Up and Down move, Enter selects the block as the Outline and
// the Check tab do and closes, Escape closes. Past the editor's cap the list filters on Enter, not on each key.
import { useEffect, useMemo, useRef, useState } from 'react';
import { checkTabOf } from './check.js';
import { filterEntries, filtersLive, gotoEntries, pathOf, stepIndex } from './goto.js';
import { actionOf, MAC } from './shortcuts.js';
import { treeOf } from './tree.js';

export function GotoPalette({ view, lintOptions, onJump, onClose }) {
  const box = useRef(null);
  const listed = useRef(null);
  const [typed, setTyped] = useState('');
  const [applied, setApplied] = useState('');
  const [index, setIndex] = useState(0);
  const live = useMemo(() => filtersLive(view.doc), [view.doc]);
  const entries = useMemo(
    () => gotoEntries({ outline: view.outline ?? [], tree: treeOf(view.doc ?? []), rows: checkTabOf(view.doc, undefined, lintOptions).rows }),
    [view.doc, view.outline, lintOptions],
  );
  const shown = useMemo(() => filterEntries(entries.list, live ? typed : applied), [entries, live, typed, applied]);
  useEffect(() => {
    const dialog = box.current;
    if (dialog?.showModal) dialog.showModal();
    else dialog?.setAttribute('open', '');
  }, []);
  useEffect(() => listed.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }), [index, shown]);
  const close = () => (box.current?.open && box.current.close ? box.current.close() : onClose());
  const pick = (at) => {
    const path = pathOf(shown, at);
    if (path === null) return;
    close();
    onJump(path);
  };
  const onKey = (event) => {
    const action = actionOf('goto', event, MAC);
    if (!action) return;
    event.preventDefault();
    if (action === 'close') return close();
    if (action === 'up' || action === 'down') return setIndex(stepIndex(index, action === 'up' ? -1 : 1, shown.length));
    if (!live && typed !== applied) {
      setApplied(typed);
      return setIndex(0);
    }
    pick(index);
  };
  return (
    <dialog ref={box} className="pg-shortcuts pg-goto" aria-modal="true" aria-label="Go to" data-state="goto" onClose={onClose} onKeyDown={onKey}>
      <input
        type="search"
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls="pg-goto-list"
        aria-activedescendant={shown.length ? `pg-goto-${index}` : undefined}
        aria-label="Go to a heading, block id or problem"
        placeholder={live ? 'Heading, #id or problem' : 'Heading, #id or problem, then Enter'}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setIndex(0);
        }}
      />
      {shown.length === 0 ? <p className="pg-hint" data-state="no-entries">{entries.list.length === 0 ? 'Nothing to go to: no headings, block ids or problems.' : 'Nothing listed holds these words.'}</p> : null}
      <ul id="pg-goto-list" role="listbox" className="pg-outline" ref={listed}>
        {shown.map((entry, at) => (
          <li key={`${entry.kind}:${entry.path}:${at}`} id={`pg-goto-${at}`} role="option" aria-selected={at === index} className={at === index ? 'pg-selected' : undefined} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(at)}>
            <strong>{entry.kind}</strong> {entry.label} <code className="pg-error-path">{entry.detail}</code>
          </li>
        ))}
        {entries.more > 0 ? <li className="pg-errors-more">{entries.more} more, not listed</li> : null}
      </ul>
    </dialog>
  );
}
