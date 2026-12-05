// The Compare outputs pane: two output formats side by side (stacked on a narrow screen), each side
// picked from every format the playground writes in the browser. Both follow the page's view, so they
// re-render after the editor's pause; each side scrolls on its own; the pair is kept in this browser.
import { useMemo, useState } from 'react';
import { pageStorage } from './draft.js';
import { compareFormatsOf, outputOf, storedPair, storePair } from './dual-view.js';

const FORMATS = compareFormatsOf();
const LABELS = Object.fromEntries(FORMATS);
const SIDES = ['Left', 'Right'];

export function CompareOutputs({ view, flavor = '', storage = pageStorage() }) {
  const [pair, setPair] = useState(() => storedPair(storage));
  const shown = useMemo(() => pair.map((name) => outputOf(name, view, { flavor })), [pair, view, flavor]);
  const pick = (side, name) => {
    const next = pair.map((was, at) => (at === side ? name : was));
    setPair(next);
    storePair(storage, next);
  };
  return (
    <>
      {view.stale ? <p className="pg-hint"><span className="pg-stale">last good render</span></p> : null}
      <div className="pg-dual" data-state="compare">
        {pair.map((name, side) => (
          <div key={side} className="pg-dual-side">
            <label className="pg-pick">
              {SIDES[side]}{' '}
              <select value={name} onChange={(event) => pick(side, event.target.value)}>
                {FORMATS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <div className="pg-source" role="region" aria-label={`${SIDES[side]}: ${LABELS[name]}`} tabIndex={0} data-format={name}>
              <pre>{shown[side] || '(nothing to show)'}</pre>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
