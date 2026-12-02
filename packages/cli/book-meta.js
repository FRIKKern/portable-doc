// SPDX-License-Identifier: Apache-2.0
// What `portable-doc book` puts in the package besides the chapters: writers, language, direction, date and cover,
// from the flags, else from the first doc's meta.

import fs from 'node:fs';
import path from 'node:path';
import { UsageError } from './shared.js';
import { fileImageSize } from './image-size.js';
import { pageLang } from './page-lang.js';
import { shown } from './words.js';
import { isRelative, target } from './commands/links.js';

const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
const DATE = /^\d{4}(?:-\d\d(?:-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?)?)?$/;
const MEDIA = { png: 'image/png', jpeg: 'image/jpeg' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const metaOf = (doc) => (isMap(doc) && isMap(doc.meta) ? doc.meta : {});
const names = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((n) => typeof n === 'string') : []).map((n) => n.trim()).filter(Boolean);

/** `args` with every --author taken out, and the names given: { rest, authors }. --author may come any number of times. */
export function takeAuthors(args) {
  const rest = [];
  const authors = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      rest.push(...args.slice(i));
      break;
    }
    if (arg !== '--author' && !arg.startsWith('--author=')) {
      rest.push(arg);
      continue;
    }
    const inline = arg === '--author' ? undefined : arg.slice('--author='.length);
    const value = inline ?? args[++i];
    if (value === undefined || value.trim() === '') throw new UsageError('--author needs a name');
    if (inline === undefined && value.startsWith('-')) throw new UsageError(`--author needs a value; for a value that starts with -, write --author=${shown(value)}`);
    authors.push(value.trim());
  }
  return { rest, authors };
}

// The cover at `at`, packed as images/cover.png or .jpg: { name, data, media, width, height }; null when not a readable png or jpeg.
function readCover(at) {
  let size;
  try {
    size = fileImageSize(at);
  } catch {
    return null;
  }
  if (!size || !MEDIA[size.type]) return null;
  return { name: `images/cover.${size.type === 'png' ? 'png' : 'jpg'}`, data: fs.readFileSync(at), media: MEDIA[size.type], width: size.width, height: size.height };
}

/**
 * The book's { authors, lang, dir, date, cover } from `opts` (lang, date, cover, with `authors` from takeAuthors),
 * else from the first doc's meta: author or authors, lang, dir, date, cover (a path from the doc's folder).
 * A flag's bad value throws UsageError. A meta cover that is a web address is left out with a `note` for stderr;
 * one that is not a readable png or jpeg gives { error }.
 */
export function bookMeta({ doc, file }, opts) {
  if (opts.lang !== undefined && !LANG.test(opts.lang)) throw new UsageError(`--lang takes a language tag, such as nb or en-GB, not ${shown(opts.lang)}`);
  if (opts.date !== undefined && !DATE.test(opts.date)) throw new UsageError(`--date takes a date, such as 2026 or 2026-12-02, not ${shown(opts.date)}`);
  const meta = metaOf(doc);
  const page = pageLang(doc);
  const authors = opts.authors?.length ? opts.authors : names(meta.author).length ? names(meta.author) : names(meta.authors);
  const lang = opts.lang ?? page.lang ?? 'en';
  const date = opts.date ?? (typeof meta.date === 'string' && DATE.test(meta.date) ? meta.date : undefined);
  let cover = null;
  let note;
  if (opts.cover !== undefined) {
    cover = readCover(opts.cover);
    if (!cover) throw new UsageError(`--cover ${shown(opts.cover)} is not a readable png or jpeg`);
  } else if (typeof meta.cover === 'string' && meta.cover.trim() !== '') {
    if (!isRelative(meta.cover)) note = `${shown(file)}: meta.cover ${shown(meta.cover)} is not a file beside the doc; the book has no cover\n`;
    else {
      cover = readCover(path.resolve(path.dirname(file), target(meta.cover)));
      if (!cover) return { error: `${shown(file)}: meta.cover ${shown(meta.cover)} is not a readable png or jpeg\n` };
    }
  }
  return { authors, lang, dir: page.dir, date, cover, note };
}
