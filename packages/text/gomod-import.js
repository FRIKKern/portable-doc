// SPDX-License-Identifier: Apache-2.0
// fromGoMod: a Go module file (go.mod) as a module reference doc. Text only: go is never run, no proxy or
// VCS is contacted and no replaced path is read. Directives come in their one-line and ( ) block forms;
// a // comment after a line, or a run of them right above it, is its note; "// indirect" marks an indirect
// requirement and a "Deprecated:" comment on the module line its deprecation. Written:
//   the module path as the title, its deprecation as a warning callout
//   a facts table     module, go, toolchain, godebug settings, tools
//   # Requires        ## Direct and ## Indirect: module (code), version, note, sorted by path
//   # Replace         module, version, replacement (a module as code, a local path as text), its version, note
//   # Exclude         module, version, note
//   # Retract         a list of versions or [low, high] ranges, each with its reason
// A user or password in any URL, and the value of any name=value whose name is a secret's (secret-floor.js), is shown
// as "(hidden)". Every line and cell is drawn from the import's work meter
// (import-work.js); where it runs out the rest is left out, said in a last paragraph and the notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { hideText } from './masked-doc.js';
import { FLOOR, harmless, ruleFor } from './secret-floor.js';

const { floor, secretName } = ruleFor('gomod');
// The import's own names go by any sign between a name and its value, the shared rule by an = alone.
const hides = (name, sep, value) => (floor(name) ? value.includes(HIDDEN) || !harmless(name, value) : sep.includes('=') && value[0] !== '[' && secretName(name, value));

