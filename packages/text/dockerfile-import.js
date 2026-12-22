// SPDX-License-Identifier: Apache-2.0
// fromDockerfile: a Dockerfile as an image reference doc. Read line by line: parser directives at the top
// (escape sets the line-continuation character), lines joined at a trailing escape, # comments inside an
// instruction dropped and # comments right above one its note, RUN/COPY/ADD heredocs passed over. Read:
// FROM (--platform, AS), ARG, ENV (both forms), LABEL, EXPOSE, VOLUME, WORKDIR, USER, ENTRYPOINT, CMD,
// HEALTHCHECK; RUN, COPY and ADD only counted per stage. Written: a Stages table, Build args, Environment
// and Labels tables (a value whose name holds KEY, TOKEN, SECRET or PASSWORD shown as "(set)"), Ports,
// Volumes, Workdir and User lines, and Entrypoint, Command and Healthcheck as code; a URL's password is
// (hidden) wherever it is shown (url-secret.js). Every line is drawn from
// the import's work meter (import-work.js) before it is read, every table before it is written. Nothing is
// run, expanded, pulled, fetched or read.

import { hideInAddresses, hideInCommand, maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { hideUrlPassword, protectUrls } from './url-secret.js';
import { safeUrl } from './util.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for an instruction this reader does not know (one per kind). */
export const UNKNOWN = 'dockerfile_unknown';
const CUT = "The rest of this Dockerfile was not read: the import's work budget ran out.";
const KNOWN = new Set(['SHELL', 'ONBUILD', 'STOPSIGNAL', 'MAINTAINER']);
// (hidden): a name that is an address whose password was hidden may have held one of these words.
const HIDDEN = /KEY|TOKEN|SECRET|PASSWORD|\(hidden\)/i;
const CODE = { ENTRYPOINT: 'Entrypoint', CMD: 'Command', HEALTHCHECK: 'Healthcheck' };

const t = (value) => [{ type: 'text', value: hideUrlPassword(value) }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const shown = (name, value) => (value && HIDDEN.test(name) ? '(set)' : value);

/** `s` split as a shell splits words: quotes removed, `esc` before a character keeps it. One pass over `s`, charged by the caller. */
function shellWords(s, esc) {
  const out = [];
  let cur = null;
  let q = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = '';
      else cur += c === esc && q === '"' && i + 1 < s.length ? s[++i] : c;
    } else if (c === '"' || c === "'") (q = c), (cur ??= '');
    else if (c === esc && i + 1 < s.length) cur = (cur ?? '') + s[++i];
    else if (/\s/.test(c)) (cur !== null && out.push(cur)), (cur = null);
    else cur = (cur ?? '') + c;
  }
  if (cur !== null) out.push(cur);
  return out;
}
// "a=b" words as [name, value] pairs; a word with no = a name with no value.
const pairs = (words) => words.map((w) => (w.includes('=') ? [w.slice(0, w.indexOf('=')), w.slice(w.indexOf('=') + 1)] : [w, '']));

