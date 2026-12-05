// The playground's Settings pane: a portable-doc.json pasted in its box or opened from a file. It is
// read as settings.js reads it; a bad one shows the reader's message with a Show me that selects the
// key it names, and a good one applies to the Lint tab and the Check pane. Reset returns to the defaults.
// Start from picks the strict or relaxed profile; the Rules table marks each rule set apart from it, and
// Save writes the portable-doc.json that extends the profile with only those differences. Each row also says
// what its rule flags and edits the rule's options (settings-rules.js); Copy copies the portable-doc.json.
import { useRef } from 'react';
import { SEVERITIES } from '../../packages/cli/config-parse.js';
import { copyText } from './editing.js';
import { SETTINGS_CAP_BYTES } from './settings.js';
import { exported, PROFILE_NAMES, profileOf, ruleRows, withProfile, withRuleLevel } from './settings-profile.js';
import { meaningOf, optionsOf, withRuleOption } from './settings-rules.js';
import { overCap } from './share.js';

// One option's box: a select for a choice or a switch, else a field kept as typed until it is left, so a half-typed
// value is not read; `key` on its value starts it over when the text changes it.
function OptionBox({ rule, option, onSet }) {
  const label = `${rule}: lint.${option.key}`;
  if (option.kind === 'choice' || option.kind === 'switch') {
    return (
      <select aria-label={label} value={option.value} onChange={(event) => onSet(event.target.value)}>
        <option value="">unset</option>
        {option.choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
      </select>
    );
  }
  const commit = (event) => event.target.value !== option.value && onSet(event.target.value);
  if (option.kind === 'dictionary') return <textarea key={option.value} aria-label={label} placeholder="one word per line" rows={3} defaultValue={option.value} onBlur={commit} />;
  return <input key={option.value} aria-label={label} inputMode={option.kind === 'number' ? 'numeric' : undefined} placeholder={option.kind === 'list' ? 'a, b, c' : 'default'} defaultValue={option.value} onBlur={commit} />;
}

const EXAMPLE = '{ "lint": { "ignore": ["long-paragraph"], "terms": { "e-mail": "email" }, "headingCase": "sentence" }, "budget": { "docWords": 3000 } }';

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
  const save = () => {
    const url = URL.createObjectURL(new Blob([`${exported(text)}\n`], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'portable-doc.json';
    link.click();
    URL.revokeObjectURL(url);
    say('Saved portable-doc.json.');
  };
  const copy = async () => say((await copyText(`${exported(text)}\n`)) ? 'Copied portable-doc.json.' : 'The browser blocked copying.');
  const profile = profileOf(text);
  const rows = settings.error ? [] : ruleRows(settings.config, profile);
  const changed = rows.filter((row) => row.changed).length;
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
        <label className="pg-pick">
          Start from
          <select aria-label="Profile" data-state="settings-profile" title="The profile init --profile writes; the settings keep only what differs from it" value={profile} disabled={Boolean(settings.error)} onChange={(event) => onText(withProfile(text, event.target.value))}>
            <option value="">none</option>
            {PROFILE_NAMES.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <button type="button" title="Save these settings as portable-doc.json, extending the profile" disabled={Boolean(settings.error)} onClick={save}>Save portable-doc.json</button>
        <button type="button" title="Copy these settings as portable-doc.json, extending the profile" disabled={Boolean(settings.error)} onClick={copy}>Copy portable-doc.json</button>
      </div>
      {state}
      {settings.error ? null : (
        <div className="pg-rules">
          <table aria-label="Rules" data-state="settings-rules">
            <caption className="pg-hint">{changed} {changed === 1 ? 'rule differs' : 'rules differ'} from {profile || 'the defaults'}.</caption>
            <thead><tr><th>Rule</th><th>What it flags</th><th>Severity</th><th>{profile || 'Default'}</th><th>Options</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.rule} data-changed={row.changed ? 'true' : undefined}>
                  <td><code>{row.rule}</code></td>
                  <td>{meaningOf(row.rule)}</td>
                  <td>
                    <select aria-label={`${row.rule} severity`} value={row.severity} onChange={(event) => onText(withRuleLevel(text, row.rule, event.target.value))}>
                      {SEVERITIES.map((level) => <option key={level} value={level}>{level}</option>)}
                    </select>
                  </td>
                  <td>{row.changed ? `changed from ${row.profile}` : row.profile}</td>
                  <td>
                    {optionsOf(settings.config, row.rule).map((option) => (
                      <label key={option.key} style={{ display: 'block' }}>
                        {option.key} <OptionBox rule={row.rule} option={option} onSet={(raw) => onText(withRuleOption(text, option.key, raw))} />
                      </label>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
