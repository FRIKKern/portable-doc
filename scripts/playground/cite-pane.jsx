// The Settings pane's Citations: the style (off, numeric, author–year) and a box to paste a references doc
// in when no open folder has one. Says where the references doc comes from, or why there is none. The work is
// cite.js's; this only shows it.
import { CITE_STYLES } from './cite.js';

const HINT = 'A doc whose block ids are the keys, as portable-doc import writes one from a .bib file';

export function CitePane({ style, onStyle, pasted, onPasted, references }) {
  let state = null;
  if (style && references?.error) state = <div className="pg-banner pg-bad" data-state="references-error"><strong>Citations not applied.</strong> {references.from}: not read as JSON ({references.error}).</div>;
  else if (style && references) state = <p className="pg-hint" data-state="references-from">[@key] citations become references from {references.from}, as portable-doc render --cite writes them.</p>;
  else if (style) state = <p className="pg-hint" data-state="references-none">No references doc: open a folder with the one portable-doc.json names (or references.json), or paste one here.</p>;
  return (
    <>
      <label className="pg-round-trip">
        Citations:{' '}
        <select data-state="cite-style" value={style} onChange={(event) => onStyle(event.target.value)}>
          {CITE_STYLES.map(([name, label]) => (
            <option key={name} value={name}>{label}</option>
          ))}
        </select>
      </label>
      {style ? <textarea className="pg-editor" style={{ height: '5rem', minHeight: 0 }} aria-label="References doc" title={HINT} spellCheck={false} placeholder='{ "blocks": [{ "type": "paragraph", "id": "knuth84", "content": [{ "type": "text", "value": "Knuth (1984). Literate programming." }] }] }' value={pasted} onChange={(event) => onPasted(event.target.value)} /> : null}
      {state}
    </>
  );
}
