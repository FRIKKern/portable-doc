// The playground's Present mode: the Present button shows the doc full screen, one slide at a time, cut
// as render --format slides cuts it (present.js). Arrows, space, PageUp and PageDown move, Home and End
// jump, Escape leaves and gives focus back to the button. P opens a presenter view in a second window
// (same origin, nothing loaded): this slide, the next, a timer and the slide's Notes, which the audience
// never sees. `render` draws blocks as HTML; `startSlide` (1-based, from #slide-n) opens at that slide;
// `onSlide` hears the slide number shown, or null once Present closes.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { clockOf, moveOf, slidesOf } from './present.js';

const drawn = (render, blocks) => {
  try {
    return render(blocks);
  } catch {
    return '<p>This slide could not be drawn.</p>';
  }
};

function Slide({ slide, render }) {
  return (
    <div className="bp-paper-surface">
      {slide.title ? <h1>{slide.title}</h1> : null}
      <div dangerouslySetInnerHTML={{ __html: drawn(render, slide.blocks) }} />
    </div>
  );
}

// The rules the page's own sheets hold, copied as text so the presenter window loads nothing.
function copyStyles(into) {
  const rules = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) rules.push(rule.cssText);
    } catch {
      // a sheet from another origin keeps its rules to itself
    }
  }
  into.document.querySelector('style[data-pd-present]')?.remove();
  const style = into.document.createElement('style');
  style.dataset.pdPresent = '';
  style.textContent = rules.join('\n');
  into.document.head.append(style);
  into.document.documentElement.dataset.theme = document.documentElement.dataset.theme ?? '';
}

export function Present({ doc, render, startSlide = null, onSlide }) {
  const slides = useMemo(() => (doc === undefined || doc === null ? [] : slidesOf(doc)), [doc]);
  const [at, setAt] = useState(startSlide === null ? null : startSlide - 1);
  const [peer, setPeer] = useState(null);
  const [started, setStarted] = useState(0);
  const [now, setNow] = useState(0);
  const [note, setNote] = useState('');
  const button = useRef(null);
  const stage = useRef(null);
  const count = useRef(0);
  const peerOf = useRef(null);
  count.current = slides.length;
  const shown = at === null || slides.length === 0 ? null : Math.min(at, slides.length - 1);
  const on = shown !== null;

  const openPeer = () => {
    if (peer && !peer.closed) return peer.focus();
    const win = window.open('', 'pd-presenter', 'popup,width=960,height=720');
    if (!win) return setNote('The browser blocked the presenter window: allow pop-ups here and press P again.');
    win.document.title = 'Presenter view';
    copyStyles(win);
    win.document.body.replaceChildren();
    setNote('');
    setStarted(Date.now());
    setNow(Date.now());
    peerOf.current = win;
    setPeer(win);
  };
  const onKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') return (e.preventDefault(), setAt(null));
    if (e.key === 'p' || e.key === 'P') return (e.preventDefault(), openPeer());
    if (moveOf(e.key, e.shiftKey, 0, count.current) === null) return;
    e.preventDefault();
    setAt((a) => (a === null ? a : moveOf(e.key, e.shiftKey, Math.min(a, count.current - 1), count.current)));
  };
  const keys = useRef(onKey);
  keys.current = onKey;

  useEffect(() => {
    onSlide?.(shown === null ? null : shown + 1);
  }, [shown]);
  useEffect(() => {
    if (!on) return undefined;
    const el = stage.current;
    el.focus();
    el.requestFullscreen?.()?.catch?.(() => {});
    // The browser's own Escape leaves full screen without a keydown; leaving it leaves Present too.
    const left = () => document.fullscreenElement || setAt(null);
    document.addEventListener('fullscreenchange', left);
    return () => {
      document.removeEventListener('fullscreenchange', left);
      if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {});
      peerOf.current?.close();
      peerOf.current = null;
      setPeer(null);
      button.current?.focus();
    };
  }, [on]);
  useEffect(() => {
    if (!peer) return undefined;
    const key = (e) => keys.current(e);
    const gone = () => setPeer(null);
    const page = peer.document;
    page.addEventListener('keydown', key);
    peer.addEventListener('pagehide', gone);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      page.removeEventListener('keydown', key);
      peer.removeEventListener('pagehide', gone);
      clearInterval(tick);
    };
  }, [peer]);

  const next = on ? slides[shown + 1] : undefined;
  return (
    <>
      <p className="pg-hint">
        <button ref={button} type="button" data-state="present" title="Show the doc full screen, a slide per section" onClick={() => setAt(0)} disabled={slides.length === 0}>Present</button>{' '}
        Arrows move, P opens the presenter view, Escape leaves.
      </p>
      {on ? (
        <div ref={stage} className="pg-present" role="dialog" aria-modal="true" aria-label="Slides" tabIndex={-1} onKeyDown={onKey} data-state="slides">
          <Slide slide={slides[shown]} render={render} />
          <p className="pg-present-number" aria-live="polite" data-state="slide-number">{shown + 1} / {slides.length}</p>
          {note ? <p className="pg-present-note" role="status">{note}</p> : null}
        </div>
      ) : null}
      {on && peer && !peer.closed
        ? createPortal(
            <main className="pg-presenter" aria-label="Presenter view" data-state="presenter">
              <p className="pg-presenter-bar">Slide {shown + 1} of {slides.length} · <span data-state="timer">{clockOf(now - started)}</span></p>
              <section className="pg-presenter-now" aria-label="This slide"><Slide slide={slides[shown]} render={render} /></section>
              <section className="pg-presenter-next" aria-label="Next slide">{next ? <Slide slide={next} render={render} /> : <p>The last slide.</p>}</section>
              <section className="pg-presenter-notes" aria-label="Speaker notes" data-state="notes">
                {slides[shown].notes.length ? <div className="bp-paper-surface" dangerouslySetInnerHTML={{ __html: drawn(render, slides[shown].notes) }} /> : <p>No notes for this slide.</p>}
              </section>
            </main>,
            peer.document.body,
          )
        : null}
    </>
  );
}
