// SPDX-License-Identifier: Apache-2.0
// lint's video-captions rule: a video that deaf and hard-of-hearing readers cannot follow. A video needs a
// captions track (a captions entry with a src); one with meta.silent true has no speech and needs none. A
// local .vtt or .srt track is read through `captionsText(src)`, which the CLI gives (lint-image-file.js: a
// file inside the doc's folder, never one outside it, never fetched), and checked with import's own readers.
// No file access here, so the playground and MCP bundle it and check the track only.

import { format as srt } from '@portable-doc/text/formats/srt';
import { format as vtt } from '@portable-doc/text/formats/vtt';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const filled = (v) => typeof v === 'string' && v.trim() !== '';
const READERS = { vtt: [vtt, 'WebVTT', 'its first line is not WEBVTT'], srt: [srt, 'SubRip', 'it does not open with a numbered cue and its --> timing'] };

/** The srcs of video block `b`'s captions tracks, trimmed; empty ones left out. */
export const captionSrcs = (b) => (b?.type === 'video' && Array.isArray(b.captions) ? b.captions.filter((c) => isMap(c) && filled(c.src)).map((c) => c.src.trim()) : []);

// What is wrong with the text of captions file `src`, or null when it reads as its ending says.
function fileFault(src, text) {
  const ending = /\.(vtt|srt)$/i.exec(src.replace(/[?#].*$/, ''))?.[1].toLowerCase();
  if (!ending) return null;
  if (text.trim() === '') return 'is empty';
  const [reader, name, header] = READERS[ending];
  if (!reader.root(text)) return `does not read as ${name}: ${header}`;
  return reader.read(text, { name: src }).doc.blocks.length ? null : `does not read as ${name}: it holds no cue with a --> timing and words`;
}

/**
 * video-captions, when `on` (portable-doc.json lint.videoCaptions, which the strict profile sets): each video under
 * `byPath` with no captions track, unless its meta.silent is true, and each local .vtt or .srt track whose
 * `captionsText(src)` is null (not found in the doc's folder) or is empty or does not parse. `captionsText` gives
 * undefined for a track it does not read (a web address, a file outside the folder, no file at all).
 */
export function videoCaptionsProblems(byPath, on, captionsText = () => undefined, show = String) {
  if (on !== true) return [];
  const out = [];
  for (const [path, b] of byPath) {
    if (b.type !== 'video' || (isMap(b.meta) && b.meta.silent === true)) continue;
    const srcs = captionSrcs(b);
    const video = filled(b.src) ? `the video ${show(b.src.trim())}` : 'the video';
    if (!srcs.length) {
      out.push({ rule: 'video-captions', path, message: `${video} has no captions track, so deaf and hard-of-hearing readers miss what is said; add captions: [{ "lang": "en", "label": "English", "src": "talk.vtt" }], or set meta.silent true on a video with no speech` });
      continue;
    }
    for (const src of srcs) {
      const text = captionsText(src);
      const fault = text === null ? 'is not found in the doc\'s folder' : typeof text === 'string' ? fileFault(src, text) : null;
      if (fault) out.push({ rule: 'video-captions', path, message: `the captions file ${show(src)} of ${video} ${fault}, so its captions never show; write the file as WebVTT or SubRip, or fix the src` });
    }
  }
  return out;
}
