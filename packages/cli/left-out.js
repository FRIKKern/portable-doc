// SPDX-License-Identifier: Apache-2.0
// The files of a folder that are never looked at, as their name or ending is none that is read there: how they are told to the
// author, by import, convert and the playground alike. Which files are read is decided elsewhere (filesUnder, file-types.js), and
// those that are looked at and refused are refused-files.js's. Nothing here imports a node: module: the playground bundles it.
import { shown } from './shown.js';

// What no author put there to be read, passed over without a word: what a system or git keeps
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

// Hidden folders that a tool keeps its own things in: passed over without a word. Any other may hold what an author wrote.
const TOOLS = new Set(
  (
    'git svn hg bzr jj github gitlab gitea circleci obsidian trash vscode idea vs zed cursor claude cache npm yarn pnpm-store venv tox mypy_cache pytest_cache ruff_cache ipynb_checkpoints ' +
    'next nuxt output svelte-kit astro docusaurus vuepress vitepress jekyll-cache sass-cache parcel-cache turbo vercel netlify wrangler terraform gradle husky devcontainer changeset storybook direnv barkpark ' +
    'zk foam trashes spotlight-v100 fseventsd temporaryitems documentrevisions-v100 appledouble stfolder stversions dropbox.cache'
  ).split(' ').map((name) => `.${name}`),
);
/** What kind of folder a name is: 'tool' is passed over, 'hidden' is counted and not named, '' is a folder like any other. */
export const folderKind = (name) => (name === 'node_modules' || TOOLS.has(name.toLowerCase()) ? 'tool' : name.startsWith('.') ? 'hidden' : '');

const several = (n, one, more) => `${n} ${n === 1 ? one : more}`;

/**
 * What is said of the files in a folder that are not looked at, `files` and `links` each by its path from it: { said, named },
 * `said` '' when there is nothing to say, else such as "3 files with a name or an ending that is not read from a folder (a, b, c)",
 * links and hidden folders (`hidden`, how many) counted by themselves, pictures and the like by their number alone. `named`: whether
 * any file is named. `reader` ends the first part: why they are not read.
 */
export function leftOut(files, reader = 'with a name or an ending that is not read from a folder', { links = [], hidden = 0 } = {}) {
  const kept = (paths) => paths.filter((path) => {
    const parts = path.split(/[/\\]/);
    return !NOISE.test(parts.at(-1)) && !parts.some((part, i) => folderKind(part) === 'tool' && (i < parts.length - 1 || paths === links));
  });
  const [all, out] = [kept(files), kept(links)];
  const named = all.filter((path) => !MEDIA.test(path));
  const media = all.length - named.length;
  const said = [
    named.length ? `${several(named.length, 'file', 'files')} ${reader} (${firstThree(named)})` : '',
    out.length ? `${several(out.length, 'link that is', 'links that are')} not followed (${firstThree(out)})` : '',
    media ? several(media, 'picture or other media file', 'pictures or other media files') : '',
    hidden ? several(hidden, 'hidden folder', 'hidden folders') : '',
  ].filter(Boolean);
  return { said: said.length > 1 ? `${said.slice(0, -1).join(', ')}, and ${said.at(-1)}` : said.join(''), named: named.length > 0 };
}
