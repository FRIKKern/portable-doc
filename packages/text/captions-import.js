// SPDX-License-Identifier: Apache-2.0
// fromCaptions: a WebVTT (.vtt) or SubRip (.srt) caption file as a transcript doc.
//
//   WEBVTT + header lines            skipped (vtt)
//   NOTE ...                         a comment: dropped, every line of it
//   STYLE ... / REGION ...           ignored
//   [id or number]                   a cue: its timing line `start --> end [settings]`, the settings
//   00:00:01.000 --> 00:00:03.500    ignored, then its text lines up to a blank line
//   <v Ana>Hello <b>there</b>        tags stripped, <v Name> kept as the speaker of its line and the
//                                    lines after it in the cue; {\an8} styling stripped
//
// The cues are read in time order (by start, a stable sort). A line the cue before it also showed is
// dropped (rolling captions repeat each line once or twice). Cue lines of one speaker join into a
// paragraph until the speaker changes or a pause of more than PAUSE_MS; each paragraph is led by its
// speaker in bold, when known, and its start time as (hh:mm:ss). The title is the file's name, when
// given; meta.duration the last cue's end as hh:mm:ss.
//
// Work: every line is charged its length to the import's meter (import-work.js) before it is read,
// and every cue CUE_WORK more (its record, its place in the sort and its paragraph). Where the work passes the
// budget, the cue being read and every line after it are one plain paragraph, as written, with the
// budget's notice. No address is fetched and no file read.

import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';

/** A pause longer than this, in milliseconds, between two cue lines starts a new paragraph. */
const PAUSE_MS = 2000;
// One cue's work beyond its bytes: its record, its place in the sort (at most 16 comparisons for the cues a budget
// holds), the passes that read its words and its share of a paragraph.
const CUE_WORK = 256;
const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const TIMING = new RegExp(`^\\s*${TIME.source}[ \\t]*-->[ \\t]*${TIME.source}`);
const VOICE = /<v(?:\.[^\s<>]*)?[ \t]+([^<>]*)>/;
const ENTITIES = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'", lrm: '', rlm: '' };

const text = (value) => ({ type: 'text', value });
const ms = (m, at) => ((Number(m[at] ?? 0) * 60 + Number(m[at + 1])) * 60 + Number(m[at + 2])) * 1000 + Number(m[at + 3].padEnd(3, '0'));
const pad = (n) => `${n}`.padStart(2, '0');

/** Milliseconds as hh:mm:ss. */
const clock = (t) => {
  const s = Math.floor(t / 1000);
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
};

/** A cue line's words: tags, {\...} styling and runs of white space gone, entities read. */
const words = (line) =>
  line
    .replace(/<[^<>]*>/g, '')
    .replace(/\{\\[^{}]*\}/g, '')
    .replace(/&(amp|lt|gt|nbsp|quot|apos|lrm|rlm);/g, (_, e) => ENTITIES[e])
    .replace(/\s{2,}|[^\S ]/g, ' ')
    .trim();

/**
 * A caption file's text as { doc, notices }. `srt` reads SubRip (no header, no NOTE blocks); else
 * WebVTT. `title` is the doc's title (the file's name); `limits` the import's (importLimits) or the
 * meter of an import under way. Never throws.
 */
export function fromCaptions(captions, { srt = false, title, limits } = {}) {
  const meter = meterFor(limits);
  const all = (typeof captions === 'string' ? captions : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cues = [];
  let block = []; // the open block's lines
  let from = { line: 0, at: 0 }; // its first line: its number (from 0) and where it starts
  let header = !srt; // still in the WEBVTT header block
  let cut = null;

  const close = () => {
    const head = block[0] ?? '';
    const at = TIMING.test(head) ? 0 : TIMING.test(block[1] ?? '') ? 1 : -1;
    if (header || (!srt && /^(?:NOTE|STYLE|REGION)(?:[ \t]|$)/.test(head))) header = false;
    else if (at >= 0) {
      const m = TIMING.exec(block[at]);
      cues.push({ start: ms(m, 1), end: ms(m, 5), lines: block.slice(at + 1) });
    } else if (cues.length && !/^\d+$/.test(head.trim())) for (const line of block) cues.at(-1).lines.push(line);
    block = [];
  };

  // A line at a time, found as it is read, so the lines past a cut are never split.
  for (let at = 0, i = 0; at < all.length; i++) {
    const nl = all.indexOf('\n', at);
    const line = all.slice(at, nl === -1 ? all.length : nl);
    const blank = !/\S/.test(line);
    if (!meter.spend(line.length + 2 + (block.length || blank ? 0 : CUE_WORK))) {
      cut = block.length ? from : { line: i, at };
      block = [];
      break;
    }
    if (!blank) {
      if (!block.length) from = { line: i, at };
      block.push(line);
    } else if (block.length) close();
    at = nl === -1 ? all.length : nl + 1;
  }
  if (block.length) close();

  cues.sort((a, b) => a.start - b.start);
  const blocks = [];
  let para = null; // { speaker, parts }
  let last = -Infinity; // the end of the last cue line kept
  let shown = new Set(); // the lines the cue before showed
  let end = 0;
  const settle = () => {
    if (!para) return;
    const said = `(${clock(para.start)}) ${para.parts.join(' ')}`;
    blocks.push({ type: 'paragraph', content: para.speaker ? [{ type: 'strong', children: [text(para.speaker)] }, text(` ${said}`)] : [text(said)] });
    para = null;
  };
  for (const cue of cues) {
    end = Math.max(end, cue.end);
    const now = new Set();
    let speaker;
    for (const line of cue.lines) {
      const voice = VOICE.exec(line);
      const who = voice ? words(voice[1]) : '';
      if (who) speaker = who;
      const said = words(line);
      if (!said) continue;
      now.add(said);
      if (shown.has(said)) {
        if (para && speaker === para.speaker) last = Math.max(last, cue.end);
        continue;
      }
      if (!para || speaker !== para.speaker || cue.start - last > PAUSE_MS) {
        settle();
        para = { speaker, start: cue.start, parts: [] };
      }
      para.parts.push(said);
      last = Math.max(last, cue.end);
    }
    shown = now;
  }
  settle();

  const notices = [];
  if (cut !== null) {
    const rest = all.slice(cut.at);
    if (rest.trim()) blocks.push({ type: 'paragraph', content: [text(rest.trim())] });
    // Its lines: one per line end, and the last line when no line end closes it.
    const lines = (rest.match(/\n/g)?.length ?? 0) + (rest.endsWith('\n') ? 0 : 1);
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut.line + 1, lines));
  }
  const meta = cues.length ? { duration: clock(end) } : undefined;
  return { doc: importMeta({ ...(title ? { title } : {}), ...(meta ? { meta } : {}), blocks }), notices };
}
