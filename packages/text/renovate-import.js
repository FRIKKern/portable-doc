// SPDX-License-Identifier: Apache-2.0
// fromRenovate: a Renovate config (renovate.json or .renovaterc, JSON with comments and trailing commas) as a
// dependency update policy doc, titled by its file name:
//   facts          a table: extends presets, timezone, schedule as written and in words, automerge,
//                  rangeStrategy, prConcurrentLimit, labels and lock file maintenance
//   Package rules  a table in the file's order: its match* matchers as code and its effect (automerge,
//                  disabled, group, schedule, labels, range), under a line saying later rules win
//   Grouping       each group name and the rules that make it, and the group: presets
//   Host rules     a table by host: its type and settings, a token, password or encrypted value (hidden)
//   Other settings their names only
// Hidden: a URL's user and password, and a value whose name holds KEY, TOKEN, SECRET or PASSWORD (composer-import's
// hideSecrets, the one redaction the package importers share). Text only: Renovate never runs, no preset is fetched
// or resolved, no file is read. All the work is drawn from the import's work meter (import-work.js); where it runs
// out the rest is left out, said in a last paragraph and the budget notice.

import { hideSecrets } from './composer-import.js';
import { describe } from './crontab-import.js';
import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { numberText } from './number-text.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const ROOT_BYTES = 16_384;
const SCHEMA = /^https?:\/\/docs\.renovatebot\.com\/renovate-schema\.json$/i;
// The first preset of a Renovate extends list: config:recommended, :semanticCommits, group:…, github>org/repo.
const PRESET = /^(?:config|group|schedule|helpers|npm|docker|workarounds|replacements|monorepo|packages|customManagers|regexManagers|security|mergeConfidence|default|preview):|^:[A-Za-z]|^(?:github|gitlab|gitea|bitbucket|local)>/;
// (hidden): a name that is an address whose password was hidden may have held one of these words.
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|\(hidden\)/i;
const HOST_SECRET = /KEY|TOKEN|SECRET|PASSWORD|ENCRYPTED|\(hidden\)/i;
const HOST_NAMES = ['matchHost', 'hostName', 'domainName', 'baseUrl'];
const SHOWN = ['$schema', 'extends', 'timezone', 'schedule', 'automerge', 'automergeType', 'rangeStrategy', 'prConcurrentLimit', 'labels', 'lockFileMaintenance', 'packageRules', 'hostRules', 'groupName'];
const HIDDEN = '(hidden)';
const CUT = "The rest of this Renovate config was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a Renovate config: ${message}` } });
const SPACE = new Set([' ', '\t', '\n', '\r']);

/** `text` with its // and /* comments and its trailing commas taken out, strings left whole; null when a /* is never closed. One pass. */
export function stripJsonc(text) {
  const cuts = [];
  let comma = -1;
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      comma = -1;
      i = j + 1;
    } else if (c === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
      let end = text[i + 1] === '/' ? text.indexOf('\n', i) : text.indexOf('*/', i + 2);
      if (end === -1 && text[i + 1] === '*') return null;
      end = end === -1 ? text.length : text[i + 1] === '*' ? end + 2 : end;
      cuts.push([i, end]);
      i = end;
    } else {
      if ((c === '}' || c === ']') && comma !== -1) cuts.push([comma, comma + 1]);
      if (!SPACE.has(c)) comma = c === ',' ? i : -1;
      i++;
    }
  }
  if (!cuts.length) return text;
  cuts.sort((a, b) => a[0] - b[0]);
  let out = '';
  let from = 0;
  for (const [a, b] of cuts) {
    out += `${text.slice(from, a)} `;
    from = b;
  }
  return out + text.slice(from);
}

/** True when the first 16 kB of `text` are a JSON(C) object with a Renovate $schema, a packageRules key or an extends list opening with a Renovate preset. */
export function renovateRoot(text) {
  const head = str(text).slice(0, ROOT_BYTES);
  const s = stripJsonc(head) ?? head;
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  let depth = 0;
  let key = '';
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(?:\s*:\s*"((?:[^"\\]|\\.)*)")?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1) {
      key = m[1];
      if ((key === '$schema' && SCHEMA.test(m[2] ?? '')) || key === 'packageRules') return true;
    } else if (depth === 2 && key === 'extends') {
      if (PRESET.test(m[1])) return true;
      key = '';
    }
  }
  return false;
}

