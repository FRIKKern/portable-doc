// SPDX-License-Identifier: Apache-2.0
// fromHerokuApp: a Heroku app.json manifest (JSON text) as an app setup doc.
//   name           the doc's title (else the file's name); keywords, its tags
//   intro          the description, then the website and repository as links and the logo as an image
//   Environment    a table: name, required (yes unless required is false), description, default, generator
//   Add-ons        a table: plan, as, and the options' keys by name only
//   Buildpacks     a list of each buildpack's URL, as text
//   Formation      a table: process type, quantity, size
//   Scripts        a table of postdeploy and pr-predestroy, each command as code
// Hidden: a URL's user and password, and a value whose name holds KEY, TOKEN, SECRET or PASSWORD, are
// shown as (hidden). Text only: nothing is deployed, provisioned, run or fetched. All the work is drawn
// from the import's work meter (import-work.js); where it runs out the rest is left out, said in a last
// paragraph and the budget notice.

import { hideSecrets } from './composer-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const ROOT_BYTES = 16_384;
// The keys Heroku's app.json schema names; a root with any other key (a doc's blocks, a package.json's
// version) is not taken.
const KEYS = new Set(['name', 'description', 'keywords', 'website', 'repository', 'logo', 'success_url', 'scripts', 'env', 'formation', 'image', 'addons', 'buildpacks', 'environments', 'stack']);
const SECRET = /KEY|TOKEN|SECRET|PASSWORD/i;
const HIDDEN = '(hidden)';
const SCRIPTS = ['postdeploy', 'pr-predestroy'];
const CUT = "The rest of this app.json was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? `${v}` : '');
const t = (value) => [{ type: 'text', value }];
const para = (content) => ({ type: 'paragraph', content: typeof content === 'string' ? t(content) : content });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a Heroku app.json: ${message}` } });

/** True when the first 16 kB of `text` are a JSON object of app.json keys only, with env, addons, buildpacks, formation or scripts.postdeploy. */
export function herokuAppRoot(text) {
  const s = (typeof text === 'string' ? text : '').slice(0, ROOT_BYTES);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  const keys = new Set();
  let depth = 0;
  let last = '';
  let postdeploy = false;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(?:\s*:\s*"(?:[^"\\]|\\.)*")?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1) keys.add((last = m[1]));
    else if (depth === 2 && last === 'scripts' && m[1] === 'postdeploy') postdeploy = true;
  }
  return [...keys].every((k) => KEYS.has(k)) && (['env', 'addons', 'buildpacks', 'formation'].some((k) => keys.has(k)) || postdeploy);
}

/**
 * An app.json (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when it has no
 * name. Text that is not JSON, or not an object, gives { doc: null, notices: [], failure }. `limits` are
 * the import's. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromHerokuApp(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ ...(title ? { title } : {}), blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let app;
  try {
    app = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(app)) return fail('its root is not an object');

  const blocks = [];
  const words = (v) => (meter.spend(str(v).length) ? hideSecrets(str(v).replace(/\s+/g, ' ').trim()) : '');
  const cell = (v, w = words(v)) => (w ? t(w) : []);
  const code = (v) => (str(v) && meter.spend(str(v).length) ? [{ type: 'code', value: hideSecrets(str(v)) }] : []);
  // A secret-named value as (hidden), else its words.
  const value = (name, v) => (str(v) && SECRET.test(name) ? t(HIDDEN) : cell(v));
  const section = (label) => !meter.over && blocks.push({ type: 'heading', level: 2, content: t(label) });
  // A table: each row's cells charged before it is made.
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) {
      if (!meter.spend(head.length * CELL_WORK)) break;
      out.push(row(r));
    }
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
  };
  // An object's entries or a list's items, each charged before it is taken.
  const entries = (v) => {
    const out = [];
    if (Array.isArray(v)) for (let i = 0; i < v.length && meter.spend(CELL_WORK); i++) out.push([`${i}`, v[i]]);
    else if (isObject(v)) for (const key in v) { if (!meter.spend(CELL_WORK)) break; out.push([key, v[key]]); }
    return out;
  };
  // An http(s) address as a link when no credential had to be hidden from it, else its words.
  const link = (v) => {
    const shown = words(v);
    const href = shown === str(v).trim() && /^https?:\/\//i.test(shown) ? safeUrl(shown) : null;
    return href ? [{ type: 'link', href, children: t(shown) }] : shown ? t(shown) : [];
  };

  const tags = Array.isArray(app.keywords) && meter.spend(app.keywords.length * CELL_WORK) ? app.keywords.filter((k) => typeof k === 'string' && k.trim()).map((k) => k.trim()) : [];
  const about = words(app.description);
  if (about) blocks.push(para(about));
  const intro = [['Website', app.website], ['Repository', app.repository]].map(([label, v]) => [label, link(v)]).filter(([, l]) => l.length);
  if (intro.length) blocks.push(para(intro.flatMap(([label, l], i) => [...t(`${i ? ' · ' : ''}${label}: `), ...l])));
  const logo = str(app.logo).trim();
  if (/^https?:\/\//i.test(logo) && hideSecrets(logo) === logo && safeImageUrl(logo) && meter.spend(logo.length)) blocks.push({ type: 'image', src: safeImageUrl(logo), alt: 'Logo' });

  const env = entries(app.env);
  if (env.length && !meter.over) {
    section('Environment');
    table(['Name', 'Required', 'Description', 'Default', 'Generator'], env, ([name, v]) => {
      const e = isObject(v) ? v : { value: v };
      return [[{ type: 'code', value: name }], t(e.required === false ? 'no' : 'yes'), cell(e.description), value(name, e.value), cell(e.generator)];
    });
  }

  const addons = entries(app.addons);
  if (addons.length && !meter.over) {
    section('Add-ons');
    table(['Plan', 'As', 'Options'], addons, ([, a]) => (isObject(a) ? [cell(a.plan), cell(a.as), cell(entries(a.options).map(([k]) => k).join(', '))] : [cell(a), [], []]));
  }

  const packs = entries(app.buildpacks).map(([, b]) => cell(isObject(b) ? b.url : b)).filter((c) => c.length);
  if (packs.length && !meter.over) {
    section('Buildpacks');
    blocks.push({ type: 'list', ordered: false, items: packs.map((content) => ({ content })) });
  }

  const formation = isObject(app.formation) ? entries(app.formation) : [];
  if (formation.length && !meter.over) {
    section('Formation');
    table(['Process type', 'Quantity', 'Size'], formation, ([type, f]) => [[{ type: 'code', value: str(type) }], cell(isObject(f) ? f.quantity : ''), cell(isObject(f) ? f.size : '')]);
  }

  const scripts = isObject(app.scripts) ? SCRIPTS.filter((k) => Object.hasOwn(app.scripts, k)).map((k) => [k, isObject(app.scripts[k]) ? app.scripts[k].command : app.scripts[k]]) : [];
  if (scripts.some(([, c]) => str(c)) && !meter.over) {
    section('Scripts');
    table(['Script', 'Runs'], scripts, ([name, c]) => [[{ type: 'code', value: name }], code(c)]);
  }

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  const name = words(app.name);
  return { doc: importMeta({ ...(name || title ? { title: name || title } : {}), ...(tags.length ? { meta: { tags } } : {}), blocks }), notices };
}