// The shell commands in a Dockerfile's text, with the lines its escape character continues them on: hidden where they
// are shown.
const COMMAND = String.raw`(?:^|(?<=\n))\uFEFF?[ \t]*(?:ONBUILD[ \t]+)?(?:RUN|CMD|ENTRYPOINT|HEALTHCHECK|SHELL)[ \t](?:[^\n]*ESC[ \t\r]*\n)*[^\n]*`;
const COMMANDS = { '\\': new RegExp(COMMAND.replace('ESC', '\\\\'), 'gi'), '`': new RegExp(COMMAND.replace('ESC', '`'), 'gi') };
const commands = (text) => {
  const esc = /^\uFEFF?(?:\s*#[^\n]*\n)*?\s*#\s*escape\s*=\s*`/i.test(text.slice(0, 4096)) ? '`' : '\\';
  return Array.from(text.matchAll(COMMANDS[esc]), (m) => [m.index, m.index + m[0].length, 'own']);
};

/**
 * A Dockerfile as { doc, notices }, by the rules above; `title` the doc's title (the file name). `limits` are
 * the import's limits or its meter. Never throws, runs nothing, reads no file and fetches nothing.
 */
export function fromDockerfile(source, limits, options = {}) {
  return maskedDoc(read, source, limits, options, { commands });
}

// An instruction's lines as one: an address continued over a line end is whole only here.
const joined = (parts) => (parts.length > 1 ? hideInAddresses(parts.join(''), { commands }) : parts[0]);

function read(source, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '');
  const directives = [];
  const stages = [];
  const args = [];
  const env = [];
  const labels = [];
  const said = { Ports: [], Volumes: [], Workdir: [], User: [] };
  const code = { Entrypoint: [], Command: [], Healthcheck: [] };
  const notices = [];
  const unknown = new Set();
  let esc = '\\';
  let top = true;
  let note = [];
  let parts = null;
  let first = 0;
  let heredocs = [];
  let stop = null;
  const stageName = () => stages.at(-1)?.name ?? '';

  function instruction(text, line, noteText) {
    const whole = text.trim();
    const gap = whole.search(/\s/);
    const op = (gap === -1 ? whole : whole.slice(0, gap)).toUpperCase();
    const rest = gap === -1 ? '' : whole.slice(gap).trim();
    if (op === 'RUN' || op === 'COPY' || op === 'ADD') {
      for (const h of rest.matchAll(/(?<!<)<<(?!<)-?\s*(["']?)([A-Za-z_]\w*)\1/g)) heredocs.push(h[2]);
      const stage = stages.at(-1);
      if (stage) stage.steps[op] = (stage.steps[op] ?? 0) + 1;
      return;
    }
    if (Object.hasOwn(CODE, op)) return code[CODE[op]].push({ value: rest, stage: stageName(), note: noteText, line });
    if (op === 'WORKDIR' || op === 'USER') return said[op === 'USER' ? 'User' : 'Workdir'].push({ value: rest, stage: stageName(), line });
    const words = shellWords(rest, esc);
    if (op === 'FROM') {
      const platform = words.find((w) => w.startsWith('--platform='))?.slice(11) ?? '';
      const plain = words.filter((w) => !w.startsWith('--'));
      const name = plain[1]?.toUpperCase() === 'AS' && plain[2] ? plain[2] : numberText(stages.length);
      stages.push({ name, base: plain[0] ?? '', platform, note: noteText, steps: {}, line });
    } else if (op === 'ARG') for (const [name, def] of pairs(words)) args.push({ name, def: shown(name, def), note: noteText, line });
    else if (op === 'ENV') {
      const legacy = words.length && !words[0].includes('=');
      const list = legacy ? [[words[0], rest.replace(/^\S+\s*/, '')]] : pairs(words);
      for (const [name, value] of list) env.push({ name, value: shown(name, value), stage: stageName(), note: noteText, line });
    } else if (op === 'LABEL') for (const [name, value] of pairs(words)) labels.push({ name, value: shown(name, value), note: noteText, line });
    else if (op === 'EXPOSE') for (const w of words) said.Ports.push({ value: w, stage: stageName(), line });
    else if (op === 'VOLUME') {
      let list = words;
      if (rest.startsWith('[')) {
        try {
          list = JSON.parse(rest).filter((v) => typeof v === 'string');
        } catch {}
      }
      for (const v of list) said.Volumes.push({ value: v, stage: stageName(), line });
    } else if (!KNOWN.has(op) && !unknown.has(op) && unknown.size < 32) {
      unknown.add(op);
      notices.push({ code: UNKNOWN, path: '', line, fix: `${op} is not a Dockerfile instruction this reads; it is skipped` });
    }
  }

  // Each line, charged before it is read; a cut keeps what came before.
  let lineNo = 0;
  for (let at = 0; at <= src.length; ) {
    const nl = src.indexOf('\n', at);
    const end = nl === -1 ? src.length : nl;
    lineNo++;
    if (!meter.spend(LINE_WORK + end - at)) {
      stop = lineNo;
      break;
    }
    const line = src.slice(at, end).replace(/\r$/, '');
    at = end + 1;
    if (heredocs.length) {
      if (line.trim() === heredocs[0]) heredocs.shift();
      continue;
    }
    const directive = top && /^\s*#\s*(syntax|escape|check)\s*=(.*)$/i.exec(line);
    if (directive) {
      const [name, value] = [directive[1].toLowerCase(), directive[2].trim()];
      directives.push(`${name}=${value}`);
      if (name === 'escape' && (value === '`' || value === '\\')) esc = value;
      continue;
    }
    top = false;
    const comment = /^\s*#/.test(line);
    if (parts) {
      if (comment || !line.trim()) continue;
    } else if (comment) {
      note.push(line.replace(/^\s*#\s?/, '').trim());
      continue;
    } else if (!line.trim()) {
      note = [];
      continue;
    }
    const bare = line.trimEnd();
    const open = bare.endsWith(esc);
    if (!parts) (parts = []), (first = lineNo);
    parts.push(open ? bare.slice(0, -1) : line);
    if (open && at <= src.length) continue;
    instruction(joined(parts), first, note.join(' '));
    parts = null;
    note = [];
  }
  if (parts && stop === null) instruction(joined(parts), first, note.join(' '));

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  let cutAt = null;
  const cell = (s) => (s ? t(s.replace(/\s+/g, ' ').trim()) : []);
  const linked = (s) => {
    const url = /^https?:\/\//i.test(s) && protectUrls(s);
    const href = url && safeUrl(url.previous) && safeUrl(url.shown);
    return href ? [{ type: 'link', href, children: t(s) }] : cell(s);
  };
  const steps = (s) => ['RUN', 'COPY', 'ADD'].filter((k) => s[k]).map((k) => numberText(s[k]) + ' ' + k).join(', ');
  const many = stages.length > 1;
  const table = (heading, head, items, row) => {
    if (!items.length || cutAt !== null) return;
    if (!pay(CELL_WORK * (1 + items.length) * head.length)) return void (cutAt = items[0].line);
    blocks.push({ type: 'heading', level: 2, content: t(heading) }, { type: 'table', head: head.map((h) => t(h)), rows: items.map(row) });
  };
  if (directives.length) blocks.push(para(`Parser directives: ${directives.join(', ')}`));
  table('Stages', ['Stage', 'Base image', 'Platform', 'Steps', 'Note'], stages, (s) => [cell(s.name), cell(s.base), cell(s.platform), cell(steps(s.steps)), cell(s.note)]);
  table('Build args', ['Name', 'Default', 'Note'], args, (a) => [cell(a.name), cell(a.def), cell(a.note)]);
  table('Environment', ['Name', 'Value', 'Stage', 'Note'], env, (e) => [cell(e.name), cell(e.value), cell(e.stage), cell(e.note)]);
  table('Labels', ['Name', 'Value', 'Note'], labels, (l) => [cell(l.name), linked(l.value), cell(l.note)]);
  for (const [name, list] of Object.entries(said)) {
    if (!list.length || cutAt !== null) continue;
    if (!pay(CELL_WORK * list.length)) cutAt = list[0].line;
    else blocks.push(para(`${name}: ${list.map((v) => `${v.value}${many && v.stage ? ` (${v.stage})` : ''}`).join(', ')}`));
  }
  for (const [name, list] of Object.entries(code)) {
    if (!list.length || cutAt !== null) continue;
    if (!pay(CELL_WORK * list.length * 3)) {
      cutAt = list[0].line;
      continue;
    }
    blocks.push({ type: 'heading', level: 2, content: t(name) });
    for (const c of list) {
      if (c.note) blocks.push(para(c.note));
      if (many) blocks.push(para(`Stage ${c.stage}:`));
      blocks.push({ type: 'code', value: hideInCommand(c.value, c.value.startsWith('[') ? 'escaped' : 'written'), lang: c.value.startsWith('[') ? 'json' : 'shell' });
    }
  }
  if (stop !== null || cutAt !== null) {
    blocks.push(para(CUT));
    const total = src.split('\n').length;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, stop ?? cutAt, total - (stop ?? cutAt) + 1));
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
