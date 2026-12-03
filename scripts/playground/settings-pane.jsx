// The Settings pane: a portable-doc.json pasted or opened, read as the CLI reads it (settings.js).
// Valid, its lint choices and budget apply to the Lint and Check tabs; invalid, it says the
// reader's message, with Show me at the key, and the tabs keep lint's defaults. Reset forgets it.
import { useRef } from 'react';
import { MAX_SETTINGS_BYTES } from './settings.js';
import { offsetOf } from './parse.js';

function summary(settings) {
  if (settings.text === '') return 'No settings: lint runs with its defaults and there is no budget.';
  const lint = settings.lint;
  const parts = [];
  if (lint.skip.size) parts.push(`${lint.skip.size} ${lint.skip.size === 1 ? 'rule' : 'rules'} left out`);
  if (lint.terms) parts.push(`${Object.keys(lint.terms).length} terms`);
  if (lint.headingCase) parts.push(`${lint.headingCase} case headings`);
  if (lint.maxWords !== undefined || lint.maxSentenceWords !== undefined) parts.push('word limits');
  if (settings.limits) parts.push('a budget');
  return `Applied to Lint and Check${parts.length ? `: ${parts.join(', ')}` : ''}.`;
}

export function SettingsPane({ text, settings, onText, say }) {
  const box = useRef(null);
  const file = useRef(null);
  const open = async (event) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    if (picked.size > MAX_SETTINGS_BYTES) return say(`${picked.name} is over 64 KB; the playground reads settings up to 64 KB.`);
    try {
      onText(await picked.text());
      say(`Opened ${picked.name} as settings.`);
    } catch {
      say(`Could not read ${picked.name}.`);
    }
  };
  const show = () => {
    const area = box.current;
    if (!area || !settings.at) return;
    const at = offsetOf(area.value, settings.at.line, settings.at.column);
    area.focus();
    area.setSelectionRange(at, at);
  };
  return (
    <>
      <p className="pg-hint">
        Paste or open a portable-doc.json; its lint rules, terms, heading case and budget apply as the CLI applies them.{' '}
        <button type="button" onClick={() => file.current?.click()}>Open portable-doc.json</button>{' '}
        <button type="button" disabled={text === ''} onClick={() => onText('')}>Reset</button>
        <input ref={file} type="file" hidden accept=".json,application/json" aria-label="Open settings" onChange={open} />
      </p>
      <div className="pg-compare-box">
        <textarea ref={box} className="pg-editor" value={text} spellCheck={false} autoCapitalize="off" autoComplete="off" aria-label="portable-doc.json" placeholder='{ "lint": { "ignore": ["long-paragraph"], "terms": { "e-mail": "email" } } }' onChange={(event) => onText(event.target.value)} />
      </div>
      {settings.ok ? (
        <p className="pg-hint" data-state="settings-ok">{summary(settings)}</p>
      ) : (
        <div className="pg-banner pg-bad" data-state="settings-error">
          <strong>Not applied.</strong> {settings.at ? `Line ${settings.at.line}, column ${settings.at.column}: ` : ''}{settings.error}. Lint and Check use the defaults.
          {settings.at ? <> <button type="button" className="pg-show" title="Put the caret there in the settings" onClick={show}>Show me</button></> : null}
        </div>
      )}
    </>
  );
}

/** The Check pane's budget rows: what check's budget finds over the Settings' limits; a click selects its block. */
export function BudgetRows({ rows, onJump }) {
  if (rows.length === 0) return null;
  return (
    <ul className="pg-outline pg-lint" aria-label="Over budget" data-state="over-budget">
      {rows.map((row, index) => (
        <li key={`${index}:${row.path}`}>
          <button type="button" className="pg-jump" title="Select it in the JSON" onClick={() => onJump(row.path)}>
            <strong>{row.rule}</strong> <code className="pg-error-path">{row.path || '(the doc)'}</code> <span className="pg-error-text">{row.message}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
