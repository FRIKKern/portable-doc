// SPDX-License-Identifier: Apache-2.0
// The files of a folder that are never looked at, as their name or ending is none that is read there: how they are told to the
// author, by import, convert and the playground alike. Which files are read is decided elsewhere (filesUnder, file-types.js), and
// those that are looked at and refused are refused-files.js's. Nothing here imports a node: module: the playground bundles it.
import { shown } from './shown.js';

// What no author put there to be read, passed over without a word: hidden folders and node_modules, what a system or git keeps
// beside the files, and an editor's own copy of an open file.
const NOISE = /^(?:\.ds_store|\.localized|icon\r|\._.*|thumbs\.db|ehthumbs\.db|desktop\.ini|\.git(?:ignore|attributes|modules|keep)?|\.keep|~\$.*|\.~lock\..*|\.#.*|#.*#|.*~|.*\.sw[op])$/i;
// Pictures, sound, film and fonts: nobody expects words from them, so they are counted and not named.
const MEDIA = /\.(?:png|apng|jpe?g|jfif|gif|webp|avif|svgz?|ico|bmp|tiff?|hei[cf]|mp3|wav|og[agv]|opus|m4a|flac|aac|mp4|m4v|mov|avi|webm|mkv|woff2?|ttf|otf|eot)$/i;

const LONGEST = 60;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** A file's name or path in a sentence: safe to print, and a long one with … for its middle, so its end can still be told. */
export function shortName(path) {
  const name = shown(path);
  if (name.length <= LONGEST) return name;
  // A name may be any length; only its two ends are looked at.
  const signs = (part) => Array.from(segmenter.segment(part), (one) => one.segment);
  const take = (list) => {
    let out = 0;
    let length = 0;
    while (out < list.length && length + list[out].length <= LONGEST / 2) length += list[out++].length;
    return out;
  };
  const [start, end] = [signs(name.slice(0, LONGEST)), signs(name.slice(-LONGEST))];
  return `${start.slice(0, take(start)).join('')}…${end.slice(end.length - take(end.toReversed())).join('')}`;
}

/** The first three of `paths` by name, and how many more there are. */
export const firstThree = (paths) => `${paths.slice(0, 3).map(shortName).join(', ')}${paths.length > 3 ? ` and ${paths.length - 3} more` : ''}`;

/**
 * What is said of `paths`, the files in a folder that are not looked at, each by its path from it: { said, named }, `said` '' when
 * there is nothing to say, else such as "3 files with a name or an ending that is not read from a folder (a, b, c)", pictures and
 * the like by their number alone, and `named` whether any file is named. `reader` ends the first part: who does not read them.
 */
export function leftOut(paths, reader = 'is not read from a folder') {
  const kept = paths.filter((path) => {
    const parts = path.split(/[/\\]/);
    return !NOISE.test(parts.at(-1)) && !parts.slice(0, -1).some((part) => part.startsWith('.') || part === 'node_modules');
  });
  const files = kept.filter((path) => !MEDIA.test(path));
  const media = kept.length - files.length;
  const said = [
    files.length ? `${files.length} ${files.length === 1 ? 'file' : 'files'} with a name or an ending that ${reader} (${firstThree(files)})` : '',
    media ? `${media} ${media === 1 ? 'picture or other media file' : 'pictures or other media files'}` : '',
  ].filter(Boolean).join(', and ');
  return { said, named: files.length > 0 };
}
