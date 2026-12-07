// SPDX-License-Identifier: Apache-2.0
// fromPodfile: a CocoaPods Podfile as an iOS dependency doc, read as text: no line is evaluated, CocoaPods
// never runs, and no git, path or podspec source is read or fetched. Read: platform :ios, '…'; source '…';
// flags (use_frameworks!, inhibit_all_warnings!, inherit! …); workspace and project; pod 'Name',
// constraints… with options (:git, :branch, :tag, :commit, :path, :podspec, :subspecs, :configurations, …);
// target and abstract_target … do … end blocks nested by do/end; a call carried on over lines ending in a
// comma or an open bracket; and # comments (the lines right above a pod, or after it on its line: its note).
// pre_install, post_install, pre_integrate and post_integrate hooks are kept as code, never run; any other
// Ruby line (and what is inside its block) is kept as written in an "Evaluated at runtime" list, one notice.
// Written: the file name as the title; a facts table (platform, sources, flags, workspace, project); per
// target a heading, nested under its abstract target, its own settings and a pods table (pod, constraint,
// source, subspecs, note). A user or password in an address, and a value whose name holds KEY, TOKEN, SECRET
// or PASSWORD, show as (hidden). Every line is charged to the import's work meter (import-work.js) before it
// is read, every target before it is opened and every table before it is written.

import { call, tokens } from './brewfile-import.js';
import { hideSecrets } from './composer-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for lines kept as runtime code (one per file). */
export const RUNTIME = 'podfile_runtime';
const CUT = "The rest of this Podfile was not read: the import's work budget ran out.";
const HIDDEN = '(hidden)';
const SECRET = /KEY|TOKEN|SECRET|PASSWORD/i;
const HOOKS = new Set(['pre_install', 'post_install', 'pre_integrate', 'post_integrate']);
const WORDS = new Set(['pod', 'platform', 'source', 'workspace', 'project']);
const SOURCE_KEYS = ['git', 'branch', 'tag', 'commit', 'path', 'podspec'];
const HEAD = ['Pod', 'Constraint', 'Source', 'Subspecs', 'Note'];

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const depthOf = (tk) => tk.reduce((n, [k, v]) => n + (k !== 'p' ? 0 : '[{'.includes(v) ? 1 : ']}'.includes(v) ? -1 : 0), 0);
const goesOn = (o) => o.depth > 0 || o.tk.at(-1)?.[0] === 'p' && (o.tk.at(-1)[1] === ',' || o.tk.at(-1)[1] === '=>');
// Arguments after a word that takes no name first (platform :ios, '15.0' / use_frameworks! :linkage => :static).
const args = (tk) => call([['s', ''], ['p', ','], ...tk]);
const PAIRS = { '(': ')', '[': ']', '{': '}', '<': '>' };
const REGEX_KEYWORDS = new Set(['if', 'unless', 'while', 'until', 'when', 'and', 'or', 'not', 'return', 'yield', 'case', 'in', 'then', 'else', 'elsif', 'do', 'begin', 'rescue']);
const SCHEME_SEP = /^([\x00-\x20]*)(?:(https?:)([/\\]+)|((?:[a-z][a-z0-9+.-]{0,30}:)?[/\\]{2,}))/i;
const TEXT_SCHEME = /(?:h[\t\n\r]*t[\t\n\r]*t[\t\n\r]*p(?:[\t\n\r]*s)?[\t\n\r]*:[\t\n\r]*[/\\][/\\\t\n\r]*|[a-z][a-z0-9+.-]{0,30}:\/[\t\n\r]*\/[/\t\n\r]*)/i;
const TEXT_URL = new RegExp(String.raw`${TEXT_SCHEME.source}(?:[^ "'` + '`' + String.raw`<>/?#\t\n\r]|[\t\n\r](?!${TEXT_SCHEME.source}))*`, 'gi');
const URL_SCHEMES = new RegExp(String.raw`([\t\n\r]?)(${TEXT_SCHEME.source})`, 'gi');

// Read a Ruby percent literal's delimiter and mode, or return null for a modulo operator.
function percentLiteral(s, i) {
  const type = s[i + 1];
  const typed = type !== undefined && 'qQwWiIrsx'.includes(type);
  const start = i + (typed ? 2 : 1);
  const open = s[start];
  if (open === undefined || /[\sA-Za-z0-9_]/.test(open)) return null;
  if (!typed && i > 0 && /[A-Za-z0-9_)\]}"']/.test(s[i - 1])) return null;
  return {
    start,
    open: PAIRS[open] ? open : undefined,
    close: PAIRS[open] ?? open,
    depth: 1,
    interpolate: !typed || 'QWIxr'.includes(type),
    flags: type === 'r',
  };
}

