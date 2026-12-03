// The Versions pane: the snapshots versions.js keeps for docs with this doc's title, newest first,
// each with its time, words and the change in blocks; Compare and Restore hand its place in the list
// to `onCompare` and `onRestore`. A store that refuses shows only its note.
import { draftAge } from './draft.js';
import { versionRows } from './versions.js';

const WHY = { download: 'downloaded', share: 'shared', edits: 'after edits' };

export function VersionsPane({ versions, title, onCompare, onRestore }) {
  if (versions.note) return <p className="pg-hint" data-state="versions-off">{versions.note}</p>;
  const rows = versionRows(versions.list, title);
  if (rows.length === 0) return <p className="pg-hint" data-state="no-versions">No versions yet: a download, a share link or ten minutes of edits keeps one.</p>;
  const now = Date.now();
  return (
    <ul className="pg-outline pg-versions" aria-label="Versions">
      {rows.map((row) => (
        <li key={row.index} data-state="version">
          {draftAge(row.at, now)}, {WHY[row.why] ?? row.why} · {row.words} {row.words === 1 ? 'word' : 'words'} · {row.change}{' '}
          <button type="button" title="Show what differs in the Changes tab" onClick={() => onCompare(row.index)}>Compare</button>{' '}
          <button type="button" title="Put this version in the editor; Undo takes it back" onClick={() => onRestore(row.index)}>Restore</button>
        </li>
      ))}
    </ul>
  );
}
