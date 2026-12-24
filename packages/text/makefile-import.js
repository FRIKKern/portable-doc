// SPDX-License-Identifier: Apache-2.0
// fromMakefile: a Makefile (.mk) or a justfile (.just) as a "how to build" reference doc, read as text only:
// make and just never run, and no recipe line, $( ) or `…` is executed, expanded or evaluated. Read:
//   make   each target line (pattern rules with % and special targets like .PHONY or .c.o skipped), its
//          prerequisites, its help from a ## comment after it or the # lines right above it, and whether
//          .PHONY names it; ##@ lines name a group for the targets after them, as make help scripts print them;
//   just   each recipe (name param=default *rest: deps), its help from [doc('…')] or the # lines above it,
//          and its [group('…')] (a [private] recipe or one named _x is left out, as just --list does);
//   both   variable assignments (=, :=, ::=, ?=, +=, != in make; := in just) with a # comment after or above
//          as their help, and include, -include, import and mod lines, listed as words and never read.
//          A variable or a just recipe parameter whose name is a secret's (secret-floor.js) has its default shown as
//          "(set)", and the password of a URL anywhere is shown as (hidden) (url-secret.js).
// Written: the file name as the title; a Targets (or Recipes) table, one more under a heading for each group;
// a Variables table; an Includes list. Recipe bodies (lines led by a tab, or in a justfile any indented line)
// are never shown. Every line is charged to the import's work meter (import-work.js) before it is read, and
// every cell before its table is built; where the budget runs out the rest is left out, said in a last
// paragraph and the budget notice. No link is made, nothing is fetched and no file is read.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { hideNote } from './masked-doc.js';
import { ruleFor } from './secret-floor.js';
import { secretKind } from './secret-name.js';

const { secretSetting } = ruleFor('makefile');

/** The work of one source line over its length. */
export const LINE_WORK = 8;
const CUT = "The rest of this file was not read: the import's work budget ran out.";

