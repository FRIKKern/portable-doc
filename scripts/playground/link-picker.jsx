// The link picker: a search box, started with the selected words, over what link-picker.js ranks. Up and Down
// move, Enter links the words to the pick, Escape closes changing nothing; the focus goes back where it was.
import { useEffect, useMemo, useRef, useState } from 'react';
import { rankTargets } from './link-picker.js';
import { stepIndex } from './goto.js';
import { actionOf, MAC } from './shortcuts.js';

export function LinkPicker({ targets, words, onPick, onClose }) {
  const box = useRef(null);
  const listed = useRef(null);
  const [typed, setTyped] = useState(words ?? '');
  const [index, setIndex] = useState(0);
  const shown = useMemo(() => rankTargets(targets, typed), [targets, typed]);
  useEffect(() => {
    const back = document.activeElement;
    const dialog = box.current;
    if (dialog?.showModal) dialog.showModal();
    else dialog?.setAttribute('open', '');
    return () => back?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => listed.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }), [index, shown]);
  const close = () => (box.current?.open && box.current.close ? box.current.close() : onClose());
  const pick = (at) => {
    if (!shown[at]) return;
    close();
    onPick(shown[at].href);
  };
  const onKey = (event) => {
    const action = actionOf('link', event, MAC);
    if (!action) return;
    event.preventDefault();
    if (action === 'close') return close();
    if (action === 'up' || action === 'down') return setIndex(stepIndex(index, action === 'up' ? -1 : 1, shown.length));
    pick(index);
  };
  return (
    <dialog ref={box} className="pg-shortcuts pg-goto" aria-modal="true" aria-label={`Link “${words}” to`} data-state="link-picker" onClose={onClose} onKeyDown={onKey}>
      <input type="search" autoFocus role="combobox" aria-expanded="true" aria-controls="pg-link-list" aria-activedescendant={shown.length ? `pg-link-${index}` : undefined}
        aria-label="Heading, doc or https address to link to" placeholder="Heading, doc or https:// address" value={typed} onChange={(event) => { setTyped(event.target.value); setIndex(0); }} />
      {shown.length === 0 ? <p className="pg-hint" data-state="no-picks">Nothing matches. Type a heading, a doc or an https:// address.</p> : null}
      <ul id="pg-link-list" role="listbox" aria-label="Link targets" className="pg-outline" ref={listed}>
        {shown.map((pickable, at) => (
          <li key={`${pickable.href}:${at}`} id={`pg-link-${at}`} role="option" aria-selected={at === index} className={at === index ? 'pg-selected' : undefined} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(at)}>
            <strong>{pickable.kind}</strong> {pickable.label} <code className="pg-error-path">{pickable.detail}</code>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
