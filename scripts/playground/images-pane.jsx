// The playground's Images tab: each image of the doc (imagesOf) with a small preview where the browser
// already loads one, its alt text in a field, its caption and its declared size, flagged with lint's
// image-alt, alt-filename and alt-long problems. A changed alt goes in on Enter or on leaving the field,
// through `onSetAlt(path, alt)`, as one change the editor's Undo takes back. A click on an entry hands its
// path to `onJump`, which selects the image in the JSON and the preview. Flagged only keeps the flagged.
import { useMemo, useState } from 'react';
import { flaggedOf, imagesOf, previewable } from './images.js';

function AltField({ image, onSetAlt }) {
  const [alt, setAlt] = useState(image.alt);
  const [kept, setKept] = useState(image.alt);
  // The doc's alt changed under the field (an Undo, an edit in the JSON): the field follows it.
  if (kept !== image.alt) {
    setKept(image.alt);
    setAlt(image.alt);
  }
  const put = () => {
    if (alt !== image.alt) onSetAlt?.(image.path, alt);
  };
  return (
    <label className="pg-image-alt">
      Alt text of {image.path}{' '}
      <input type="text" value={alt} readOnly={!onSetAlt} onChange={(e) => setAlt(e.target.value)} onBlur={put} onKeyDown={(e) => { if (e.key === 'Enter') put(); }} />
    </label>
  );
}

export function Images({ view, onJump, onSetAlt, options }) {
  const all = useMemo(() => imagesOf(view.doc, options), [view.doc, options]);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const shown = onlyFlagged ? flaggedOf(all) : all;
  const stale = view.stale ? <p className="pg-round-trip" data-state="stale">These are the images of the last good render: the JSON in the editor now does not parse or draw.</p> : null;
  if (all.length === 0) return <>{stale}<p className="pg-hint" data-state="no-images">No images in the doc.</p></>;
  const flagged = flaggedOf(all).length;
  return (
    <>
      {stale}
      <p className="pg-hint" data-state="image-count">
        {all.length} {all.length === 1 ? 'image' : 'images'}, {flagged} flagged by lint.{' '}
        <label>
          <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> Flagged only
        </label>
      </p>
      <ul className="pg-outline pg-images" aria-label="Images">
        {shown.map((image) => (
          <li key={image.path} data-flagged={image.problems.length !== 0 ? 'true' : 'false'}>
            <button type="button" className="pg-jump" title="Select the image in the JSON and the preview" onClick={() => onJump?.(image.path)}>
              {previewable(image.src) ? <img src={image.src} alt="" loading="lazy" /> : null} <code className="pg-error-path">{image.path}</code> <span className="pg-error-text">{image.src || '(no src)'}</span>
              {image.caption ? <> <span>Caption: {image.caption}</span></> : null}
              {image.width || image.height ? <> <span>Size: {image.width || '?'} × {image.height || '?'}</span></> : <> <span>No size given</span></>}
            </button>
            <AltField image={image} onSetAlt={onSetAlt} />
            {image.problems.map((p) => (
              <p key={p.rule} className="pg-error-text" data-rule={p.rule}><strong>{p.rule}</strong> {p.message}</p>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}