/**
 * A Renovate config (JSON text, comments and trailing commas allowed) as { doc, notices }, by the rules above;
 * `title` the doc's title (its file name). Text that is not JSON, or not an object, gives { doc: null, notices: [],
 * failure }. `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromRenovate(text, limits, options) {
  return maskedDoc(read, text, limits, options, { units: 'escaped' });
}

function read(text, limits, { title = 'renovate.json' } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ title, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  const body = stripJsonc(src);
  if (body === null) return fail('a /* comment is never closed');
  let cfg;
  try {
    cfg = JSON.parse(body);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(cfg)) return fail('its root is not an object');

  const blocks = [];
  // A value as words: a string, a number or yes/no, or a list's strings joined; each charged before it is read.
  const plain = (v) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'number' ? numberText(v) : Array.isArray(v) ? (meter.spend(v.length) ? v.filter((x) => typeof x === 'string').join(', ') : '') : str(v));
  const words = (v) => {
    const s = plain(v);
    return s && meter.spend(s.length) ? hideSecrets(s.replace(/\s+/g, ' ').trim()) : '';
  };
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
  const code = (s) => (s && meter.spend(s.length) ? [{ type: 'code', value: hideSecrets(s, { code: true }) }] : []);
  const codes = (list) => list.flatMap((s, i) => [...(i ? t(', ') : []), ...code(s)]);
  const strings = (v) => (Array.isArray(v) ? (meter.spend(v.length) ? v.filter((x) => typeof x === 'string') : []) : typeof v === 'string' ? [v] : []);
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) {
      if (!meter.spend(head.length * CELL_WORK)) break;
      out.push(row(r));
    }
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
  };
  const entries = (v) => {
    const out = [];
    if (!isObject(v)) return out;
    for (const key in v) {
      if (!meter.spend(CELL_WORK)) break;
      out.push([key, v[key]]);
    }
    return out;
  };
  const section = (value) => !meter.over && blocks.push({ type: 'heading', level: 2, content: t(value) });

  // A schedule entry in words: cron's five fields described, Renovate's own words (before 6am on monday) as they are.
  const inWords = (s) => {
    const parts = s.trim().split(/\s+/);
    const cron = parts.length === 5 && parts.every((p) => /^[\d*,/a-z-]+$/i.test(p)) ? describe(parts, meter) : null;
    return cron?.words ?? s.trim();
  };
  const schedule = strings(cfg.schedule);
  const lfm = isObject(cfg.lockFileMaintenance) ? cfg.lockFileMaintenance : null;
  const lfmSchedule = lfm ? strings(lfm.schedule) : [];
  const limit = typeof cfg.prConcurrentLimit === 'number' ? `${cfg.prConcurrentLimit}${cfg.prConcurrentLimit === 0 ? ' (no limit)' : ''}` : '';
  const facts = [
    ['extends', codes(strings(cfg.extends))],
    ['timezone', cell(cfg.timezone)],
    ['schedule', codes(schedule)],
    ['schedule in words', cell(schedule.map(inWords).join('; '))],
    ['automerge', cell(typeof cfg.automerge === 'boolean' ? `${plain(cfg.automerge)}${str(cfg.automergeType) ? ` (${cfg.automergeType})` : ''}` : '')],
    ['rangeStrategy', code(str(cfg.rangeStrategy))],
    ['prConcurrentLimit', cell(limit)],
    ['labels', cell(cfg.labels)],
    ['lock file maintenance', cell(lfm ? `${lfm.enabled === true ? 'on' : 'off'}${lfmSchedule.length ? `, ${lfmSchedule.map(inWords).join('; ')}` : ''}${lfm.automerge === true ? ', automerged' : ''}` : '')],
  ].filter(([, value]) => value.length);
  table(['Setting', 'Value'], facts, ([key, value]) => [t(key), value]);

  const rules = Array.isArray(cfg.packageRules) && meter.spend(cfg.packageRules.length) ? cfg.packageRules : [];
  const groups = new Map(str(cfg.groupName) ? [[cfg.groupName, ['every package']]] : []);
  if (rules.length && !meter.over) {
    section('Package rules');
    blocks.push(para('Rules apply in this order: where two rules match a package, the later one wins.'));
    let n = 0;
    table(['#', 'Matches', 'Effect'], rules, (rule) => {
      n++;
      const all = entries(rule);
      const matches = all.filter(([k]) => k.startsWith('match')).flatMap(([k, v], i) => [...(i ? t('; ') : []), ...code(SECRET.test(k) ? `${k}: ${HIDDEN}` : `${k}: ${plain(v)}`)]);
      const effect = [];
      for (const [k, v] of all) {
        if (k === 'automerge' && typeof v === 'boolean') effect.push(v ? 'automerge' : 'no automerge');
        else if (k === 'enabled' && v === false) effect.push('disabled');
        else if (k === 'groupName' && str(v)) {
          effect.push(`group "${v}"`);
          groups.set(v, [...(groups.get(v) ?? []), `rule ${n}`]);
        } else if (k === 'schedule') effect.push(`schedule ${strings(v).map(inWords).join('; ')}`);
        else if (k === 'labels' || k === 'addLabels') effect.push(`${k === 'labels' ? 'labels' : 'adds labels'} ${plain(v)}`);
        else if (k === 'rangeStrategy' && str(v)) effect.push(`range ${v}`);
      }
      return [t(numberText(n)), matches, cell(effect.join('; '))];
    });
  }

  const presets = strings(cfg.extends).filter((p) => p.startsWith('group:'));
  if ((groups.size || presets.length) && !meter.over) {
    section('Grouping');
    const items = [...groups].map(([name, from]) => ({ content: [...cell(name), ...t(`: ${from.join(', ')}`)] }));
    for (const p of presets) items.push({ content: [...code(p), ...t(': a preset, not read')] });
    blocks.push({ type: 'list', ordered: false, items });
  }

  const hosts = Array.isArray(cfg.hostRules) && meter.spend(cfg.hostRules.length) ? cfg.hostRules.filter(isObject) : [];
  if (hosts.length && !meter.over) {
    section('Host rules');
    table(['Host', 'Type', 'Settings'], hosts, (rule) => {
      const all = entries(rule);
      const raw = str(HOST_NAMES.map((k) => rule[k]).find((v) => typeof v === 'string'));
      const host = words(raw);
      const href = host === raw && !host.includes(HIDDEN) && /^https?:/i.test(host) ? safeUrl(host) : null;
      const settings = all.filter(([k]) => !HOST_NAMES.includes(k) && k !== 'hostType').map(([k, v]) => (HOST_SECRET.test(k) ? `${k}: ${HIDDEN}` : isObject(v) || Array.isArray(v) ? k : `${k}: ${words(v)}`));
      return [href ? [{ type: 'link', href, children: t(host) }] : host ? t(host) : t('(any host)'), cell(rule.hostType), cell(settings.join(', '))];
    });
  }

  const other = entries(cfg).map(([k]) => k).filter((k) => !SHOWN.includes(k));
  if (other.length && !meter.over) blocks.push(para(`Other settings: ${words(other.join(', '))}`));

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ title, blocks }), notices };
}
