// SPDX-License-Identifier: Apache-2.0
// The import_html tool's work: HTML an agent already holds as { doc, notices }, the blocks
// readHtml gives, the title from <title> or the first h1, meta as import maps a page's head, and one
// notice per element kind the import dropped. Nothing is fetched: base_url only rewrites the
// relative addresses in the result, as `portable-doc import <address>` does after its fetch.

import { importMeta, pageMeta, readHtml } from '@portable-doc/text';
import { fullAddresses } from '../cli/import-url.js';

/** The code of the notice that the import left out every element of one kind. */
export const ELEMENT_DROPPED = 'element_dropped';

// A language tag, as pageLang reads meta.lang.
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
// Hidden text readHtml skips to its close tag; script and style also give a notice.
const HIDDEN = new Set(['script', 'style', 'template', 'title']);
const DROPPED = { script: 'its code', style: 'its CSS', form: 'its fields (its words stay)', iframe: 'the page it frames' };
const TAG = /<!--|<(script|style|template|title|form|iframe)(?=[\s/>])/gi;
// How much of one tag is read for an attribute, so a huge unclosed tag stays linear.
const TAG_READ = 2048;
const MAX_HOSTS = 20;

const lineAt = (s, at) => s.slice(0, at).split('\n').length;

function attr(s, at, name) {
  const gt = s.indexOf('>', at);
  const tag = s.slice(at, Math.min(gt === -1 ? s.length : gt, at + TAG_READ));
  const m = new RegExp(String.raw`\s${name}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`, 'i').exec(tag);
  return { value: m ? (m[1] ?? m[2] ?? m[3]) : undefined, end: gt };
}

const hostOf = (src) => {
  try {
    const url = new URL(String(src ?? '').trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** One element_dropped notice per kind (script, style, form, iframe) the page holds, comments and hidden text skipped. */
export function droppedNotices(s) {
  const lower = s.toLowerCase();
  const seen = new Map();
  TAG.lastIndex = 0;
  for (let m = TAG.exec(s); m; m = TAG.exec(s)) {
    if (!m[1]) {
      const end = s.indexOf('-->', m.index + 4);
      if (end === -1) break;
      TAG.lastIndex = end + 3;
      continue;
    }
    const name = m[1].toLowerCase();
    if (DROPPED[name]) {
      const kind = seen.get(name) ?? { count: 0, line: lineAt(s, m.index), hosts: new Set() };
      kind.count += 1;
      seen.set(name, kind);
      if (name === 'iframe') {
        const host = hostOf(attr(s, m.index, 'src').value);
        if (host && kind.hosts.size < MAX_HOSTS) kind.hosts.add(host);
      }
    }
    if (HIDDEN.has(name)) {
      const stop = lower.indexOf(`</${name}`, TAG.lastIndex);
      if (stop === -1) break;
      TAG.lastIndex = stop + 2;
    }
  }
  return [...seen].map(([element, { count, line, hosts }]) => ({
    code: ELEMENT_DROPPED,
    path: '/blocks',
    line,
    element,
    count,
    ...(hosts.size ? { hosts: [...hosts] } : {}),
    fix: `the import leaves out ${DROPPED[element]}`,
  }));
}

/** The page's <html lang>, when it is a language tag. */
function langOf(s) {
  const at = s.search(/<html(?=[\s/>])/i);
  if (at === -1) return undefined;
  const lang = attr(s, at, 'lang').value?.trim();
  return lang && LANG.test(lang) ? lang : undefined;
}

// The words of a heading's content, white space run together.
const words = (v) => (Array.isArray(v) ? v.map(words).join('') : v && typeof v === 'object' ? (typeof v.value === 'string' ? v.value : words(v.children ?? v.content)) : '');

/**
 * HTML as { doc, notices }: doc { title?, meta?, blocks }, its blocks readHtml's, its
 * title the <title> or else the first top-level h1's words; with `base`, each relative link and
 * image address made full against it; with `wholePage`, all of the page, not only its article.
 * Fetches nothing.
 */
export function importHtml(html, base, wholePage = false) {
  const { blocks, notices, title } = readHtml(html, { wholePage });
  const h1 = blocks.find((b) => b.type === 'heading' && b.level === 1);
  const named = title || (h1 ? words(h1.content).replace(/\s+/g, ' ').trim() : '');
  const head = pageMeta(html);
  const doc = { ...importMeta({ title: named, ...head, lang: langOf(html) ?? head.lang }), blocks };
  if (base) fullAddresses(doc, base);
  const all = [...notices, ...droppedNotices(html)].sort((a, b) => a.line - b.line);
  return { doc, notices: all };
}