// Skip a literal and its interpolations with one forward scan. Each frame owns its
// delimiter, so braces or quotes inside a nested literal cannot close an outer one.
function scanLiteral(s, start, literal) {
  const stack = [literal];
  for (let j = start; j < s.length; j++) {
    const c = s[j];
    const frame = stack.at(-1);
    if (c === '\\') {
      j++;
    } else if (frame.slash && c === '[') {
      frame.inClass = true;
    } else if (frame.slash && c === ']') {
      frame.inClass = false;
    } else if (c === frame.close && !frame.inClass) {
      if (frame.open && --frame.depth) continue;
      stack.pop();
      if (frame.flags) while (j + 1 < s.length && /[a-z]/i.test(s[j + 1])) j++;
      if (!stack.length) return j + 1;
    } else if (c === frame.open) {
      frame.depth++;
    } else if (frame.interpolate && c === '#' && s[j + 1] === '{') {
      stack.push({ open: '{', close: '}', depth: 1, expression: true });
      j++;
    } else if (frame.expression) {
      if (c === '"' || c === "'" || c === '`') {
        stack.push({ close: c, interpolate: c !== "'" });
      } else if (c === '/') {
        if (canStartRegex(s, j)) stack.push({ close: '/', interpolate: true, slash: true, flags: true });
      } else if (c === '%') {
        const nested = percentLiteral(s, j);
        if (nested) {
          stack.push(nested);
          j = nested.start;
        }
      } else if (c === '#') {
        return -1;
      }
    }
  }
  return -1;
}

const scanQuoted = (s, i) => scanLiteral(s, i + 1, { close: s[i], interpolate: s[i] !== "'" });

// Returns the end index, -1 for an unterminated literal, or 0 for a modulo operator.
function scanPercent(s, i) {
  const literal = percentLiteral(s, i);
  return literal ? scanLiteral(s, literal.start + 1, literal) : 0;
}

function canStartRegex(s, i) {
  let p = i - 1;
  while (p >= 0 && (s[p] === ' ' || s[p] === '\t')) p--;
  if (p < 0) return true;
  const prev = s[p];
  if ('([,{;=~!?:&|+-*<>^%'.includes(prev)) return true;
  if (/[A-Za-z0-9_?!]/.test(prev)) {
    if (p === i - 1) return false;
    let start = p;
    while (start > 0 && /[A-Za-z0-9_?!]/.test(s[start - 1])) start--;
    const word = s.slice(start, p + 1);
    if (/^\d/.test(word)) return false;
    if (REGEX_KEYWORDS.has(word)) return true;
    return i + 1 < s.length && s[i + 1] !== ' ' && s[i + 1] !== '\t';
  }
  return false;
}

const scanRegex = (s, i) => scanLiteral(s, i + 1, { close: '/', interpolate: true, slash: true, flags: true });

