// The playground's Images pane: every image in the doc in order, with a small preview (a web or
// data: image as the browser loads it, a local path named, never fetched), its alt in a field,
// the caption of the figure that holds it and its declared size, flagged with lint's image-alt,
// alt-filename and alt-long problems. Set alt (or Enter in the field) writes the alt through
// `onSetAlt(path, alt)`, one change the editor's Undo takes back; a click on the image's name picks
// it in the JSON and the preview through `onPick(path)`. "Only flagged" hides the rest.
import { useMemo, useState } from 'react';
import { imagesOf, imagesShown } from './images.js';

export function ImagesPane({ doc, options, onSetAlt, onPick }) {
  const images = useMemo(() => imagesOf(doc, options), [doc, options]);
  const [flagged, setFlagged] = useState(false);
  // A refused alt, as { path, error }, shown under its image.
  const [refused, setRefused] = useState(null);
  if (!images[0]) return <p className="pg-hint" data-state="no-images">The doc has no images.</p>;
  const shown = imagesShown(images, flagged);
  const setAlt = (event, image) => {
    event.preventDefault();
    const alt = new FormData(event.currentTarget).get('alt');
    const done = alt === image.alt ? {} : (onSetAlt?.(image.path, alt) ?? {});
    setRefused(done.error ? { path: image.path, error: done.error } : null);
  };
  return (
    <>
      <p>
        <label>
          <input type="checkbox" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} /> Only flagged images
        </label>
      </p>
      {shown[0] ? null : <p className="pg-hint" data-state="no-flagged">No image has an alt problem.</p>}
      <ul className="pg-outline pg-images" aria-label="Images">
        {shown.map((image, index) => (
          <li key={image.path} data-state={image.problems[0] ? 'image-flagged' : 'image'}>
            {image.shown ? <img src={image.src} alt="" loading="lazy" style={{ maxWidth: 48, maxHeight: 48, verticalAlign: 'middle' }} /> : null}
            <button type="button" className="pg-jump" title="Select it in the JSON and the preview" onClick={() => onPick?.(image.path)}>
              {image.name}
            </button>{' '}
            <span className="pg-hint">{[image.width || image.height ? `${image.width || '?'} × ${image.height || '?'}` : 'no size', image.caption && `caption: ${image.caption}`].filter(Boolean).join(' · ')}</span>
            <form key={image.alt} onSubmit={(e) => setAlt(e, image)}>
              <label htmlFor={`pg-image-alt-${index}`}>Alt</label>{' '}
              <input id={`pg-image-alt-${index}`} name="alt" type="text" defaultValue={image.alt} />{' '}
              <button type="submit" aria-label={`Set alt of ${image.name}`} disabled={!onSetAlt}>Set alt</button>
            </form>
            {image.problems.map((p) => (
              <p key={p.rule} className="pg-error-text" data-rule={p.rule}><strong>{p.rule}</strong> {p.message}</p>
            ))}
            {refused?.path === image.path ? <p className="pg-round-trip" data-state="alt-refused">Not set: {refused.error}.</p> : null}
          </li>
        ))}
      </ul>
    </>
  );
}
