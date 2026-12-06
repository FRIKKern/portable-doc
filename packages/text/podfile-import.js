// SPDX-License-Identifier: Apache-2.0
// fromPodfile: a CocoaPods Podfile as an iOS dependency doc, read as text: no line is evaluated, pod never
// runs and nothing is fetched. Read: platform, source, workspace, project, plugin and flag lines (use_frameworks!,
// inhibit_all_warnings!, …); target and abstract_target blocks nested by do/end; pod lines (a name, version
// constraints, then options such as :git, :branch, :path, :subspecs, :configurations), carried on over lines
// ending in a comma; # comments (the lines right above a pod or target, or after it on its line: its note).
// post_install and pre_install blocks are kept as code, never run. Any other Ruby (if/unless blocks, other do
// blocks, variables, method calls, "#{…}") is listed as written under "Evaluated at runtime", one notice.
// Written: the file name as the title; a facts table; per target a heading (nested under its abstract
// target) and a pods table (pod, constraint, source, subspecs, note). A user or password in an address, and
// a value whose name holds KEY, TOKEN, SECRET or PASSWORD, is shown as (hidden). Every line is charged to the
// import's work meter (import-work.js) before it is read, every block before it is written.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for lines kept as runtime code (one per file). */
export const RUNTIME = 'podfile_runtime';
export const HIDDEN = '(hidden)';
const CUT = "The rest of this Podfile was not read: the import's work budget ran out.";
const SECRET = /KEY|TOKEN|SECRET|PASSWORD/i;
const SETTINGS = new Set(['platform', 'source', 'workspace', 'project', 'plugin', 'install!', 'inherit!', 'ensure_bundler!']);
const OPENS = /^(?:if|unless|case|while|until|begin|def|class|module|for)\b/;
const WORD = /[A-Za-z_]\w*[?!]?/y;

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const flat = (s) => s.replace(/\s+/g, ' ').trim();

