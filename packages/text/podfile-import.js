// SPDX-License-Identifier: Apache-2.0
// fromPodfile: a CocoaPods Podfile as an iOS dependency doc, read as text: no line is evaluated and pod
// install never runs. Read: platform, source, workspace, project and plugin lines and flags (use_frameworks!,
// inherit!, …); target and abstract_target blocks, nested by do/end; pod lines (a name, version constraints,
// then :git, :branch, :path, :subspecs, :configurations and other options, kept as text), a call carried on
// over lines ending in a comma or an open bracket; # comments (right above a pod or target, or after a pod:
// its note; others: a note of their own). post_install, pre_install, post_integrate and pre_integrate hooks
// are kept as code. Any other Ruby line (if blocks, def, variables) is kept as written under "Evaluated at
// runtime", one notice. Written: the file name as the title; a facts table; per target a heading (nested under
// its abstract target) and a pods table. A user and password in an address, and a value whose name holds KEY,
// TOKEN, SECRET or PASSWORD, are shown as "(hidden)". Every line is charged to the import's work meter
// (import-work.js) before it is read, every section before it is written. Nothing is run, fetched or read.

import { call, tokens } from './brewfile-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for lines kept as runtime code (one per file). */
export const RUNTIME = 'podfile_runtime';
const CUT = "The rest of this Podfile was not read: the import's work budget ran out.";
const SECRET = /key|token|secret|password/i;
const HOOK = /^(post_install|pre_install|post_integrate|pre_integrate) do(?: ?\|[^|]*\|)?$/;
const TARGET = /^(abstract_target|target) ?\(? ?(?:(['"])([^'"]*)\2|:(\w+)) ?\)? do(?: ?\|[^|]*\|)?$/;
const OPENS = /^(?:if|unless|case|while|until|begin|def|class|module|for)\b|(?:^| )do(?: ?\|[^|]*\|)?$/;
const FACTS = { platform: 'Platform', source: 'Source', workspace: 'Workspace', project: 'Project', plugin: 'Plugin' };
const FROM = ['git', 'podspec', 'source', 'http', 'path'];
const AT = ['branch', 'tag', 'commit'];

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const is = (tk, kind, value) => tk?.[0] === kind && (value === undefined || tk[1] === value);

// A line without its # comment (a # outside quotes), in one pass.
function body(line) {
  let q = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) (c === '\\' ? i++ : c === q && (q = ''));
    else if (c === '"' || c === "'") q = c;
    else if (c === '#' && line[i + 1] !== '{') return line.slice(0, i);
  }
  return line;
}

// Text with "(hidden)" for the user and password of an address and for a value named like a secret.
// Each name is matched whole (\w+, one start per word) and tested after, so no pattern backtracks over a long word.
const hide = (s) =>
  s
    .replace(/\b([a-z][a-z0-9+.-]{0,30}:\/\/)[^\s"'`/?#@]*@/gi, '$1(hidden)@')
    .replace(/([?&])([^=&#\s"']+)=([^&#\s"']*)/g, (all, mark, name) => (SECRET.test(name) ? `${mark}${name}=(hidden)` : all))
    .replace(/\b(\w+)(['"]?\]? ?(?:=>|=|:) ?)(['"])[^'"]*\3/g, (all, name, mid, q) => (SECRET.test(name) ? `${name}${mid}${q}(hidden)${q}` : all));

// An address as cells: a link (the address without its user and password) when it is http(s), else text.
function address(s) {
  const shown = hide(s);
  const href = /^https?:\/\//i.test(s) ? safeUrl(shown.replace(/^([a-z]+:\/\/)\(hidden\)@/i, '$1')) : null;
  return href ? [{ type: 'link', href, children: t(shown) }] : t(shown);
}
const opt = ([k, v]) => `${k}: ${SECRET.test(k) ? '(hidden)' : hide(v.text)}`;

/**
 * A Podfile as { doc, notices }, by the rules above; `title` the doc's title (the file name, else "Podfile").
 * `limits` are the import's limits or its meter. Never throws, runs nothing, reads no file and fetches nothing.
 */
export function fromPodfile(source, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '');
  const facts = [];
  const top = { depth: 0, notes: [], settings: [], pods: [] };
  const sections = [top];
  const stack = [];
  const hooks = [];
  const runtime = [];
  const notices = [];
  let runtimeAt = 0;
  let note = [];
  let cap = null;
  let open = null;
  let stop = null;
  const here = () => stack.at(-1) ?? top;
  const keep = (lines, line) => {
    runtimeAt ||= line;
    for (const l of lines) runtime.push(hide(l));
  };
  const loose = () => {
    if (note.length) here().notes.push(note.join(' '));
    note = [];
  };

  function finish(o) {
    const words = [o.trail.join(' ') || o.note].filter(Boolean);
    const all = call([['s', ''], ['p', ','], ...o.tk]);
    const named = call(o.tk);
    if (o.word === 'pod') {
      if (!named || named.more.some((m) => m.kind !== 's')) return keep(o.lines, o.line);
      const from = named.opts.find(([k]) => FROM.includes(k));
      const at = named.opts.filter(([k]) => AT.includes(k));
      const sub = named.opts.find(([k]) => k === 'subspecs' || k === 'testspecs');
      const rest = named.opts.filter((o) => o !== from && o !== sub && !at.includes(o)).map(opt);
      let where = from ? (from[0] === 'path' ? t(opt(from)) : [...t(`${from[0]}: `), ...address(from[1].text)]) : [];
      if (at.length) where = [...where, ...t(`${where.length ? '; ' : ''}${at.map(opt).join('; ')}`)];
      return void here().pods.push({ name: named.name, constraint: named.more.map((m) => m.text).join(', '), where, sub: !sub ? '' : sub[0] === 'subspecs' ? hide(sub[1].text) : opt(sub), note: [...rest, ...words].join('; ') });
    }
    if (!all) return keep(o.lines, o.line);
    const text = [...all.more.map((m) => m.text), ...all.opts.map(opt)].join(' ');
    if (o.word.endsWith('!') || (stack.length && o.word !== 'source')) return void (stack.length ? here().settings : facts).push(stack.length ? flat(`${o.word} ${text}`) : ['Flag', t(flat(`${o.word} ${text}`))]);
    if (o.word === 'source' && all.more.length === 1 && !all.opts.length) return void facts.push(['Source', address(all.more[0].text)]);
    facts.push([FACTS[o.word], t(flat(o.word === 'platform' ? all.more.map((m) => m.text).join(' ') : text))]);
  }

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
    const bare = line.trim();
    if (cap) {
      cap.into.push(hide(line));
      const b = flat(body(line));
      if (OPENS.test(b)) cap.depth++;
      else if (/^end\b/.test(b)) cap.depth--;
      if (cap.depth <= 0) cap = null;
      continue;
    }
    if (open) {
      const tk = tokens(line);
      if (!tk) keep([...open.lines, line], open.line), (open = null);
      else {
        open.lines.push(line);
        if (is(tk.at(-1), '#')) open.trail.push(tk.pop()[1]);
        for (const k of tk) open.tk.push(k), (open.depth += is(k, 'p', '[') || is(k, 'p', '{') ? 1 : is(k, 'p', ']') || is(k, 'p', '}') ? -1 : 0);
        if (open.depth <= 0 && !is(open.tk.at(-1), 'p', ',') && !is(open.tk.at(-1), 'p', '=>')) finish(open), (open = null);
      }
      continue;
    }
    if (!bare) {
      loose();
      continue;
    }
    if (bare.startsWith('#')) {
      note.push(bare.replace(/^#+\s?/, '').trim());
      continue;
    }
    const b = flat(body(line));
    let m;
    if (b === 'end' && stack.length) loose(), stack.pop();
    else if ((m = TARGET.exec(b))) {
      const sec = { name: m[3] ?? m[4], abstract: m[1] === 'abstract_target', depth: stack.length + 1, notes: note.length ? [note.join(' ')] : [], settings: [], pods: [] };
      sections.push(sec), stack.push(sec), (note = []);
    } else if ((m = HOOK.exec(b))) {
      const hook = { name: m[1], note: note.join(' '), lines: [hide(line)] };
      hooks.push(hook), (cap = { into: hook.lines, depth: 1 }), (note = []);
    } else if (OPENS.test(b) || /^end\b/.test(b)) {
      loose(), keep([line], lineNo);
      if (OPENS.test(b)) cap = { into: runtime, depth: 1 };
    } else {
      const word = /^([a-z_]+!?)(?=[\s"'(:]|$)/.exec(bare)?.[1];
      const tk = (word === 'pod' || Object.hasOwn(FACTS, word) || word?.endsWith('!')) && tokens(bare.slice(word.length));
      if (!tk) {
        loose(), keep([line], lineNo);
        continue;
      }
      const o = { word, tk, lines: [line], trail: [], note: note.join(' '), line: lineNo, depth: 0 };
      note = [];
      if (is(tk.at(-1), '#')) o.trail.push(tk.pop()[1]);
      for (const k of tk) o.depth += is(k, 'p', '[') || is(k, 'p', '{') ? 1 : is(k, 'p', ']') || is(k, 'p', '}') ? -1 : 0;
      if (o.depth > 0 || is(tk.at(-1), 'p', ',') || is(tk.at(-1), 'p', '=>')) open = o;
      else finish(o);
    }
  }
  if (open && stop === null) keep(open.lines, open.line);
  if (stop === null) loose();

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  let cut = false;
  const write = (size, more) => {
    cut ||= !pay(size + CELL_WORK * more.length);
    if (!cut) for (const b of more) blocks.push(b);
  };
  for (const n of top.notes) write(n.length, [para(n)]);
  if (facts.length) write(facts.reduce((n, f) => n + CELL_WORK * 2 + JSON.stringify(f[1]).length, 0), [{ type: 'table', head: [t('Fact'), t('Value')], rows: facts.map(([k, v]) => [t(k), v]) }]);
  for (const s of sections) {
    if (cut) break;
    if (s === top && !s.pods.length) continue;
    const heading = s === top ? 'All targets' : s.abstract ? `${s.name} (abstract target)` : s.name;
    const more = [{ type: 'heading', level: Math.min(6, 1 + Math.max(1, s.depth)), content: t(heading) }];
    if (s !== top) for (const n of s.notes) more.push(para(n));
    if (s.settings.length) more.push(para(`Settings: ${s.settings.join('; ')}`));
    const rows = s.pods.map((p) => [code(p.name), t(p.constraint), p.where, t(p.sub), t(p.note)]);
    if (rows.length) more.push({ type: 'table', head: ['Pod', 'Constraint', 'Source', 'Subspecs', 'Note'].map(t), rows });
    write(heading.length + JSON.stringify(s.notes).length + JSON.stringify(s.settings).length + JSON.stringify(rows).length + CELL_WORK * rows.length * 5, more);
  }
  if (hooks.length && !cut) {
    const more = [{ type: 'heading', level: 2, content: t('Install hooks') }];
    for (const h of hooks) more.push({ type: 'paragraph', content: [...code(h.name), ...t(` runs Ruby while pods install; shown as written, never run.${h.note ? ` ${h.note}` : ''}`)] }, { type: 'code', lang: 'ruby', value: h.lines.join('\n') });
    write(hooks.reduce((n, h) => n + h.note.length + h.lines.reduce((k, l) => k + l.length + 1, 0), 0), more);
  }
  if (runtime.length && !cut) {
    write(
      runtime.reduce((n, l) => n + l.length + CELL_WORK, 0), [
      { type: 'heading', level: 2, content: t('Evaluated at runtime') },
      para('These lines use Ruby beyond the Podfile words. They were not run, so what they would add is not in the tables above.'),
      { type: 'list', ordered: false, items: runtime.map((l) => ({ content: code(l.trim()) })) },
    ]);
    if (!cut) notices.push({ code: RUNTIME, path: `/blocks/${blocks.length - 1}`, line: runtimeAt, fix: `${runtime.length === 1 ? 'One line uses' : `${runtime.length} lines use`} Ruby beyond the Podfile words; listed under "Evaluated at runtime", never run` });
  }
  if (stop !== null || cut) {
    blocks.push(para(CUT));
    const total = src.split('\n').length;
    const from = stop ?? 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, from, total - from + 1));
  }
  return { doc: importMeta({ title: title || 'Podfile', blocks }), notices };
}
