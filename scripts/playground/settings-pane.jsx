// The playground's Settings pane: a portable-doc.json typed, pasted or opened; its error at the
// key it names, or a line saying the Lint and Check tabs follow it. Reset returns to the defaults.
// The Check pane's budget rows (BudgetRows) are what check's budget finds under it.
import { useRef } from 'react';
import { keyAt, SETTINGS_CAP } from './settings.js';
import { utf8Length } from './share.js';

export function SettingsPane({ text, read, onChange }) {
  const area = useRef(null);
  const file = useRef(null);
  const showKey = () => {
    const at = keyAt(text, read.error);
    if (!at || !area.current) return;
    area.current.focus();
    area.current.setSelectionRange(at.start, at.end);
  };
  const open = async (event) => {
    const [picked] = event.target.files ?? [];
    event.target.value = '';
    if (!picked) return;
    if (picked.size > SETTINGS_CAP) return onChange(text, `${picked.name} is over ${SETTINGS_CAP / 1024} KB, so it is not read`);
    onChange(await picked.text());
  };
  const status = read.error ? (
    <p className="pg-banner pg-bad" data-state="settings-error">
      <strong>portable-doc.json:</strong> {read.error}. Lint and Check use the defaults.
      {keyAt(text, read.error) ? <> <button type="button" className="pg-show" title="Select the key in the settings" onClick={showKey}>Show me</button></> : null}
    </p>
  ) : read.config ? (
    <p className="pg-hint" data-state="settings-on">Lint and Check follow these settings, as portable-doc lint and check follow the file.</p>
  ) : (
    <p className="pg-hint" data-state="settings-default">Defaults. Paste or open a portable-doc.json to lint as a team does.</p>
  );
  return (
    <>
      <textarea
        ref={area}
        className="pg-settings"
        aria-label="portable-doc.json"
        spellCheck={false}
        rows={6}
        placeholder={'{ "lint": { "ignore": ["long-paragraph"], "terms": { "e-mail": "email" } } }'}
        value={text}
        onChange={(event) => (utf8Length(event.target.value) > SETTINGS_CAP ? onChange(text, `the settings would be over ${SETTINGS_CAP / 1024} KB`) : onChange(event.target.value))}
      />
      <p>
        <button type="button" onClick={() => file.current?.click()}>Open portable-doc.json</button>{' '}
        <button type="button" disabled={text === ''} title="Back to lint's defaults" onClick={() => onChange('')}>Reset</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={open} />
      </p>
      {status}
    </>
  );
}

export function BudgetRows({ rows, onJump }) {
  if (!rows.length) return null;
  return (
    <ul className="pg-outline pg-lint" aria-label="Over budget">
      {rows.map((row, index) => (
        <li key={`${index}:${row.path}`}>
          <button type="button" className="pg-jump" title="Select it in the JSON" onClick={() => onJump(row.path)}>
            <strong>budget {row.rule}</strong> <code className="pg-error-path">{row.path || '(the doc)'}</code> <span className="pg-error-text">{row.message}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
