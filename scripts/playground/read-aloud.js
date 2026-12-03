// The playground's Read aloud: the doc, or one top-level heading's section, spoken with the browser's
// own speechSynthesis voice, one utterance per top-level block as the plain-text writer writes it, a
// longer pause before each heading, a code block announced and skipped, a table announced by its size.
// Plain functions, so the tests run them with a stand-in for speechSynthesis and no browser.
import { toPlainText } from '@portable-doc/text';
import { sectionOf } from '../../packages/text/section.js';
import { blocksOf } from './parse.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isHeading = (b) => isMap(b) && typeof b.type === 'string' && /^(heading|h[1-6])$/.test(b.type);
const CODE = new Set(['code', 'code-tabs', 'codelist', 'terminal', 'diff', 'equation']);

/** Milliseconds of quiet before a heading, and before any other block. */
export const PAUSE = Object.freeze({ heading: 900, block: 250 });

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
// A table's rows and columns: the head is not counted as a row; the widest row gives the columns.
function tableSize(b) {
  const rows = Array.isArray(b.rows) ? b.rows : [];
  const columns = [Array.isArray(b.head) ? b.head : [], ...rows].reduce((most, r) => Math.max(most, Array.isArray(r) ? r.length : 0), 0);
  return `Table, ${plural(rows.length, 'row')} by ${plural(columns, 'column')}.`;
}

/**
 * The utterances reading `doc` aloud: [{ path, text, pause, kind }], in order, one per top-level block
 * with something to say, `path` the block's /blocks/<n>. With `section` (an Outline path of a top-level
 * heading) only that heading and the blocks under it; [] when no top-level heading is there.
 */
export function utterancesOf(doc, section = null) {
  const all = blocksOf(doc);
  if (!Array.isArray(all)) return [];
  let from = 0;
  let blocks = all;
  if (section !== null) {
    const n = /^(?:\/blocks)?\/([0-9]+)$/.exec(section)?.[1];
    const cut = n === undefined ? { blocks: [] } : sectionOf(all, `/blocks/${Number(n)}`, (b) => toPlainText([b]).trim());
    ({ from = 0, blocks } = cut);
  }
  const out = [];
  blocks.forEach((b, i) => {
    if (!isMap(b)) return;
    const path = `/blocks/${from + i}`;
    const heading = isHeading(b);
    const pause = heading ? PAUSE.heading : PAUSE.block;
    let kind = heading ? 'heading' : 'text';
    let text;
    if (CODE.has(b.type)) [kind, text] = ['code', 'Code example.'];
    else if (b.type === 'table') [kind, text] = ['table', tableSize(b)];
    else text = toPlainText([b]).replace(/\s+/g, ' ').trim();
    if (text !== '') out.push({ path, text, pause, kind });
  });
  return out;
}

/** The doc's language, meta.lang (or a top-level lang), as a BCP 47 tag; '' when it has none. */
export function langOf(doc) {
  const lang = isMap(doc) ? (isMap(doc.meta) && typeof doc.meta.lang === 'string' ? doc.meta.lang : doc.lang) : undefined;
  return typeof lang === 'string' ? lang.trim().replace(/_/g, '-') : '';
}

// Norwegian voices go by nb, nn or the older no; any of them reads a Norwegian doc.
const KIN = { nb: ['nb', 'no', 'nn'], no: ['no', 'nb', 'nn'], nn: ['nn', 'no', 'nb'] };
/** The browser voice for `lang`: its exact tag first, else one of its language; null when none or no lang. */
export function voiceFor(voices, lang) {
  if (!lang) return null;
  const want = lang.toLowerCase();
  const list = [...(voices ?? [])].filter((v) => isMap(v) && typeof v.lang === 'string');
  const tag = (v) => v.lang.toLowerCase().replace(/_/g, '-');
  const exact = list.find((v) => tag(v) === want);
  if (exact) return exact;
  const base = want.split('-')[0];
  for (const kin of KIN[base] ?? [base]) {
    const near = list.find((v) => tag(v).split('-')[0] === kin);
    if (near) return near;
  }
  return null;
}

/** Can this page read aloud: { ok } with speechSynthesis and an utterance maker, else { ok: false, note }. */
export function speechOf(scope = globalThis) {
  const synth = scope?.speechSynthesis;
  const Utterance = scope?.SpeechSynthesisUtterance;
  if (synth && typeof synth.speak === 'function' && typeof Utterance === 'function') return { ok: true, synth, Utterance };
  return { ok: false, note: 'Read aloud needs a browser with speech synthesis; this one has none.' };
}

/**
 * A reader speaking `items` (utterancesOf) one after another through `synth`, each after its pause (the first at once).
 * `onBlock(item)` as each starts, `onEnd()` once all are spoken or stopped. Returns { pause, resume, stop }.
 */
export function readAloud(items, { synth, Utterance, lang = '', voice = null, onBlock = () => {}, onEnd = () => {}, wait = setTimeout, clear = clearTimeout }) {
  const queue = [...items];
  let timer = null;
  let done = false;
  let first = true;
  const finish = () => {
    if (done) return;
    done = true;
    onEnd();
  };
  const next = () => {
    timer = null;
    const item = queue.shift();
    if (done) return;
    if (item === undefined) return finish();
    timer = wait(() => {
      timer = null;
      if (done) return;
      const u = new Utterance(item.text);
      if (lang) u.lang = lang;
      if (voice) u.voice = voice;
      u.onend = next;
      u.onerror = next;
      onBlock(item);
      synth.speak(u);
    }, first ? 0 : item.pause);
    first = false;
  };
  next();
  return {
    pause: () => synth.pause(),
    resume: () => synth.resume(),
    stop: () => {
      if (timer !== null) clear(timer);
      timer = null;
      finish();
      synth.cancel();
    },
  };
}