// Normalize [\t\n\r] and URL separators before hiding authority userinfo up to the last @ (before [/?#]) as (hidden)@.
// Shared across addresses, pod notes, option values, and runtime text. Returns [text, tainted].
function scrubAuthority(s) {
  const flat0 = s.replace(/[\t\n\r]/g, '');
  let out = flat0;
  let tainted = flat0 !== s || /[\x00-\x1f\x7f]/.test(flat0);
  const m = SCHEME_SEP.exec(out);
  if (m) {
    const head = m[0];
    if ((m[3] && m[3] !== '//') || (m[4] && !/^(?:[a-z][a-z0-9+.-]{0,30}:)?\/\/$/i.test(m[4]))) tainted = true;
    const rest = out.slice(head.length);
    const end = rest.search(/[/?#]/);
    const at = (end === -1 ? rest : rest.slice(0, end)).lastIndexOf('@');
    if (at !== -1) {
      out = `${head}${HIDDEN}@${rest.slice(at + 1)}`;
      tainted = true;
    }
  }
  return [out, tainted];
}

function scrubUrl(s) {
  // Keep a control character between two URLs from joining their schemes and paths.
  let seen = false;
  const separated = s.replace(URL_SCHEMES, (match, gap, scheme) => {
    const before = seen;
    seen = true;
    return before && gap ? ` ${scheme}` : match;
  });
  const [out, tainted] = scrubAuthority(separated);
  const hidden = hideText(out);
  return [hidden, tainted || separated !== s || hidden !== out];
}

const scrubUrlsInText = (text) =>
  text.replace(TEXT_URL, (m) => {
    if (!m.includes('@')) return m;
    let end = m.length;
    while (end > 0 && '\t\n\r'.includes(m[end - 1])) end--;
    return scrubAuthority(m.slice(0, end))[0] + m.slice(end);
  });

const hideText = (s, opts) => hideSecrets(scrubUrlsInText(s), opts);

// If a secret key ends at `afterKey` and is followed by an optional `]` + assignment/pair operator + quoted or percent value,
// return [valStart, valEnd, quote] (valEnd === -1 when unterminated); else null.
function secretValueAt(line, afterKey) {
  let k = afterKey;
  while (k < line.length && (line[k] === ' ' || line[k] === '\t')) k++;
  if (line[k] === ']') k++;
  while (k < line.length && (line[k] === ' ' || line[k] === '\t')) k++;
  if (k >= line.length) return null;
  let opEnd = -1;
  if (line[k] === '=' && line[k + 1] === '>') opEnd = k + 2;
  else if (((line[k] === '|' && line[k + 1] === '|') || (line[k] === '&' && line[k + 1] === '&')) && line[k + 2] === '=') opEnd = k + 3;
  else if (line[k] === '=' && line[k + 1] !== '=' && line[k + 1] !== '~') opEnd = k + 1;
  else if (line[k] === ':' && line[k + 1] !== ':') opEnd = k + 1;
  if (opEnd === -1) return null;
  let v = opEnd;
  while (v < line.length && (line[v] === ' ' || line[v] === '\t')) v++;
  if (v >= line.length) return null;
  if (line[v] === '"' || line[v] === "'") return [v, scanQuoted(line, v), line[v]];
  if (line[v] === '%') {
    const end = scanPercent(line, v);
    if (end !== 0) return [v, end, '"'];
  }
  return null;
}

// Programmatically scan whole keys (quoted or identifier) and quoted/percent values before generic redaction.
// Also scrubs URL userinfo inside quoted strings (including literal tabs/extra slashes). Never emits unscanned secret text.
function maskCodeSecrets(line) {
  let out = '';
  let noRegex = false;
  for (let i = 0; i < line.length; ) {
    const c = line[i];
    if (c === '"' || c === "'") {
      const end = scanQuoted(line, i);
      if (end === -1) {
        out += scrubUrlsInText(line.slice(i));
        break;
      }
      const inner = line.slice(i + 1, end - 1);
      const val = SECRET.test(inner) ? secretValueAt(line, end) : null;
      if (val) {
        const [vStart, vEnd, q] = val;
        out += `${line.slice(i, vStart)}${q}${HIDDEN}${q}`;
        i = vEnd === -1 ? line.length : vEnd;
        continue;
      }
      if (inner.includes('@') && SCHEME_SEP.test(inner.replace(/[\t\n\r]/g, ''))) out += `${c}${scrubUrl(inner)[0]}${c}`;
      else out += line.slice(i, end);
      i = end;
    } else if (c === '`') {
      const end = scanQuoted(line, i);
      if (end === -1) {
        out += scrubUrlsInText(line.slice(i));
        break;
      }
      out += scrubUrlsInText(line.slice(i, end));
      i = end;
    } else if (c === '%') {
      const end = scanPercent(line, i);
      if (end === -1) {
        out += scrubUrlsInText(line.slice(i));
        break;
      }
      if (end > 0) {
        out += scrubUrlsInText(line.slice(i, end));
        i = end;
        continue;
      }
      out += c;
      i++;
    } else if (c === '/' && !noRegex && canStartRegex(line, i)) {
      const end = scanRegex(line, i);
      if (end === -1) (noRegex = true), (out += c), i++;
      else (out += line.slice(i, end)), (i = end);
    } else if (/[A-Za-z_]/.test(c) && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
      let end = i + 1;
      while (end < line.length && /[A-Za-z0-9_]/.test(line[end])) end++;
      const name = line.slice(i, end);
      const val = SECRET.test(name) ? secretValueAt(line, end) : null;
      if (val) {
        const [vStart, vEnd, q] = val;
        out += `${line.slice(i, vStart)}${q}${HIDDEN}${q}`;
        i = vEnd === -1 ? line.length : vEnd;
        continue;
      }
      out += name;
      i = end;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

// A line of code with credentials hidden: whole-key/value scan, shared URL scrubber, then hideSecrets.
const quiet = (line) => hideText(maskCodeSecrets(line), { code: true });

// The part of a trimmed line before its first unquoted #, trimmed on the right. Single linear pass over Ruby
// strings, backticks, percent literals (%q/%Q/%w/%r/...), regex literals (/.../), and \ escapes.
function codeOf(bare) {
  let noRegex = false;
  for (let i = 0; i < bare.length; ) {
    const c = bare[i];
    if (c === '"' || c === "'" || c === '`') {
      const end = scanQuoted(bare, i);
      if (end === -1) return bare.slice(0, i).trimEnd();
      i = end;
    } else if (c === '%') {
      const end = scanPercent(bare, i);
      if (end === -1) return bare.slice(0, i).trimEnd();
      i = end || i + 1;
    } else if (c === '/' && !noRegex && canStartRegex(bare, i)) {
      const end = scanRegex(bare, i);
      if (end === -1) (noRegex = true), i++;
      else i = end;
    } else if (c === '?' && (i === 0 || !/[A-Za-z0-9_?!)\]}"']/.test(bare[i - 1])) && i + 1 < bare.length && !/\s/.test(bare[i + 1])) {
      i += bare[i + 1] === '\\' ? 3 : 2;
    } else if (c === '#') {
      return bare.slice(0, i).trimEnd();
    } else {
      i++;
    }
  }
  return bare.trimEnd();
}
// Where a trailing do (with optional |args|) starts on an already comment-stripped, right-trimmed line, else null.
function doIn(s) {
  if (!s) return null;
  let end = s.length;
  if (s.endsWith('|')) {
    const open = s.lastIndexOf('|', end - 2);
    if (open === -1) return null;
    end = s.slice(0, open).trimEnd().length;
  }
  return /\sdo$/.exec(s.slice(0, end));
}
const doAt = (bare) => doIn(codeOf(bare));
const opens = (bare) => {
  const s = codeOf(bare);
  return s !== '' && (/^(?:if|unless|case|while|until|begin|def|class|module|for)\b/.test(s) || doIn(s) !== null);
};

const hideValue = (s) => (SCHEME_SEP.test(s.replace(/[\t\n\r]/g, '')) ? scrubUrl(s)[0] : hideText(s));
const shown = ([k, v]) => (SECRET.test(k) ? HIDDEN : hideValue(v.text));

// Scrub collection values before call() flattens them, while each scalar still has its own boundary.
function scrubCollectionTokens(tk) {
  const out = [];
  let hashes = 0;
  let arrays = 0;
  for (let i = 0; i < tk.length; i++) {
    const cur = tk[i];
    if (cur[0] === 'p') {
      if (cur[1] === '{') hashes++;
      else if (cur[1] === '}') hashes--;
      else if (cur[1] === '[') arrays++;
      else if (cur[1] === ']') arrays--;
    } else if (hashes > 0) {
      let key = null;
      let valAt = -1;
      if (cur[0] === 'k') {
        key = cur[1];
        valAt = i + 1;
      } else if ((cur[0] === 's' || cur[0] === 'y') && tk[i + 1]?.[0] === 'p' && tk[i + 1][1] === '=>') {
        key = cur[1];
        valAt = i + 2;
      }
      if (key !== null && valAt < tk.length && 'synw'.includes(tk[valAt][0])) {
        for (let j = i; j < valAt; j++) out.push(tk[j]);
        const val = tk[valAt];
        out.push([val[0], SECRET.test(key) ? HIDDEN : hideValue(val[1])]);
        i = valAt;
        continue;
      }
    }
    out.push(arrays > 0 && 'synw'.includes(cur[0]) ? [cur[0], hideValue(cur[1])] : cur);
  }
  return out;
}

// An address as inline nodes: a link when it is http(s), safe and holds no credentials or control chars; else text, credentials hidden.
function address(s) {
  const [out, tainted] = scrubUrl(s);
  const href = !tainted && /^https?:\/\//i.test(out) ? safeUrl(out) : null;
  return href ? [{ type: 'link', href, children: t(out) }] : t(out);
}

// Where a pod comes from, as inline nodes: git (with branch, tag or commit), a path or a podspec, never read.
function whence(opts) {
  const get = (k) => opts.find(([key]) => key === k)?.[1].text;
  const pin = ['branch', 'tag', 'commit'].filter(get).map((k) => `${k} ${hideValue(get(k))}`).join(', ');
  const more = pin ? t(` (${pin})`) : [];
  if (get('git')) return [...t('git '), ...address(get('git')), ...more];
  if (get('path')) return t(`path ${hideValue(get('path'))}`);
  if (get('podspec')) return [...t('podspec '), ...address(get('podspec'))];
  return more;
}

/**
 * A Podfile as { doc, notices }, by the rules above; `title` the doc's title (the file name, else "Podfile").
 * `limits` are the import's limits or its meter. Never throws, runs nothing, reads no file and fetches nothing.
 */
export function fromPodfile(source, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '');
  const facts = { Platform: [], Sources: [], Flags: [], Workspace: [], Project: [] };
  const root = { name: '', level: 1, settings: [], pods: [] };
  const targets = [root];
  const frames = [root];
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
    for (const l of lines) {
      if (!l.trim()) continue;
      runtimeAt ||= line;
      runtime.push(quiet(l));
    }
    note = [];
  };
  // A setting: in the facts table at the top level, else under its target.
  const set = (key, value) => (frames.length > 1 ? frames.at(-1).settings.push(`${key === 'Flags' ? '' : `${key.toLowerCase()} `}${value}`) : facts[key].push(value));

  // A whole call read; one it cannot read is runtime code.
  function finish(o) {
    note = [];
    const tk = scrubCollectionTokens(o.tk);
    const got = o.word === 'pod' ? call(tk) : args(tk);
    const words = hideText(o.trail.join(' ') || o.note);
    const named = o.word === 'source' || o.word === 'workspace';
    if (!got || got.more.some((v) => v.kind !== 's' && v.kind !== 'y') || (named && (got.more.length !== 1 || got.opts.length))) return keep(o.lines, o.line);
    const opts = (list) => list.map((kv) => `${kv[0]}: ${shown(kv)}`).join('; ');
    const all = [...got.more.map((v) => hideValue(v.text)), opts(got.opts)].filter(Boolean).join(o.word === 'platform' ? ' ' : ', ');
    if (o.word === 'source') return void (frames.length > 1 ? frames.at(-1).settings.push(`source ${scrubUrl(got.more[0].text)[0]}`) : facts.Sources.push(got.more[0].text));
    if (o.word !== 'pod') return void set(o.word.endsWith('!') ? 'Flags' : o.word[0].toUpperCase() + o.word.slice(1), o.word.endsWith('!') ? flat(`${o.word} ${all}`) : all);
    if (got.more.some((v) => v.kind !== 's')) return keep(o.lines, o.line);
    const rest = got.opts.filter(([k]) => !SOURCE_KEYS.includes(k) && k !== 'subspecs');
    frames.at(-1).pods.push([
      code(got.name),
      t(got.more.map((v) => v.text).join(', ')),
      whence(got.opts),
      t(hideValue(got.opts.find(([k]) => k === 'subspecs')?.[1].text ?? '')),
      t(flat([opts(rest), words].filter(Boolean).join('; '))),
    ]);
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
    // Embedded CR stays horizontal whitespace, and still taints any address that contains it.
    const line = src.slice(at, end).replace(/\r$/, '').replaceAll('\r', '\t');
    at = end + 1;
    const bare = line.trim();
    if (hook) {
      hook.lines.push(quiet(line));
      if (opens(bare)) hook.depth++;
      else if (/^end\b/.test(bare) && !--hook.depth) hook = null;
      continue;
    }
    if (open) {
      const tk = tokens(line);
      if (!tk) keep([...open.lines, line], open.line), (open = null);
      else {
        open.lines.push(line);
        if (tk.at(-1)?.[0] === '#') open.trail.push(tk.pop()[1]);
        for (const k of tk) open.tk.push(k);
        open.depth += depthOf(tk);
        if (!goesOn(open)) finish(open), (open = null);
      }
      continue;
    }
    if (!bare) {
      note = [];
      continue;
    }
    if (block) {
      if (opens(bare)) block++;
      else if (/^end\b/.test(bare)) block--;
      keep([line], lineNo);
      continue;
    }
    if (bare.startsWith('#')) {
      note.push(bare.replace(/^#+\s?/, '').trim());
      continue;
    }
    if (/^end\s*(?:#.*)?$/.test(bare) && frames.length > 1) {
      frames.pop(), (note = []);
      continue;
    }
    const word = /^([a-z_]+!?)(?=[\s"':]|$)/.exec(bare)?.[1];
    const hasDo = doAt(bare);
    if (HOOKS.has(word) && hasDo) {
      hooks.push((hook = { name: word, lines: [quiet(line)], depth: 1 })), (note = []);
      continue;
    }
    const nest = (word === 'target' || word === 'abstract_target') && hasDo;
    const tk = (nest || WORDS.has(word) || word?.endsWith('!')) && tokens(bare.slice(word.length, nest ? hasDo.index : bare.length));
    if (nest && tk) {
      const got = args(tk);
      if (got?.more.length === 1 && got.more[0].kind === 's' && !got.opts.length && meter.spend(CELL_WORK + got.more[0].text.length)) {
        const target = { name: `${word === 'target' ? 'Target' : 'Abstract target'} ${got.more[0].text}`, level: Math.min(6, frames.at(-1).level + 1), settings: [], pods: [] };
        targets.push(target), frames.push(target), (note = []);
        continue;
      }
      if (meter.over) {
        stop = lineNo;
        break;
      }
    }
    if (!tk || nest || opens(bare)) {
      if (opens(bare)) block++;
      keep([line], lineNo);
      continue;
    }
    const o = { word, tk, lines: [line], trail: [], note: note.join(' '), line: lineNo };
    if (tk.at(-1)?.[0] === '#') o.trail.push(tk.pop()[1]);
    o.depth = depthOf(tk);
    if (goesOn(o)) open = o;
    else finish(o);
  }
  if (open && stop === null) keep(open.lines, open.line);

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  let cut = false;
  const rows = Object.entries(facts).filter(([, v]) => v.length);
  if (rows.length) {
    if (pay(CELL_WORK * 2 * (rows.length + 1) + rows.reduce((n, [, v]) => n + v.join().length, 0)))
      blocks.push({ type: 'table', head: [t('Field'), t('Value')], rows: rows.map(([k, v]) => [t(k), k === 'Sources' ? v.flatMap((s, i) => [...(i ? t(', ') : []), ...address(s)]) : t(v.join(', '))]) });
    else cut = true;
  }
  // A heading per target, then its settings and its pods table, charged row by row.
  const size = (cells) => cells.reduce((n, nodes) => n + nodes.reduce((m, x) => m + (x.value ?? x.children[0]?.value ?? '').length, 0), 0);
  for (const target of targets) {
    if (cut) break;
    if (target === root && !root.pods.length) continue;
    if (!pay(CELL_WORK * 2 + target.name.length + target.settings.join().length)) {
      cut = true;
      break;
    }
    blocks.push({ type: 'heading', level: Math.max(2, target.level), content: t(target.name || 'Pods for every target') });
    if (target.settings.length) blocks.push(para(`Settings: ${target.settings.join('; ')}`));
    const written = [];
    for (const row of target.pods) {
      if (!pay(CELL_WORK * HEAD.length + size(row))) {
        cut = true;
        break;
      }
      written.push(row);
    }
    if (written.length) blocks.push({ type: 'table', head: HEAD.map((h) => t(h)), rows: written });
  }
  for (const { name, lines } of hooks) {
    if (cut || !pay(CELL_WORK * 2 + lines.reduce((n, l) => n + l.length + 1, 0))) {
      cut = true;
      break;
    }
    blocks.push({ type: 'heading', level: 2, content: t(`${name} hook`) }, para('Shown as written; CocoaPods would run it, this import did not.'), { type: 'code', lang: 'ruby', value: lines.join('\n') });
  }
  if (runtime.length && !cut) {
    if (!pay(CELL_WORK * runtime.length + runtime.reduce((n, l) => n + l.length, 0))) cut = true;
    else {
      blocks.push(
        { type: 'heading', level: 2, content: t('Evaluated at runtime') },
        para('These lines use Ruby beyond the Podfile words. They were not run, so the pods they would add are not in the tables above.'),
        { type: 'list', ordered: false, items: runtime.map((l) => ({ content: code(l.trim()) })) },
      );
      notices.push({ code: RUNTIME, path: `/blocks/${blocks.length - 1}`, line: runtimeAt, fix: `${runtime.length === 1 ? 'One line uses' : `${runtime.length} lines use`} Ruby beyond the Podfile words; listed under "Evaluated at runtime", never run` });
    }
  }
  if (stop !== null || cut) {
    blocks.push(para(CUT));
    const from = stop ?? 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, from, src.split('\n').length - from + 1));
  }
  return { doc: importMeta({ title: title || 'Podfile', blocks }), notices };
}
