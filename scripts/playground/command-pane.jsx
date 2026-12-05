// The command palette (Ctrl+Shift+P, Cmd+Shift+P on a Mac): every action of the actions table by name,
// with where it lives and its keys, filtered as the viewer types (actions.js ranks them, the ones run
// last first). Up and Down move, Enter runs the picked action and closes, Escape closes; as Go to does.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ACTIONS, actionAt, keysOfAction, rankActions } from './actions.js';
import { stepIndex } from './goto.js';
import { actionOf, MAC } from './shortcuts.js';

export function CommandPalette({ actions = ACTIONS, recent = [], onRun, onClose }) {
  const box = useRef(null);
  const listed = useRef(null);
  const [typed, setTyped] = useState('');
  const [index, setIndex] = useState(0);
  const shown = useMemo(() => rankActions(actions, typed, recent), [actions, typed, recent]);
  useEffect(() => {
    const dialog = box.current;
    if (dialog?.showModal) dialog.showModal();
    else dialog?.setAttribute('open', '');
  }, []);
  useEffect(() => listed.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }), [index, shown]);
  const close = () => (box.current?.open && box.current.close ? box.current.close() : onClose());
  const pick = (at) => {
    const id = actionAt(shown, at);
    if (id === null) return;
    close();
    onRun(id);
  };
  const onKey = (event) => {
    const action = actionOf('commands', event, MAC);
    if (!action) return;
    event.preventDefault();
    if (action === 'close') return close();
    if (action === 'up' || action === 'down') return setIndex(stepIndex(index, action === 'up' ? -1 : 1, shown.length));
    pick(index);
  };
  return (
    <dialog ref={box} className="pg-shortcuts pg-goto" aria-modal="true" aria-label="Commands" data-state="commands" onClose={onClose} onKeyDown={onKey}>
      <input
        type="search"
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls="pg-commands-list"
        aria-activedescendant={shown.length ? `pg-command-${index}` : undefined}
        aria-label="Run an action by name"
        placeholder="Action, such as download markdown"
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setIndex(0);
        }}
      />
      <p className="pg-hint" role="status" data-state="command-count">{shown.length === 0 ? 'No action holds these words.' : `${shown.length} of ${actions.length} actions`}</p>
      <ul id="pg-commands-list" role="listbox" aria-label="Actions" className="pg-outline" ref={listed}>
        {shown.map((row, at) => (
          <li key={row.id} id={`pg-command-${at}`} role="option" aria-selected={at === index} className={at === index ? 'pg-selected' : undefined} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(at)}>
            <strong>{row.name}</strong> <span className="pg-hint">{row.where}</span>
            {row.shortcut ? <> <kbd>{keysOfAction(row, MAC)}</kbd></> : null}
          </li>
        ))}
      </ul>
    </dialog>
  );
}
