// The playground's Settings pane: a portable-doc.json pasted in its box or opened from a file. It is
// read as settings.js reads it; a bad one shows the reader's message with a Show me that selects the
// key it names, and a good one applies to the Lint tab and the Check pane. Reset returns to the defaults.
// Its Rules table (settings-rules.js) sets each lint rule's severity and options and writes them into the text.
import { useMemo, useRef } from 'react';
import { copyText } from './editing.js';
import { save } from './panes.jsx';
import { SETTINGS_CAP_BYTES } from './settings.js';
import { rulesTable, SEVERITIES, withRuleOption, withRuleSeverity } from './settings-rules.js';
import { overCap } from './share.js';

const EXAMPLE = '{ "lint": { "ignore": ["long-paragraph"], "terms": { "e-mail": "email" }, "headingCase": "sentence" }, "budget": { "docWords": 3000 } }';

// One option's box: a select for a choice, else a field kept as typed until it is left (or Enter, in a one-line
// box), so a half-typed value is not read; `key` on its value starts it over when the text changes it.
function OptionBox({ rule, option, onSet }) {
  const label = `${rule}: lint.${option.key}`;
  if (option.kind === 'choice') {
    return (
      <select aria-label={label} value={option.value} onChange={(event) => onSet(event.target.value)}>
        <option value="">unset</option>
        {option.choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
      </select>
    );
  }
  const commit = (event) => event.target.value !== option.value && onSet(event.target.value);
  if (option.kind === 'dictionary') return <textarea key={option.value} aria-label={label} placeholder="one word per line" rows={3} defaultValue={option.value} onBlur={commit} />;
  const enter = (event) => event.key === 'Enter' && commit(event);
  return <input key={option.value} aria-label={label} inputMode={option.kind === 'number' ? 'numeric' : undefined} placeholder={option.kind === 'list' ? 'a, b, c' : 'default'} defaultValue={option.value} onBlur={commit} onKeyDown={enter} />;
}

function Rules({ text, onText }) {
  const rows = useMemo(() => rulesTable(text), [text]);
  if (!rows) return <p className="pg-hint" data-state="rules-off">The Rules table edits the settings once they are a JSON object.</p>;
  return (
    <table className="pg-rules" aria-label="Rules" style={{ borderCollapse: 'collapse', fontSize: '.88rem' }}>
      <thead><tr><th scope="col">Rule</th><th scope="col">What it flags</th><th scope="col">Severity</th><th scope="col">Options</th></tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.rule} data-rule={row.rule} style={{ verticalAlign: 'top' }}>
            <th scope="row" style={{ textAlign: 'left', paddingRight: 8 }}><code>{row.rule}</code></th>
            <td style={{ paddingRight: 8 }}>{row.meaning}</td>
            <td>
              <select aria-label={`${row.rule}: severity`} value={row.severity} onChange={(event) => onText(withRuleSeverity(text, row.rule, event.target.value))}>
                {SEVERITIES.map((level) => <option key={level} value={level}>{level}</option>)}
              </select>
            </td>
            <td>
              {row.options.map((option) => (
                <label key={option.key} style={{ display: 'block' }}>
                  {option.key} <OptionBox rule={row.rule} option={option} onSet={(raw) => onText(withRuleOption(text, option.key, raw))} />
                </label>
              ))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function SettingsPane({ text, settings, onText, say }) {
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
        <button type="button" title="Copy this portable-doc.json" disabled={!settings.config} onClick={async () => say((await copyText(text)) ? 'Copied portable-doc.json.' : 'The browser blocked copying.')}>Copy</button>
        <button type="button" title="Download this portable-doc.json" disabled={!settings.config} onClick={() => save({ name: 'portable-doc.json', type: 'application/json', text: text.endsWith('\n') ? text : `${text}\n` })}>Download</button>
      </div>
      {state}
      <Rules text={text} onText={onText} />
    </>
  );
}
