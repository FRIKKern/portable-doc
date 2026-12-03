// The playground's Settings pane: a portable-doc.json pasted in its box or opened from a file. It is
// read as settings.js reads it; a bad one shows the reader's message with a Show me that selects the
// key it names, and a good one applies to the Lint tab and the Check pane. Reset returns to the defaults.
// Below it the Citations setting (citations.js): a style, and a references doc pasted here or found in the folder.
import { useRef } from 'react';
import { CITE_STYLES, citeStateOf } from './citations.js';
import { SETTINGS_CAP_BYTES } from './settings.js';
import { overCap } from './share.js';

const EXAMPLE = '{ "lint": { "ignore": ["long-paragraph"], "terms": { "e-mail": "email" }, "headingCase": "sentence" }, "budget": { "docWords": 3000 } }';

const REFERENCES_EXAMPLE = '{ "title": "References", "blocks": [{ "id": "knuth1984", "type": "paragraph", "content": [{ "type": "text", "value": "Knuth (1984). Literate programming." }] }] }';

export function SettingsPane({ text, settings, onText, say, cite = null, onCiteStyle, referencesText = '', onReferencesText }) {
  const box = useRef(null);
  const fileInput = useRef(null);
  const open = async (event) => {
    const [file] = event.target.files ?? [];
    event.target.value = ''; // the same file can be picked again
    if (!file) return;
    if (overCap(file.size, SETTINGS_CAP_BYTES)) return say(`${file.name} is over ${SETTINGS_CAP_BYTES / 1024} KB, so it is not read.`);
    onText(await file.text());
    say(`Opened ${file.name} as the settings.`);
  };
  const show = () => {
    box.current?.focus();
    box.current?.setSelectionRange(settings.place.start, settings.place.end);
  };
  let state;
  if (settings.error) {
    const place = settings.place;
    state = (
      <div className="pg-banner pg-bad" data-state="settings-error">
        <strong>Not applied.</strong> {place ? `Line ${place.line}, column ${place.column}: ` : ''}{settings.error}.
        {place ? <> <button type="button" className="pg-show" title="Select it in the settings" onClick={show}>Show me</button></> : null}
      </div>
    );
  } else if (settings.config) {
    const paths = settings.config.budget?.paths ? ' Its budget.paths are left out: a doc here has no folder.' : '';
    state = <div className="pg-banner pg-ok" data-state="settings-applied"><strong>Applied.</strong> Its lint choices go to the Lint tab and its budget to the Check pane, as portable-doc lint and check use them.{paths}</div>;
  } else state = <p className="pg-hint" data-state="settings-default">No settings: lint and check use their defaults. Paste a portable-doc.json here, or open one.</p>;
  return (
    <>
      <textarea ref={box} className="pg-editor" style={{ height: '8rem', minHeight: 0 }} aria-label="portable-doc.json" spellCheck={false} placeholder={EXAMPLE} value={text} onChange={(event) => onText(event.target.value)} />
      <div className="pg-bar">
        <button type="button" onClick={() => fileInput.current?.click()}>Open portable-doc.json</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={open} />
        <button type="button" title="Forget these settings and use the defaults" disabled={!/\S/.test(text)} onClick={() => onText('')}>Reset</button>
      </div>
      {state}
      {onCiteStyle ? <Citations cite={cite} onCiteStyle={onCiteStyle} text={referencesText} onText={onReferencesText} /> : null}
    </>
  );
}

// The Citations setting: off, numeric or author–year, and the references doc its entries come from.
function Citations({ cite, onCiteStyle, text, onText }) {
  const said = citeStateOf(cite);
  return (
    <>
      <div className="pg-bar">
        <label>
          Citations{' '}
          <select data-state="cite-style" title="Show each [@key] citation as a reference, as portable-doc render --cite does" value={cite?.style ?? ''} onChange={(event) => onCiteStyle(event.target.value)}>
            {CITE_STYLES.map(([style, label]) => <option key={style} value={style}>{label}</option>)}
          </select>
        </label>
      </div>
      <textarea className="pg-editor" style={{ height: '5rem', minHeight: 0 }} aria-label="References doc" spellCheck={false} placeholder={REFERENCES_EXAMPLE} value={text} onChange={(event) => onText(event.target.value)} />
      <p className={said.state === 'error' ? 'pg-banner pg-bad' : 'pg-hint'} data-state={`cite-${said.state}`}>{said.text}</p>
    </>
  );
}
