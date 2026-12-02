// The playground's Readability tab: the doc's score and scale, then one row per top-level section,
// as `portable-doc stats --readability --sections` gives them; a click selects the block holding the
// section's longest sentence in the JSON. Follows the last good render, as the Lint tab does, so it is
// scored once per pause in editing, and only while the tab is open.
import { useMemo } from 'react';
import { MAX_DOC_BYTES } from './share.js';
import { readabilityOf, SCALES, scoreLine } from './readability.js';

const nameOf = (heading) => (heading === null ? '(intro)' : heading === '' ? '(no text)' : heading);

export function Readability({ view, onJump }) {
  const found = useMemo(() => readabilityOf(view.doc), [view.doc]);
  const stale = view.stale ? <p className="pg-round-trip" data-state="stale">These are the scores of the last good render: the JSON in the editor now does not parse or draw.</p> : null;
  if (found.tooBig) return <>{stale}<p className="pg-hint" data-state="too-big">Not scored: the doc is over the editor's {MAX_DOC_BYTES / 1_000_000} MB.</p></>;
  if (found.error) return <>{stale}<p className="pg-round-trip" data-state="not-scored">Not scored: {found.error}.</p></>;
  return (
    <>
      {stale}
      <p className="pg-hint" data-state="doc-score">
        The doc: {found.doc.sentences === 0 ? 'no sentences to score' : scoreLine(found.doc)}. {SCALES[found.doc.measure]}.
      </p>
      <ul className="pg-outline pg-readability" aria-label="Sections">
        {found.sections.map((s) => (
          <li key={s.path}>
            <button type="button" className="pg-jump" title="Select the block holding its longest sentence in the JSON" onClick={() => onJump?.(s.jump)}>
              <strong>{nameOf(s.heading)}</strong> <span className="pg-error-text">{s.words} {s.words === 1 ? 'word' : 'words'}, {scoreLine(s.readability)}</span> <code className="pg-error-path">{s.jump}</code>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
