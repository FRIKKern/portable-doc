// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format html --template page.html`: a team's own HTML page filled with the doc.
// {{title}}, {{body}}, {{contents}}, {{lang}}, {{dir}}, {{description}}, {{date}}, {{social}} and {{meta.key}}
// for each string meta key, {{themeCss}}, {{updated}} and {{editUrl}}; every value is HTML-escaped but body, contents, social and themeCss.

import { toExcerpt } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { outline } from './commands/outline.js';
import { pageLang } from './page-lang.js';
import { socialTags } from './social-meta.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// An anchor as a link target: whitespace, which would end it, percent-encoded.
const href = (id) => `#${id.replace(/\s/g, encodeURIComponent)}`;
const PLACE = /\{\{\s*([^{}\s]+)\s*\}\}/g;
const BUILT_IN = ['title', 'body', 'contents', 'lang', 'dir', 'description', 'date', 'social', 'themeCss', 'updated', 'editUrl'];

const metaOf = (doc) => (doc !== null && typeof doc === 'object' && !Array.isArray(doc) && doc.meta !== null && typeof doc.meta === 'object' && !Array.isArray(doc.meta) ? doc.meta : {});
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc !== null && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : []);

/** A nested <ul> linking each heading (nested ones too) to its --heading-ids anchor; '' for a doc with none. */
export function contentsList(blocks) {
  const heads = outline(blocks);
  const ids = anchors(heads);
  let out = '';
  const open = [];
  heads.forEach((h, i) => {
    if (!open.length || h.level > open.at(-1)) {
      out += '<ul>';
      open.push(h.level);
    } else {
      while (open.length > 1 && h.level < open.at(-1)) {
        out += '</li></ul>';
        open.pop();
      }
      out += '</li>';
    }
    out += `<li><a href="${esc(href(ids[i]))}">${esc(h.text || ids[i])}</a>`;
  });
  return out + '</li></ul>'.repeat(open.length);
}

/** Each name a template may hold for `doc`, built-in ones first, then meta.<key> for each string meta value. */
export const templateNames = (doc) => [...BUILT_IN, ...Object.entries(metaOf(doc)).filter(([, v]) => typeof v === 'string').map(([k]) => `meta.${k}`)];

/** The names in `template` that `doc` gives no value, in order, each once. */
export function unknownNames(template, doc) {
  const names = new Set(templateNames(doc));
  return [...new Set([...template.matchAll(PLACE)].map((m) => m[1]).filter((n) => !names.has(n)))];
}

/**
 * `template` with each {{name}} filled from `doc`: `title` (as the page should show it), `body` (the doc's
 * html, rendered with heading ids). lang is meta.lang or en, dir meta.dir or empty (as --standalone reads
 * them), description the doc's first 160 characters, date meta.date or empty, social the og: and twitter:
 * tags (socialTags, with `base` and `output`), themeCss the --theme sheet and --css file (CSS, not escaped),
 * updated and editUrl page-footer.js's (already escaped; '' under --no-footer). One pass, so a value holding {{...}} is left as it is. A name
 * the doc has no value for is left as written; unknownNames lists them.
 */
export function fillTemplate(template, { doc, title, body, base, output, themeCss = '', updated = '', editUrl = '' }) {
  const meta = metaOf(doc);
  const { lang = 'en', dir = '' } = pageLang(doc);
  const values = {
    title: esc(title),
    body,
    contents: contentsList(blocksOf(doc)),
    lang: esc(lang),
    dir: esc(dir),
    description: esc(toExcerpt(blocksOf(doc), { chars: 160 })),
    date: esc(typeof meta.date === 'string' ? meta.date : ''),
    social: socialTags(doc, { title, base, output }),
    themeCss,
    updated,
    editUrl,
  };
  for (const [k, v] of Object.entries(meta)) if (typeof v === 'string') values[`meta.${k}`] = esc(v);
  return template.replace(PLACE, (all, name) => (Object.hasOwn(values, name) ? values[name] : all));
}

/** True when `template` holds a {{social}} slot. */
export const hasSocialSlot = (template) => [...template.matchAll(PLACE)].some((m) => m[1] === 'social');

/** `page` with `tags` written just before its first </head>; null when it has none. */
export function intoHead(page, tags) {
  const at = page.search(/<\/head\s*>/i);
  return at === -1 ? null : `${page.slice(0, at)}${tags}\n${page.slice(at)}`;
}
