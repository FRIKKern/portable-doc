// The playground's Read aloud pane: speaks the doc, or the chosen top-level heading's section, with
// the browser's own voice (read-aloud.js), the block being read selected in the JSON as it starts,
// with Pause, Resume and Stop. Without speechSynthesis the button is not there, a note is.
import { useEffect, useRef, useState } from 'react';
import { langOf, readAloud, speechOf, utterancesOf, voiceFor } from './read-aloud.js';
import { isExportable } from './section-export.js';

export function ReadAloud({ doc, headings, onBlock }) {
  const [speech] = useState(() => speechOf());
  const [from, setFrom] = useState('');
  const [state, setState] = useState('idle');
  const [now, setNow] = useState('');
  const reader = useRef(null);
  // Leaving the page, or the pane going away, stops the voice.
  useEffect(() => () => reader.current?.stop(), []);
  if (!speech.ok) return <p className="pg-hint" data-state="no-speech">{speech.note}</p>;
  const tops = headings.filter((h) => isExportable(h.path));
  const start = () => {
    reader.current?.stop();
    const items = utterancesOf(doc, from === '' ? null : from);
    if (items.length === 0) return setNow('Nothing to read: no text in that part of the doc.');
    const lang = langOf(doc);
    reader.current = readAloud(items, {
      synth: speech.synth,
      Utterance: speech.Utterance,
      lang,
      voice: voiceFor(speech.synth.getVoices?.(), lang),
      onBlock: (item) => {
        setNow(item.text);
        onBlock?.(item.path);
      },
      onEnd: () => {
        reader.current = null;
        setState('idle');
        setNow('');
      },
    });
    setState('reading');
  };
  const pause = () => (reader.current?.pause(), setState('paused'));
  const resume = () => (reader.current?.resume(), setState('reading'));
  const stop = () => reader.current?.stop();
  return (
    <>
      <p className="pg-hint">
        <label>
          From{' '}
          <select data-state="read-from" value={from} onChange={(e) => setFrom(e.target.value)} disabled={state !== 'idle'}>
            <option value="">the top</option>
            {tops.map((h) => <option key={h.path} value={h.path}>{h.text === '' ? '(no text)' : h.text}</option>)}
          </select>
        </label>{' '}
        {state === 'idle' ? (
          <button type="button" data-state="read-aloud" title="Speak the doc with the browser's voice, a longer pause before each heading" onClick={start} disabled={doc === undefined}>Read aloud</button>
        ) : (
          <>
            {state === 'reading' ? <button type="button" data-state="read-pause" onClick={pause}>Pause</button> : <button type="button" data-state="read-resume" onClick={resume}>Resume</button>}{' '}
            <button type="button" data-state="read-stop" onClick={stop}>Stop</button>
          </>
        )}
      </p>
      <p className="pg-hint" role="status" data-state="read-now">{now}</p>
    </>
  );
}