// Every cell goes through these, so a URL's password is (hidden) wherever it is shown.
const t = (value) => (value ? [{ type: 'text', value: hideNote(value) }] : []);
const code = (value) => (value ? [{ type: 'code', value: hideNote(value) }] : []);
const words = (s) => s.replace(/\s+/g, ' ').trim();
const SPECIAL = /^\.[A-Z_]+$|^\.[^./\s]+\.[^./\s]+$/;
const MAKE_SET = /^(?:(?:export|override|private)\s+)*([^\s:#=?+!$()]+)\s*(:::=|::=|:=|\?=|\+=|!=|=)/;
const JUST_SET = /^(?:export\s+)?([A-Za-z_][\w-]*)\s*:=/;
const MAKE_SKIP = /^(?:ifn?eq|ifn?def|else|endif|vpath|unexport|undefine)\b/;
const JUST_SKIP = /^(?:set|alias|unexport)\s/;
// A secret's default is shown as (set), as the Dockerfile import does. A just recipe parameter is shown as written,
// its default as (set) when its name (after a + * or $) is a secret's.
// Each is hidden on its own, so the , that joins them is never read as part of a name=value it follows.
const paramOf = (p) => {
  const eq = p.indexOf('=');
  return eq !== -1 && secretSetting(p.slice(0, eq), p.slice(eq + 1)) ? `${p.slice(0, eq)}=(set)` : hideNote(p);
};
// `Password: x9…` or `"password": "x9…",` read as a rule: what stands after a secret's name is hidden when it looks like
// a value, one that is quoted or of letters and digits, and no target or file. password: venv stays as written.
const VALUE = /^(?:(["']).+\1,?|(?=\D*\d)(?=[^A-Za-z]*[A-Za-z])[^\s/.$%()*?]{6,}|(?=[^!@&^]*[!@&^])[^\s/$%()*?]+)$/;
const depsOf = (name, deps, targets) => {
  const words = [...deps].join(' ');
  if (!/^s/.test(secretKind(name.replace(/^["']|["']$/g, '')))) return words;
  return words.split(' ').map((d) => (VALUE.test(d) && !targets.has(d) ? '(hidden)' : d)).join(' ');
};
const shown = (value) => (value ? [{ type: 'text', value }] : []);

// Where `#` starts a comment in `s` (quotes kept whole in a justfile; \# kept in a Makefile), or -1.
function commentAt(s, just) {
  let quote = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) quote = c === quote ? '' : quote;
    else if (just && (c === "'" || c === '"' || c === '`')) quote = c;
    else if (c === '#' && (just || s[i - 1] !== '\\')) return i;
  }
  return -1;
}

// `s` split at whitespace outside quotes (a just recipe's parameters).
function splitWords(s) {
  const out = [];
  let quote = '';
  let word = '';
  for (const c of s) {
    if (quote) quote = c === quote ? '' : quote;
    else if (c === "'" || c === '"') quote = c;
    else if (c === ' ' || c === '\t') {
      if (word) out.push(word);
      word = '';
      continue;
    }
    word += c;
  }
  if (word) out.push(word);
  return out;
}

// A just recipe header's `:` (outside quotes, not :=), or -1.
function headerColon(s) {
  let quote = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) quote = c === quote ? '' : quote;
    else if (c === "'" || c === '"') quote = c;
    else if (c === ':' && s[i + 1] !== '=') return i;
    else if (c === '#') return -1;
  }
  return -1;
}

/** Whether `name` (a file name) is a justfile: .just, justfile, Justfile or .justfile. */
export const isJustfile = (name) => /(?:^|[/\\])\.?justfile$|\.just$/i.test(typeof name === 'string' ? name : '');

/**
 * A Makefile or justfile as { doc, notices }, by the rules above; `just` reads it as a justfile, else as a
 * Makefile; `title` the doc's title (the file name). `limits` are the import's limits or its meter. Never
 * throws, runs nothing, reads no file and fetches nothing.
 */
export function fromMakefile(text, limits, options = {}) {
  return read(text, limits, options);
}

function read(text, limits, { title, just = false } = {}) {
  const meter = meterFor(limits);
  const lines = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const targets = new Map();
  const vars = new Map();
  const includes = [];
  const phony = new Set();
  let above = [];
  let attrs = {};
  let group = '';
  let define = false;
  let cutAt = -1;

  const comment = (s) => s.replace(/^#+!?\s?/, '');
  const helpOf = (inline) => words(inline || above.join(' '));
  // A target named again adds its prerequisites, each once; its first help stays. A recipe's dependencies are kept as written.
  const addTarget = (name, row) => {
    const deps = !row.deps ? [] : just ? [row.deps] : row.deps.split(' ');
    const had = targets.get(name);
    if (!had) targets.set(name, { ...row, deps: new Set(deps) });
    else {
      for (const d of deps) had.deps.add(d);
      if (!had.help) had.help = row.help;
    }
  };

  for (let n = 0; n < lines.length; n++) {
    // One logical line: physical lines joined at a \ that ends them (an odd count), each charged first.
    const first = n;
    let line = '';
    for (;;) {
      const raw = lines[n];
      if (!meter.spend(LINE_WORK + raw.length)) break;
      let tail = 0;
      for (let i = raw.length - 1; i >= 0 && raw[i] === '\\'; i--) tail++;
      const part = n > first ? raw.trimStart() : raw;
      if (tail % 2 === 0 || n + 1 >= lines.length) {
        line += part;
        break;
      }
      line += `${part.slice(0, -1).trimEnd()} `;
      n++;
    }
    if (meter.over || !meter.spend(line.length)) {
      cutAt = first;
      break;
    }
    if (define) {
      if (/^\s*endef\b/.test(line)) define = false;
      continue;
    }
    // A recipe line: never shown, never read.
    if (line[0] === '\t' || (just && line[0] === ' ')) continue;
    const s = line.trim();
    if (!s) {
      above = [];
      continue;
    }
    if (s[0] === '#') {
      if (!just && s.startsWith('##@')) {
        group = words(s.slice(3));
        above = [];
      } else if (!s.startsWith('#!')) above.push(comment(s));
      continue;
    }
    if (just && s[0] === '[') {
      const g = /\bgroup\s*(?:\(|:)\s*(['"])(.*?)\1/.exec(s);
      const d = /\bdoc\s*(?:\(|:)\s*(['"])(.*?)\1/.exec(s);
      if (g) attrs.group = g[2];
      if (d) attrs.doc = d[2];
      if (/\bprivate\b/.test(s)) attrs.private = true;
      continue;
    }
    const inc = (just ? /^(?:import\??|mod\??)\s+(.+)$/ : /^(?:-|s)?include\s+(.+)$/).exec(s);
    if (inc) {
      const at = commentAt(inc[1], just);
      for (const w of splitWords(at === -1 ? inc[1] : inc[1].slice(0, at))) includes.push(w);
    } else if (just ? JUST_SKIP.test(s) : MAKE_SKIP.test(s) || s.startsWith('$(')) {
      // Conditionals, settings and aliases say nothing a reader builds with.
    } else if (!just && /^define\s/.test(s)) {
      define = true;
      const name = words(s.slice(7)).split(' ')[0];
      if (name && !vars.has(name)) vars.set(name, { value: [], help: helpOf('') });
    } else {
      const set = (just ? JUST_SET : MAKE_SET).exec(s);
      if (set) {
        const rest = s.slice(set[0].length);
        const at = commentAt(rest, just);
        const value = words(at === -1 ? rest : rest.slice(0, at));
        const help = helpOf(at === -1 ? '' : comment(rest.slice(at)));
        const had = vars.get(set[1]);
        if (!had) vars.set(set[1], { value: value ? [value] : [], help });
        else if (set[2] === '+=' && value) had.value.push(value);
      } else if (just) {
        const colon = headerColon(s);
        const head = colon === -1 ? [] : splitWords(s.slice(0, colon).replace(/^@/, ''));
        if (head.length && /^[A-Za-z_][\w-]*$/.test(head[0]) && !attrs.private && head[0][0] !== '_') {
          const rest = s.slice(colon + 1);
          const at = commentAt(rest, true);
          const help = words(attrs.doc ?? helpOf(''));
          addTarget(head[0], { help, params: head.slice(1).map(paramOf).join(', '), deps: words(at === -1 ? rest : rest.slice(0, at)), group: attrs.group ?? '' });
        }
      } else {
        const colon = s.indexOf(':');
        if (colon > 0) {
          let rest = s.slice(colon + 1).replace(/^:/, '');
          const semi = rest.indexOf(';');
          if (semi !== -1) rest = rest.slice(0, semi);
          const help2 = rest.indexOf('##');
          const help = helpOf(help2 === -1 ? '' : rest.slice(help2 + 2));
          const at = commentAt(rest, false);
          const deps = words(at === -1 ? rest : rest.slice(0, at));
          const names = words(s.slice(0, colon).replace(/&$/, '')).split(' ');
          if (names[0] === '.PHONY') for (const p of deps.split(' ')) phony.add(p);
          else if (!MAKE_SET.test(deps)) {
            for (const name of names) if (name && !name.includes('%') && !SPECIAL.test(name)) addTarget(name, { help, deps, group });
          }
        }
      }
    }
    above = [];
    attrs = {};
  }

  const blocks = [];
  const table = (head, rows) => {
    if (rows.length && meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows });
  };
  const rowOf = (name, r) => (just ? [code(name), t(r.help), shown(r.params), t(depsOf(name, r.deps, targets))] : [code(name), t(r.help), t(depsOf(name, r.deps, targets)), t(phony.has(name) ? 'yes' : '')]);
  const head = just ? ['Recipe', 'Help', 'Parameters', 'Dependencies'] : ['Target', 'Help', 'Prerequisites', 'Phony'];
  if (targets.size) {
    blocks.push({ type: 'heading', level: 1, content: t(just ? 'Recipes' : 'Targets') });
    const groups = new Map();
    for (const [name, r] of targets) {
      if (!groups.has(r.group)) groups.set(r.group, []);
      groups.get(r.group).push(rowOf(name, r));
    }
    table(head, groups.get('') ?? []);
    for (const [g, rows] of groups) {
      if (!g || meter.over) continue;
      blocks.push({ type: 'heading', level: 2, content: t(g) });
      table(head, rows);
    }
  }
  if (vars.size && !meter.over) {
    blocks.push({ type: 'heading', level: 1, content: t('Variables') });
    table(['Variable', 'Default', 'Help'], [...vars].map(([name, v]) => [code(name), v.value.length && secretSetting(name, v.value.join(' ')) ? t('(set)') : code(v.value.join(' ')), t(v.help)]));
  }
  if (includes.length && !meter.over && meter.spend(includes.length * CELL_WORK)) {
    blocks.push({ type: 'heading', level: 1, content: t('Includes') }, { type: 'paragraph', content: t('Listed as written; never read.') });
    blocks.push({ type: 'list', ordered: false, items: includes.map((w) => ({ content: code(w) })) });
  }
  const notices = [];
  if (cutAt !== -1 || meter.over) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    const line = cutAt === -1 ? lines.length : cutAt + 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, line, lines.length - line + 1));
  } else if (!blocks.length) blocks.push({ type: 'paragraph', content: t(`This file names no ${just ? 'recipes' : 'targets'} or variables.`) });
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
