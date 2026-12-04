// The Recent list under the toolbar: the docs recent.js keeps in this browser, newest first, each
// with its title, when it was last worked on and its first words. Picking one hands its id to
// `onOpen`, its Remove button to `onRemove`; Clear all calls `onClear`. A store that refuses
// (`recent` null) or holds nothing shows no list, only `note` when there is one.
import { draftAge } from './draft.js';

export function RecentPane({ recent, note = '', onOpen, onRemove, onClear }) {
  const hint = note ? <p className="pg-hint" data-state="recent-note">{note}</p> : null;
  if (!recent?.[0]) return hint;
  const now = Date.now();
  return (
    <details className="pg-recent" data-state="recent">
      <summary>Recent docs ({recent.length})</summary>
      {hint}
      <ul className="pg-outline" aria-label="Recent docs">
        {recent.map((entry) => (
          <li key={entry.id} data-state="recent-doc">
            <button type="button" className="pg-show" title={entry.path ? `Reopen ${entry.path} from its open folder` : 'Put this doc back in the editor; Undo takes it back'} onClick={() => onOpen(entry.id)}>{entry.title}</button>{' '}
            <span className="pg-hint">{[draftAge(entry.at, now), entry.path, entry.excerpt].filter(Boolean).join(' · ')}</span>{' '}
            <button type="button" aria-label={`Remove ${entry.title} from Recent docs`} onClick={() => onRemove(entry.id)}>Remove</button>
          </li>
        ))}
      </ul>
      <button type="button" title="Forget every recent doc this browser keeps" onClick={onClear}>Clear all</button>
    </details>
  );
}
