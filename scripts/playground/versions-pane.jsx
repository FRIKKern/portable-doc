// The Versions panel: the snapshots versions.js keeps of the doc with this title, newest first, each
// with its time, words and the change in blocks from the one before. Compare opens one in the
// Changes tab's comparison; Restore puts it in the editor as one change Undo takes back. A store
// that refuses shows its note in place of the list. `stamp` changes each time a snapshot is kept.
import { useMemo } from 'react';
import { draftAge, pageStorage } from './draft.js';
import { readVersions, titleOf, versionRows } from './versions.js';

export function Versions({ doc, stamp, note, onCompare, onRestore }) {
  const title = titleOf(doc);
  const read = useMemo(() => readVersions(pageStorage()), [stamp]);
  const rows = useMemo(() => (read.all ? versionRows(read.all, title) : []), [read, title]);
  const off = note || read.note;
  if (off) return <p className="pg-hint" data-state="versions-off">{off}</p>;
  if (rows.length === 0) return <p className="pg-hint" data-state="no-versions">No versions of “{title}” yet: one is kept on each download, each share link and after ten minutes of edits.</p>;
  const now = Date.now();
  return (
    <ul className="pg-outline pg-versions" aria-label={`Versions of ${title}`}>
      {rows.map((row) => (
        <li key={row.at}>
          <span title={new Date(row.at).toLocaleString()}>{draftAge(row.at, now)}</span>{' '}
          <span className="pg-error-text">{row.words} {row.words === 1 ? 'word' : 'words'} · {row.change}</span>{' '}
          <button type="button" className="pg-show" title="Show what differs from this doc in the Changes tab" onClick={() => onCompare(row)}>Compare</button>{' '}
          <button type="button" className="pg-show" title="Put this version in the editor; Undo takes it back" onClick={() => onRestore(row)}>Restore</button>
        </li>
      ))}
    </ul>
  );
}
