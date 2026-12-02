// SPDX-License-Identifier: Apache-2.0
// `portable-doc book`'s package metadata: authors, language, date and cover from the flags, else from the
// first doc's meta (meta.author or meta.authors, meta.lang, meta.date, meta.cover relative to the doc).

import fs from 'node:fs';
import path from 'node:path';
import { UsageError, readWords } from './shared.js';
import { fileImageSize } from './image-size.js';
import { pageLang } from './page-lang.js';
import { shown } from './words.js';
import { isRelative, target } from './commands/links.js';

const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
// A W3C date as dc:date takes it: a year, a month, a day, or a day and a time with its zone.
const DATE = /^\d{4}(?:-\d\d(?:-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?)?)?$/;

/**
 * Every value of the repeatable `flag` taken out of `args` (as `flag value` or `flag=value`, never after `--`):
 * { values, rest }. A missing value, or one that starts with - when not written flag=value, is a usage error.
 */
export function takeAll(args, flag) {
  const values = [];
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      rest.push(...args.slice(i));
      break;
    }
    if (arg === flag) {
      const value = args[++i];
      if (value === undefined || value === '') throw new UsageError(`${flag} needs a value`);
      if (value.startsWith('-')) throw new UsageError(`${flag} needs a value; for a value that starts with -, write ${flag}=${shown(value)}`);
      values.push(value);
    } else if (arg.startsWith(`${flag}=`)) {
      if (arg.length === flag.length + 1) throw new UsageError(`${flag} needs a value`);
      values.push(arg.slice(flag.length + 1));
    } else rest.push(arg);
  }
  return { values, rest };
}

const metaOf = (doc) => (doc !== null && typeof doc === 'object' && !Array.isArray(doc) && doc.meta !== null && typeof doc.meta === 'object' && !Array.isArray(doc.meta) ? doc.meta : {});
const named = (a) => (typeof a === 'string' ? a.trim() : a !== null && typeof a === 'object' && typeof a.name === 'string' ? a.name.trim() : '');

/** The cover at `file` as { data, media, ext, width, height }; a file that cannot be read, or is not a png or jpeg, is a usage error. */
export function readCover(file, from) {
  let size;
  let data;
  try {
    size = fileImageSize(file);
    data = fs.readFileSync(file);
  } catch (error) {
    throw new UsageError(`${from} ${shown(file)}: cannot read: ${readWords(error)}`);
  }
  if (!size || (size.type !== 'png' && size.type !== 'jpeg')) throw new UsageError(`${from} ${shown(file)} is not a png or jpeg image`);
  return { data, media: `image/${size.type}`, ext: size.type === 'png' ? '.png' : '.jpg', width: size.width, height: size.height };
}

/**
 * The book's metadata from `opts` (lang, date, cover), the `authors` given with --author, and the first doc
 * `doc` read from `file`: { authors, lang, dir, date, cover }. A bad --lang, --date or cover is a usage error;
 * a doc's meta.lang or meta.date that is not one is left out, and no author is fine.
 */
export function bookMeta(opts, authors, doc, file) {
  const meta = metaOf(doc);
  if (authors.some((a) => a.trim() === '')) throw new UsageError('--author takes a name');
  if (opts.lang !== undefined && !LANG.test(opts.lang)) throw new UsageError(`--lang takes a language tag, such as en or nb-NO, not ${shown(opts.lang)}`);
  if (opts.date !== undefined && !DATE.test(opts.date)) throw new UsageError(`--date takes a date such as 2026-12-02, not ${shown(opts.date)}`);
  const fromMeta = Array.isArray(meta.authors) ? meta.authors.map(named) : [named(meta.author)];
  const { lang: docLang, dir } = pageLang(doc);
  const date = opts.date ?? (typeof meta.date === 'string' && DATE.test(meta.date.trim()) ? meta.date.trim() : undefined);
  let cover = null;
  if (opts.cover !== undefined) cover = readCover(opts.cover, '--cover');
  else if (typeof meta.cover === 'string' && meta.cover.trim() !== '') {
    if (!isRelative(meta.cover.trim())) throw new UsageError(`${shown(file)}: meta.cover ${shown(meta.cover)} is not a local file; give --cover`);
    cover = readCover(path.resolve(path.dirname(file), target(meta.cover.trim())), `${shown(file)}: meta.cover`);
  }
  return {
    authors: authors.length ? authors.map((a) => a.trim()) : fromMeta.filter(Boolean),
    lang: opts.lang ?? docLang ?? 'en',
    dir: opts.lang !== undefined && opts.lang !== docLang ? undefined : dir,
    ...(date ? { date } : {}),
    cover,
  };
}
