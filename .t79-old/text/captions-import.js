// SPDX-License-Identifier: Apache-2.0
// fromCaptions: a WebVTT (.vtt) or SubRip (.srt) caption file as a transcript doc.
//   WEBVTT ...            a .vtt file's header block, skipped (a file with no header is read all the same)
//   NOTE, STYLE, REGION   a .vtt block that is no cue: dropped
//   id or number          a cue's first line, before its timing: skipped
//   a --> b settings      a cue's timing, hours optional, . or , before the milliseconds; settings dropped
//   words                 the cue's text, to the next blank line
// The cues are read in time order. Inline tags (<b>, <i>, <c.class>, <00:00:01.000>, <font>, {\an8}) are
// stripped, the first <v Speaker> of a cue kept as its speaker. A line said in the cue before by the same
// speaker is dropped, so rolling captions read once. Cues of one speaker join into one paragraph until a
// pause over 2 s or a speaker change; each paragraph opens with the speaker in bold (when known) and its
// start time as (hh:mm:ss). meta.duration is the last cue's end as hh:mm:ss.
// Work: every line is charged twice its length (read, then its tags stripped) and every cue CUE_WORK
// (its place in the sort and its paragraph) to the import's work meter (import-work.js) before it is read,
// so the sort and the paragraphs are paid for. Where the work passes the budget the rest is one plain
// paragraph, with the budget's notice. No address is fetched and no file read.

import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';

const text = (value) => ({ type: 'text', value });
const TIMING = /^[ \t]*((?:\d{1,9}:)?\d{1,2}:\d{2}[.,]\d{1,3})[ \t]*-->[ \t]*((?:\d{1,9}:)?\d{1,2}:\d{2}[.,]\d{1,3})/;
// One whitespace after the tag name, so no two runs of spaces can trade characters while it backtracks.
const VOICE = /<v(?:\.[^\s<>]*)?[ \t]([^<>]*)>/;
const TAG = /<[^<>]*>/g;
const ASS = /\{\\[^{}]*\}/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '' };
const ENTITY = /&(amp|lt|gt|quot|apos|nbsp|lrm|rlm);/g;
const NOT_A_CUE = /^(?:NOTE|STYLE|REGION)(?:[ \t]|$)/;
/** Each cue's share of the sort and of building its paragraph, charged when its timing is read. */
const CUE_WORK = 64;
/** The longest gap between two cues of one paragraph, in seconds. */
const PAUSE = 2;

/** A timing's stamp as seconds. */
function seconds(stamp) {
  const [clock, frac] = stamp.split(/[.,]/);
  const parts = clock.split(':').map(Number);
  const [h, m, s] = parts.length === 3 ? parts : [0, ...parts];
  return h * 3600 + m * 60 + s + Number(frac.padEnd(3, '0')) / 1000;
}

const pad = (n) => `${n}`.padStart(2, '0');
/** Seconds as hh:mm:ss, the part of a second dropped. */
const clock = (at) => {
  const s = Math.floor(at);
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
};

/** A cue line's words: tags and ASS overrides stripped, the entities WebVTT names read, white space collapsed. */
const words = (line) => line.replace(TAG, '').replace(ASS, '').replace(ENTITY, (_, e) => ENTITIES[e]).replace(/\s+/g, ' ').trim();

/**
 * Caption text as { doc, notices }, read by the rules above. `kind` is 'vtt' or 'srt' (only a .vtt has a
 * header and NOTE blocks), `limits` the import's (importLimits) or the meter of an import under way, and
 * `title` the doc's title (the file name). Never throws.
 */
export function fromCaptions(source, { kind = 'vtt', limits, title } = {}) {
  const meter = meterFor(limits);
  let input = typeof source === 'string' ? source : '';
  if (input.charCodeAt(0) === 0xfeff) input = input.slice(1);
  input = input.replace(/\r\n?/g, '\n');
  const lines = input.split('\n');
  const count = lines.at(-1) === '' ? lines.length - 1 : lines.length;
  const vtt = kind === 'vtt';
  const cues = [];
  // between: before a block; id: after a cue's id, its timing next; text: a cue's words; skip: a block that is no cue.
  let state = vtt && /^WEBVTT(?:[ \t]|$)/.test(lines[0]) ? 'skip' : 'between';
  let cue = null;
  let cut = null;
  let at = 0; // where line i starts in the input
  for (let i = 0; i < count; at += lines[i++].length + 1) {
    const line = lines[i];
    const timing = meter.spend(2 * line.length + 2) && (state === 'text' || state === 'skip' ? null : TIMING.exec(line));
    if (timing === false || (timing && !meter.spend(CUE_WORK))) {
      cut = i;
      break;
    }
    if (!line.trim()) {
      if (cue?.lines.length) cues.push(cue);
      cue = null;
      state = 'between';
    } else if (state === 'text') cue.lines.push(line);
    else if (state === 'skip') continue;
    else if (timing) {
      cue = { start: seconds(timing[1]), end: seconds(timing[2]), lines: [] };
      state = 'text';
    } else state = state === 'between' && !(vtt && NOT_A_CUE.test(line)) ? 'id' : 'skip';
  }
  if (cue?.lines.length) cues.push(cue);
  cues.sort((a, b) => a.start - b.start);

  const paras = [];
  let para = null; // the open paragraph: { speaker, start, end, said }
  let last = { speaker: undefined, lines: new Set() }; // the cue before, for rolling repeats
  let duration = 0;
  for (const c of cues) {
    let speaker;
    const said = [];
    for (const line of c.lines) {
      if (speaker === undefined) speaker = VOICE.exec(line)?.[1].trim() || undefined;
      const w = words(line);
      if (w) said.push(w);
    }
    duration = Math.max(duration, c.end);
    const fresh = speaker === last.speaker ? said.filter((w) => !last.lines.has(w)) : said;
    last = { speaker, lines: new Set(said) };
    if (!fresh.length) {
      if (para && para.speaker === speaker) para.end = Math.max(para.end, c.end);
      continue;
    }
    if (!para || para.speaker !== speaker || c.start - para.end > PAUSE) paras.push((para = { speaker, start: c.start, end: c.end, said: [] }));
    for (const w of fresh) para.said.push(w);
    para.end = Math.max(para.end, c.end);
  }

  const blocks = paras.map(({ speaker, start, said }) => {
    const rest = `(${clock(start)}) ${said.join(' ')}`;
    return { type: 'paragraph', content: speaker ? [{ type: 'strong', children: [text(speaker)] }, text(` ${rest}`)] : [text(rest)] };
  });
  const notices = [];
  if (cut !== null) {
    const rest = input.slice(at).trim();
    if (rest) blocks.push({ type: 'paragraph', content: [text(rest)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut + 1, count - cut));
  }
  const named = typeof title === 'string' && title.trim() ? { title } : {};
  return { doc: importMeta({ ...named, ...(cues.length ? { meta: { duration: clock(duration) } } : {}), blocks }), notices };
}