export const HIDDEN = '(hidden)';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
// A token: a comment to the line's end, a quoted string, =>, a bracket or comma, or a run of anything else. A // right
// after a : is a URL's (https://user:password@host in a replace), never a comment, so it stays in its token.
const TOKEN = /(?<!:)\/\/.*|"(?:[^"\\]|\\.)*"?|`[^`]*`?|=>|[()[\],]|(?:[^\s"`()[\],/=]|\/(?!\/)|(?<=:)\/\/|=(?!>))+/g;
// A NAME=value or NAME: value: a name from a word's start up to = or : (--api-key, ${GITHUB_TOKEN}, {"api_key"),
// spaces around the = or : allowed, and its value: an Authorization scheme and its credential, a quoted run (to the
// closing quote, or the end when it is never closed) or a word. Each word start is tried once, so it is linear.
// A word that itself ends in : or = is a name, not a value (creds: password: S), so the pair after it is matched.
const NAMED_VALUE = /(?<!\S)([^\s=:]+)(\s*[=:]\s*)((?:[Bb]earer|[Bb]asic|[Tt]oken|[Dd]igest)[ \t]+\S+|"[^"]*"?|'[^']*'?|(?!\S*[:=](?:\s|$|["']))\S+)/g;
// The same with any word as the value, for a second pass: a secret name's value ending in = or : (base64 padding,
// API_KEY=c2VjcmV0==) is still its value.
const NAMED_ANY = /(?<!\S)([^\s=:]+)(\s*[=:]\s*)((?:[Bb]earer|[Bb]asic|[Tt]oken|[Dd]igest)[ \t]+\S+|"[^"]*"?|'[^']*'?|\S+)/g;
// A run of an address that may hold a secret's name.
const SECRET_WORD = /key|token|secret|pass|pwd|pat|auth|cred/i;
const LOCAL = /^(?:\.{1,2}(?:[/\\]|$)|[/\\]|[A-Za-z]:[/\\])/;

// Every cell the doc shows goes through hide(), so no place a go.mod carries text (a version, go, toolchain, tool,
// retract, a note) shows a secret, whatever directive it came from.
const t = (value) => (value ? [{ type: 'text', value: hide(value) }] : []);
const code = (value) => (value ? [{ type: 'code', value: hide(value) }] : []);

/** `text` with URL credentials and secret-named values shown as (hidden); linear in its length. */
export function hide(text) {
  if (text === HIDDEN) return text;
  // The import's own steps read the text as it is written, and hideText what they leave.
  const once = named(innerPairs(userAtHost(hideUrls(text))), 2);
  const shown = hideText(once.replace(NAMED_ANY, (all, name, sep, value) => (value !== HIDDEN && hides(name, sep, value) ? `${name}${sep}${HIDDEN}` : all)));
  // A note's lists and marks are plain only as it is written: a word hideText takes out there is out here too. Not where
  // an address stands: that has steps of its own.
  const first = text.includes('//') ? text : hideText(text);
  if (first === text) return shown;
  const kept = new Set(first.match(WORD));
  const written = new Set(text.match(WORD));
  return shown.replace(WORD, (word) => (written.has(word) && !kept.has(word) ? HIDDEN : word));
}
const WORD = /[^\s,;]+/g;

/** NAMED_VALUE over `text`: a secret name's value hidden; a harmless name's value read again (TODO: API_KEY=X), `depth` times. */
const named = (text, depth) =>
  text.replace(NAMED_VALUE, (all, name, sep, value) =>
    value === HIDDEN ? all : hides(name, sep, value) ? `${name}${sep}${HIDDEN}` : depth > 0 && /[=:]/.test(value) ? `${name}${sep}${named(value.replace(/^["']/, (q) => `${q} `), depth - 1).replace(/^(["']) /, '$1')}` : all,
  );

/** Each word's NAME=value parts split at ; , & and ? (x=1;token=X, a=b&api_key=X) with a secret one's value hidden. */
const innerPairs = (text) =>
  text.replace(/[^\s;,&?]+/g, (part) => {
    // Trailing = are a value's base64 padding, not a pair's =. They are read back once from the end: /=+$/ tries
    // again from every = of a run, a square.
    let end = part.length;
    while (end > 0 && part[end - 1] === '=') end--;
    const last = end === 0 ? -1 : part.lastIndexOf('=', end - 1);
    // A quoted value (NAME="a b") is left whole to NAMED_VALUE, which reads it to its closing quote.
    if (last <= 0 || last === part.length - 1 || part[last + 1] === '"' || part[last + 1] === "'") return part;
    const name = part.slice(part.lastIndexOf('=', last - 1) + 1, last);
    return secretName(name, part.slice(last + 1)) ? `${part.slice(0, last + 1)}${HIDDEN}` : part;
  });

/** A word user:password@host with no scheme (deploy:S@git.example.com) with the password hidden; no / before the :. */
const userAtHost = (text) =>
  text.replace(/\S+/g, (word) => {
    const at = word.lastIndexOf('@');
    const colon = word.indexOf(':');
    if (at <= 0 || colon <= 0 || colon > at || word.includes('//') || word.slice(0, colon).includes('/')) return word;
    return `${word.slice(0, colon + 1)}${HIDDEN}${word.slice(at)}`;
  });

/**
 * `text` with each URL's user and password hidden: from each //, the last @ before the host's first / ? or # ends the
 * user part (so an @ in the password is hidden too). Each character is read once.
 */
// A character that lets a later reading of hide() see a name or a value: a run holding one is never hidden beyond the
// first @, so what those readings hide on main they hide here.
const UNSAFE_USER_RUN = /[=:'"`&;,\s]/;

function hideUrls(text) {
  // From each //: the last @ before the host's first / ? or # ends the user part (https://TOKEN@host/mod@v1 keeps its
  // path, https://u:p@h?a=b@c its query, and https://u:p@ss@host hides p@ss whole). With no @ there, the first @ before
  // the first / does (a user or password holding ? or #: https://TOKEN?x@host/p, while https://h?x=a@b&token=t@c keeps
  // its query for the token to be hidden); with none there either, the last @ does when a : comes before that first /
  // (a password holding / # ? or @).
  // The last @ is taken over the first only when the run between them can change no later reading (innerPairs, named
  // and NAMED_ANY read names and values from = : quotes and ; , &, and test names with secretName): with any of those
  // in it, or a secret name, the first @ ends the user part, so https://u@h&token=abc@x still hides abc.
  let out = '';
  let at = 0;
  for (let i = text.indexOf('//'); i !== -1; ) {
    // Read to the end of the word, or to the next // (the next URL of a list, a,b or a|b), so each character is read
    // once whatever the number of URLs.
    let firstSlash = -1;
    let queryOrSlash = false; // a / ? or # has been read
    let atBeforeQuery = -1; // the last @ before the first / ? or #
    let atBeforeSlash = -1; // the first @ before the first /
    let lastAt = -1;
    let colonBeforeSlash = false;
    let j = i + 2;
    for (; j < text.length && text[j] !== ' ' && text[j] !== '\t' && text[j] !== '\n' && !(text[j] === '/' && text[j + 1] === '/'); j++) {
      const c = text[j];
      if (c === '/' && firstSlash === -1) {
        firstSlash = j;
        queryOrSlash = true;
      } else if (c === '?' || c === '#') queryOrSlash = true;
      else if (c === '@') {
        lastAt = j;
        if (!queryOrSlash) atBeforeQuery = j;
        if (firstSlash === -1 && atBeforeSlash === -1) atBeforeSlash = j;
      } else if (c === ':' && firstSlash === -1) colonBeforeSlash = true;
    }
    // An @ before the first / ? or # is also one before the first /, so atBeforeSlash <= atBeforeQuery here; the run
    // between them is tested with the two @ around it, as the later readings see it.
    const lastAtSafe = atBeforeQuery > atBeforeSlash && !UNSAFE_USER_RUN.test(text.slice(atBeforeSlash + 1, atBeforeQuery)) && !SECRET_WORD.test(text.slice(atBeforeSlash, atBeforeQuery + 1)) && !FLOOR.gomod.test(text.slice(atBeforeSlash, atBeforeQuery + 1));
    const end = lastAtSafe ? atBeforeQuery : atBeforeSlash !== -1 ? atBeforeSlash : colonBeforeSlash ? lastAt : -1;
    if (end > i + 2) {
      out += text.slice(at, i + 2) + HIDDEN;
      at = end;
    }
    i = text.indexOf('//', Math.max(j, end, i + 2));
  }
  return at ? out + text.slice(at) : text;
}

/** A token as written, its quotes taken off. */
function unquote(token) {
  if (token.startsWith('`')) return token.replace(/^`|`$/g, '');
  if (!token.startsWith('"')) return token;
  try {
    return JSON.parse(token);
  } catch {
    return token.replace(/^"|"$/g, '');
  }
}

/**
 * A go.mod file's text as { doc, notices }, by the rules above; `title` the doc's title when it names no
 * module (the file name). `limits` are the import's limits or its meter. Never throws, reads no file and
 * fetches nothing.
 */
export function fromGoMod(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^﻿/, '');
  const facts = [];
  const direct = [];
  const indirect = [];
  const replaces = [];
  const excludes = [];
  const retracts = [];
  let module = '';
  let deprecated = '';
  let block = ''; // the verb of the ( block open, '' when none is
  let above = []; // the comment lines right above the next directive
  let lineNo = 0;
  let cutAt = 0;
  let at = 0;
  while (at < src.length) {
    let end = src.indexOf('\n', at);
    if (end < 0) end = src.length;
    lineNo++;
    if (!meter.spend(1 + end - at)) {
      cutAt = lineNo;
      break;
    }
    const tokens = src.slice(at, end).match(TOKEN) ?? [];
    at = end + 1;
    const comment = tokens.at(-1)?.startsWith('//') ? tokens.pop().slice(2).trim() : null;
    const words = tokens.map(unquote);
    if (!words.length) {
      if (comment === null) above = [];
      else above.push(comment);
      continue;
    }
    const notes = [...above, ...(comment === null ? [] : [comment])];
    above = [];
    if (block && words[0] === ')') {
      block = '';
      continue;
    }
    if (!block && words.length === 2 && words[1] === '(') {
      block = words[0];
      continue;
    }
    const [verb, args] = block ? [block, words] : [words[0], words.slice(1)];
    const note = (list) => hide(list.filter(Boolean).join(' '));
    if (verb === 'module') {
      module = args[0] ?? '';
      const dep = notes.findIndex((n) => /^Deprecated:/.test(n));
      if (dep >= 0) deprecated = hide(notes.slice(dep).join(' ').replace(/^Deprecated:\s*/, ''));
    } else if (verb === 'go') facts.push(['Go', code(args[0] ?? '')]);
    else if (verb === 'toolchain') facts.push(['Toolchain', code(args[0] ?? '')]);
    // A quoted value keeps its quotes, so hide() reads x_token="a b" as one value.
    else if (verb === 'godebug') facts.push(['Godebug', code(hide(args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ').replace(/= "/g, '="')))]);
    else if (verb === 'tool') facts.push(['Tool', code(args[0] ?? '')]);
    else if (verb === 'require') {
      const ind = comment !== null && /^indirect(?:;|$)/.test(comment);
      const own = ind ? [...notes.slice(0, -1), comment.replace(/^indirect;?\s*/, '')] : notes;
      (ind ? indirect : direct).push({ path: args[0] ?? '', version: args[1] ?? '', note: note(own) });
    } else if (verb === 'replace') {
      const arrow = args.indexOf('=>');
      const from = arrow < 0 ? args : args.slice(0, arrow);
      const to = arrow < 0 ? [] : args.slice(arrow + 1);
      replaces.push({ path: from[0] ?? '', version: from[1] ?? '', to: hide(to[0] ?? ''), toVersion: to[1] ?? '', note: note(notes) });
    } else if (verb === 'exclude') excludes.push({ path: args[0] ?? '', version: args[1] ?? '', note: note(notes) });
    else if (verb === 'retract') {
      const range = args[0] === '[' ? `[${args.slice(1).filter((w) => w !== ',' && w !== ']').join(', ')}]` : (args[0] ?? '');
      retracts.push({ range, note: note(notes) });
    }
  }

  const blocks = [];
  const readOver = meter.over;
  const spend = (n) => readOver || meter.spend(n);
  if (deprecated && spend(CELL_WORK)) blocks.push({ type: 'callout', tone: 'warning', title: 'Deprecated', content: t(deprecated) });
  const factRows = [...(module ? [['Module', code(hide(module))]] : []), ...facts];
  const table = (name, level, head, rows, cells) => {
    if (!rows.length || !spend(3 * head.length * CELL_WORK)) return rows.length === 0;
    if (name) blocks.push({ type: 'heading', level, content: t(name) });
    const out = [];
    for (const row of rows) {
      if (!spend(head.length * CELL_WORK)) break;
      out.push(cells(row));
    }
    blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
    return out.length === rows.length;
  };
  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const mod = (r) => [code(hide(r.path)), t(r.version), t(r.note)];
  const requires = direct.length + indirect.length;
  const whole =
    table('', 1, ['Field', 'Value'], factRows, ([k, v]) => [t(k), v]) &&
    (!requires || (spend(CELL_WORK) && blocks.push({ type: 'heading', level: 1, content: t('Requires') }) > 0)) &&
    table('Direct', 2, ['Module', 'Version', 'Note'], direct.sort(byPath), mod) &&
    table('Indirect', 2, ['Module', 'Version', 'Note'], indirect.sort(byPath), mod) &&
    table('Replace', 1, ['Module', 'Version', 'Replacement', 'Replacement version', 'Note'], replaces, (r) => [
      code(hide(r.path)),
      t(r.version),
      LOCAL.test(r.to) ? t(r.to) : code(r.to),
      t(r.toVersion),
      t(r.note),
    ]) &&
    table('Exclude', 1, ['Module', 'Version', 'Note'], excludes, mod);
  if (whole && retracts.length && spend((retracts.length + 1) * CELL_WORK)) {
    blocks.push({ type: 'heading', level: 1, content: t('Retract') });
    blocks.push({ type: 'list', ordered: false, items: retracts.map((r) => ({ content: [...code(r.range), ...t(r.note ? ` — ${r.note}` : '')] })) });
  }
  const notices = [];
  if (cutAt || meter.over) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, cutAt || lineNo || 1, 1));
  }
  const name = module ? hide(module) : title;
  return { doc: importMeta({ ...(name ? { title: name } : {}), blocks }), notices };
}
