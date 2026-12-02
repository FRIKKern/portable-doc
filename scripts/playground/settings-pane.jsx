// The playground's Settings panel: a portable-doc.json pasted or opened here sets the Lint and Check
// tabs' rules as it sets `portable-doc lint` and `check`'s; an invalid one shows the CLI reader's
// message at the offending key, and the defaults apply until it is fixed. Reset forgets it.
import { useRef } from 'react';
import { offsetOf } from './parse.js';
import { SETTINGS_MAX_BYTES, settingsLine } from './settings.js';

/** `text` the settings as typed, `read` readSettings(text), `onText` takes new text, `say` puts a line in the status. */
export function Settings({ text, read, onText, say }) {
  const area = useRef(null);
  const fileInput = useRef(null);
  const open = async (event) => {
    const [file] = event.target.files ?? [];
    event.target.value = ''; // the same file can be picked again
    if (!file) return;
    if (file.size > SETTINGS_MAX_BYTES) return say(`${file.name} is too big for the settings (over 64 KB).`);
    try {
      onText(await file.text());
      say(`Opened ${file.name} as the settings.`);
    } catch {
      say(`Cannot read ${file.name}.`);
    }
  };
  const show = () => {
    const at = offsetOf(text, read.line, read.column);
    area.current?.focus();
    area.current?.setSelectionRange(at, at);
  };
  let state;
  if (read.error) {
    state = (
      <div className="pg-banner pg-bad" data-state="settings-error">
        <strong>Not applied; the defaults hold.</strong> {read.line ? `Line ${read.line}, column ${read.column}: ` : ''}portable-doc.json: {read.error}
        {read.line ? <> <button type="button" className="pg-show" title="Put the caret there in the settings" onClick={show}>Show me</button></> : null}
      </div>
    );
  } else if (read.config) state = <p className="pg-hint" data-state="settings-applied">Applied to the Lint and Check tabs: {settingsLine(read.config)}.</p>;
  else state = <p className="pg-hint" data-state="settings-default">The defaults. Paste or open a portable-doc.json to lint and check as your team's CI does.</p>;
  return (
    <>
      <p className="pg-hint">
        <button type="button" onClick={() => fileInput.current?.click()}>Open portable-doc.json</button>{' '}
        <button type="button" title="Forget these settings and use the defaults" disabled={text === ''} onClick={() => onText('')}>Reset</button>
        <input ref={fileInput} type="file" hidden accept=".json,application/json" aria-label="Open a portable-doc.json" onChange={open} />
      </p>
      <textarea ref={area} className="pg-editor pg-settings" value={text} spellCheck={false} autoCapitalize="off" autoComplete="off" aria-label="portable-doc.json settings" placeholder={'{ "lint": { "ignore": ["long-paragraph"], "terms": { "e-mail": "email" } } }'} onChange={(event) => onText(event.target.value)} />
      {state}
    </>
  );
}