/** `s` with a user and password in an address, and a value named like a secret, shown as (hidden). Linear. */
export const hide = (s) =>
  s
    .replace(/:\/\/[^\s/@?#'"]*@/g, `://${HIDDEN}@`)
    .replace(/\b([A-Za-z_]\w*)(['"]?\]?\s*(?:=>|=|:)\s*)(["'][^"'\n]*["']?|[^\s,)'"]+)/g, (m, name, mid) => (SECRET.test(name) ? `${name}${mid}${HIDDEN}` : m));

// `s` as tokens [kind, value]: s string, y symbol, n number, w true/false/nil, k key (key: or "key":), d do,
// b |block params|, p one of , [ ] =>, # the comment after. null for any other Ruby. One pass.
function tokens(s) {
  const out = [];
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\r') i++;
    else if (c === '#') return out.push(['#', s.slice(i + 1).trim()]), out;
    else if (c === '"' || c === "'") {
      let j = i + 1;
      for (; j < s.length && s[j] !== c; j++) {
        if (s[j] === '\\') j++;
        else if (c === '"' && s[j] === '#' && s[j + 1] === '{') return null;
      }
      if (j >= s.length) return null;
      const v = s.slice(i + 1, j).replace(/\\(.)/g, '$1');
      i = j + 1;
      if (s[i] === ':' && s[i + 1] !== ':') out.push(['k', v]), i++;
      else out.push(['s', v]);
    } else if (/[A-Za-z_:]/.test(c)) {
      WORD.lastIndex = c === ':' ? i + 1 : i;
      const w = WORD.exec(s)?.[0];
      if (!w || (c === ':' && s[i + 1] === ':')) return null;
      i = WORD.lastIndex;
      if (c === ':') out.push(['y', w]);
      else if (s[i] === ':' && s[i + 1] !== ':') out.push(['k', w]), i++;
      else if (w === 'true' || w === 'false' || w === 'nil') out.push(['w', w]);
      else if (w === 'do') out.push(['d', w]);
      else return null;
    } else if (/\d/.test(c)) {
      const m = /\d[\d_.]*/y;
      m.lastIndex = i;
      out.push(['n', m.exec(s)[0]]), (i = m.lastIndex);
    } else if (c === '|') {
      const j = s.indexOf('|', i + 1);
      if (j === -1) return null;
      out.push(['b', s.slice(i + 1, j)]), (i = j + 1);
    } else if (c === '=' && s[i + 1] === '>') out.push(['p', '=>']), (i += 2);
    else if (',[]'.includes(c)) out.push(['p', c]), i++;
    else return null;
  }
  return out;
}

const is = (tk, kind, value) => tk?.[0] === kind && (value === undefined || tk[1] === value);
const scalar = (tk) => (tk && 'synw'.includes(tk[0]) ? tk[1] : null);
const depthOf = (tk) => tk.reduce((n, [k, v]) => n + (k !== 'p' ? 0 : v === '[' ? 1 : v === ']' ? -1 : 0), 0);
const carries = (o) => o.depth > 0 || is(o.tk.at(-1), 'p', ',') || is(o.tk.at(-1), 'p', '=>');

// A call's tokens as { more: [text], opts: [[key, text]] }: values, then key/value options; a value is a
// scalar or one flat [ ] of scalars. null for anything else.
function args(tk) {
  const more = [];
  const opts = [];
  for (let i = 0; i < tk.length; ) {
    if (i > 0 && !is(tk[i++], 'p', ',')) return null;
    let key = null;
    if (is(tk[i], 'k')) key = tk[i++][1];
    else if ((is(tk[i], 's') || is(tk[i], 'y')) && is(tk[i + 1], 'p', '=>')) (key = tk[i][1]), (i += 2);
    let v = scalar(tk[i]);
    if (v !== null) i++;
    else if (is(tk[i], 'p', '[')) {
      const items = [];
      for (i++; scalar(tk[i]) !== null; i += is(tk[i + 1], 'p', ',') ? 2 : 1) items.push(scalar(tk[i]));
      if (!is(tk[i++], 'p', ']')) return null;
      v = items.join(', ');
    } else return null;
    if (key === null && opts.length) return null;
    if (key === null) more.push(v);
    else opts.push([key, SECRET.test(key) ? HIDDEN : v]);
  }
  return { more, opts };
}

// Whether a line opens a Ruby block that a later `end` closes.
function opens(bare) {
  if (OPENS.test(bare)) return true;
  let s = bare;
  if (s.endsWith('|')) {
    const at = s.lastIndexOf('|', s.length - 2);
    if (at === -1) return false;
    s = s.slice(0, at).trimEnd();
  }
  return /(?:^|[^\w.])do$/.test(s.slice(-3));
}

// An address as a link with its user and password hidden (left out of the link), else text.
function linkTo(url) {
  const shown = hide(url);
  const href = /^https?:\/\//i.test(url) ? safeUrl(url.replace(/^(https?:\/\/)[^\s/@?#]*@/i, '$1')) : null;
  return href ? [{ type: 'link', href, children: t(shown) }] : t(shown);
}

/**
 * A Podfile as { doc, notices }, by the rules above; `title` the doc's title (the file name, else
 * "Podfile"). `limits` are the import's limits or its meter. Never throws, runs nothing, reads no file
 * and fetches nothing.
 */
export function fromPodfile(source, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '');
  const facts = [];
  const root = { name: 'All targets', depth: 0, note: '', settings: [], pods: [] };
  const targets = [root];
  const stack = [];
  const hooks = [];
  const runtime = [];
  const notices = [];
  let note = [];
  let block = 0;
  let hook = null;
  let open = null;
  let stop = null;
  let runtimeAt = 0;
  const keep = (lines, line) => {
    runtimeAt ||= line;
    for (const l of lines) runtime.push(l);
    note = [];
  };
  const trail = (tk) => (is(tk.at(-1), '#') ? tk.pop()[1] : '');

  function finish(o) {
    const a = args(o.tk);
    const words = [o.note, ...o.trail].filter(Boolean).join(' ');
    const into = stack.at(-1) ?? root;
    if (!a || (o.word === 'pod' && (!a.more.length || a.more.some((v, i) => i > 0 && !/^[~<>=!]|^\d/.test(v))))) return keep(o.lines, o.line);
    if (o.word === 'pod') into.pods.push({ name: a.more[0], constraint: a.more.slice(1).join(', '), opts: a.opts, note: words });
    else if (into !== root) into.settings.push(flat([o.word, ...a.more, ...a.opts.map(([k, v]) => `${k}: ${v}`)].join(' ')));
    else facts.push({ word: o.word, a });
    note = [];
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
    if (hook || block) {
      const depth = opens(bare) ? 1 : /^end\b/.test(bare) ? -1 : 0;
      if (hook) {
        hook.lines.push(line);
        if ((hook.depth += depth) === 0) hook = null;
      } else keep([line], lineNo), (block += depth);
      continue;
    }
    if (open) {
      const tk = tokens(line);
      if (!tk) keep([...open.lines, line], open.line);
      else {
        open.lines.push(line);
        open.trail.push(trail(tk));
        open.depth += depthOf(tk);
        for (const k of tk) open.tk.push(k);
        if (!carries(open)) finish(open);
      }
      if (!tk || !carries(open)) open = null;
      continue;
    }
    if (!bare) note = [];
    else if (bare.startsWith('#')) note.push(bare.replace(/^#+\s?/, '').trim());
    else if (/^end\b/.test(bare) && stack.length) stack.pop(), (note = []);
    else {
      const word = /^[a-z_]+[!?]?/.exec(bare)?.[0] ?? '';
      const rest = bare.slice(word.length);
      const tk = word && (rest === '' || /^\s/.test(rest)) ? tokens(rest) : null;
      const tail = tk ? trail(tk) : '';
      if (tk && (word === 'target' || word === 'abstract_target') && tk.length === 2 && (is(tk[0], 's') || is(tk[0], 'y')) && is(tk[1], 'd')) {
        const target = { name: tk[0][1], abstract: word === 'abstract_target', depth: stack.length, note: [...note, tail].filter(Boolean).join(' '), settings: [], pods: [] };
        targets.push(target), stack.push(target), (note = []);
      } else if (tk && (word === 'post_install' || word === 'pre_install') && is(tk[0], 'd')) hooks.push((hook = { word, lines: [line], depth: 1 })), (note = []);
      else if (opens(bare)) keep([line], lineNo), (block = 1);
      else if (tk && (word === 'pod' || SETTINGS.has(word) || /^use_\w+!$|^inhibit_all_warnings!$/.test(word))) {
        const o = { word, tk, lines: [line], trail: [tail], note: note.join(' '), line: lineNo, depth: depthOf(tk) };
        if (carries(o)) open = o;
        else finish(o);
      } else keep([line], lineNo);
    }
  }
  if (open && stop === null) keep(open.lines, open.line);

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  let cut = false;
  const cell = (s) => t(hide(flat(s)));
  const factRows = facts.map(({ word, a }) =>
    word === 'source' && a.more.length === 1 && !a.opts.length
      ? [t('Source'), linkTo(a.more[0])]
      : [word === 'platform' ? t('Platform') : code(word), cell([a.more.join(word === 'platform' ? ' ' : ', '), ...a.opts.map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join(', '))],
  );
  if (factRows.length && !(cut = !pay(CELL_WORK * 2 * (1 + factRows.length)))) blocks.push({ type: 'table', head: [t('Setting'), t('Value')], rows: factRows });
  const SOURCE = ['git', 'http', 'podspec', 'path'];
  const AT = ['branch', 'tag', 'commit'];
  for (const target of targets) {
    if (cut || (target === root && !target.pods.length && !target.settings.length)) continue;
    const size = target.pods.reduce((n, p) => n + p.name.length + p.note.length + p.opts.reduce((m, [k, v]) => m + k.length + v.length, 0), target.note.length);
    if ((cut = !pay(size + CELL_WORK * (3 + 5 * (1 + target.pods.length))))) break;
    blocks.push({ type: 'heading', level: Math.min(2 + target.depth, 6), content: t(target.abstract ? `${target.name} (abstract target)` : target.name) });
    if (target.note) blocks.push({ type: 'paragraph', content: cell(target.note) });
    if (target.settings.length) blocks.push({ type: 'paragraph', content: [...t('Settings: '), ...code(hide(target.settings.join('; ')))] });
    if (!target.pods.length) continue;
    const row = (p) => {
      const opt = (k) => p.opts.find(([key]) => key === k)?.[1];
      const from = SOURCE.filter(opt).flatMap((k) => [...t(`${k}: `), ...(/^https?:/i.test(opt(k)) ? linkTo(opt(k)) : cell(opt(k)))]);
      const pins = AT.filter(opt).map((k) => `${k}: ${opt(k)}`);
      const rest = p.opts.filter(([k]) => ![...SOURCE, ...AT, 'subspecs'].includes(k)).map(([k, v]) => `${k}: ${v}`);
      return [code(hide(p.name)), cell(p.constraint), [...from, ...t(pins.length ? `${from.length ? ' ' : ''}${hide(flat(pins.join(', ')))}` : '')], cell(opt('subspecs') ?? ''), cell([p.note, ...rest].filter(Boolean).join('; '))];
    };
    blocks.push({ type: 'table', head: ['Pod', 'Constraint', 'Source', 'Subspecs', 'Note'].map((h) => t(h)), rows: target.pods.map(row) });
  }
  if (hooks.length && !cut && !(cut = !pay(hooks.reduce((n, h) => n + CELL_WORK * 3 + h.lines.reduce((m, l) => m + l.length, 0), 0)))) {
    blocks.push({ type: 'heading', level: 2, content: t('Install hooks') });
    for (const h of hooks) {
      blocks.push({ type: 'paragraph', content: [...code(h.word), ...t(h.depth ? ': shown as written (no end before the file ends), never run.' : ': shown as written, never run.')] });
      blocks.push({ type: 'code', lang: 'ruby', value: h.lines.map(hide).join('\n') });
    }
  }
  if (runtime.length && !cut && !(cut = !pay(CELL_WORK * runtime.length + runtime.reduce((n, l) => n + l.length, 0)))) {
    blocks.push(
      { type: 'heading', level: 2, content: t('Evaluated at runtime') },
      { type: 'paragraph', content: t('These lines use Ruby beyond the Podfile words. They were not run, so what they would add is not in the tables above.') },
      { type: 'list', ordered: false, items: runtime.map((l) => ({ content: code(hide(l.trim())) })) },
    );
    notices.push({ code: RUNTIME, path: `/blocks/${blocks.length - 1}`, line: runtimeAt, fix: `${runtime.length === 1 ? 'One line uses' : `${runtime.length} lines use`} Ruby beyond the Podfile words; listed under "Evaluated at runtime", never run` });
  }
  if (stop !== null || cut) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    const total = src.split('\n').length;
    const from = stop ?? 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, from, total - from + 1));
  }
  return { doc: importMeta({ title: title || 'Podfile', blocks }), notices };
}
