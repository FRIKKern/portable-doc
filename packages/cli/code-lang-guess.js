// SPDX-License-Identifier: Apache-2.0
// code-language's lint --fix: a code block or code tab with no language gets the one its code clearly
// reads as (json, yaml, bash, html, css, sql, python or javascript), scored line by line from simple
// signs. One pass over the text, a few anchored tests per line; the code is never run. No file or
// process access, so the playground bundles it as lint --fix runs it.

import { eachBlock } from './block-walk.js';

/** The lowest score a guess takes, and how far ahead of the next language it must be. */
export const GUESS_SCORE = 0.6;
export const GUESS_MARGIN = 0.3;

const SHELL = new Set(['npm', 'npx', 'yarn', 'pnpm', 'git', 'cd', 'curl', 'wget', 'docker', 'kubectl', 'sudo', 'brew', 'apt', 'apt-get', 'pip', 'pip3', 'ls', 'mkdir', 'rm', 'cp', 'mv', 'echo', 'chmod', 'cat', 'make', 'cargo', 'ssh', 'tar', 'source']);
const SQL = /^(SELECT|INSERT|UPDATE|CREATE|DELETE|ALTER|DROP|WITH|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|ON|AND|OR|GROUP|ORDER|HAVING|VALUES|SET|LIMIT|INTO|UNION)\b/;
const SQL_LEAD = /^(select|insert|update|create|delete|alter|drop)\s/i;
const PY_OPENER = /^(def|class|if|elif|else|for|while|try|except|finally|with|async\s+def)\b/;
const JS_START = /^(const|let|var|function|export\s|import\s.*\sfrom\s|if\s*\(|for\s*\(|while\s*\(|\}\s*else\b|class\s+[\w$]+(\s+extends\s+[\w$.]+)?\s*\{)/;
const NOT_SELECTOR = /^(else|try|do|finally|class|switch|return|const|let|var|export|function|\})/;
const CSS_PROP = /^-{0,2}[A-Za-z][\w-]*\s*:\s*[^;{}]+;$/;
const YAML_KEY = /^(- )?[\w.-]+:(\s|$)/;
const NEUTRAL = /^(#(\s|!|$)|\/\/|\/\*|\*(\s|\/|$)|--\s|<!--)|^[})\];,]+$/;
const TAG = /<(\/?)([A-Za-z][\w-]*)[^<>]*>/g;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// Text starting with < whose closing tags each close the tag open before them, one at least.
function matchedTags(text) {
  const open = [];
  let closed = 0;
  for (const [whole, slash, name] of text.matchAll(TAG)) {
    const tag = name.toLowerCase();
    if (slash) {
      if (open.pop() !== tag) return false;
      closed++;
    } else if (!VOID.has(tag) && !whole.endsWith('/>')) open.push(tag);
  }
  return closed > 0 && open.length === 0;
}

// JSON with an object or array root: the whole text decides it.
function isJson(text) {
  if (!/^[[{]/.test(text) || !/[\]}]$/.test(text)) return false;
  try {
    return typeof JSON.parse(text) === 'object';
  } catch {
    return false;
  }
}

/**
 * The language `code` clearly reads as: { lang } (json, yaml, bash, html, css, sql, python or javascript),
 * or { why } when it is too short, shows no language clearly, or reads as two about as well.
 */
export function guessLanguage(code) {
  const text = typeof code === 'string' ? code.trim() : '';
  const lines = text === '' ? [] : text.split('\n');
  if (lines.length < 2) return { why: lines.length ? 'one line is too little to tell its language' : 'it holds no code' };
  if (isJson(text)) return { lang: 'json' };
  const hits = { yaml: 0, bash: 0, css: 0, sql: 0, python: 0, javascript: 0 };
  const sqlLines = SQL_LEAD.test(text) ? new RegExp(SQL.source, 'i') : SQL;
  let counted = 0;
  let keys = 0;
  let continued = false;
  let pyIndent = -1;
  for (const line of lines) {
    const t = line.trim();
    if (t === '' || NEUTRAL.test(t)) continue;
    counted++;
    const indent = line.length - line.trimStart().length;
    const sql = sqlLines.test(t);
    const prop = CSS_PROP.test(t);
    const end = t.at(-1);
    if (sql) hits.sql++;
    const selector = !NOT_SELECTOR.test(t) && (t.startsWith('@') || !/[()=]/.test(t));
    // A selector opening its rule (.note {), or a whole rule on one line (.note { color: teal; }).
    if (prop || (selector && end === '{' && !t.includes(';')) || (selector && end === '}' && t.indexOf('{') > 0 && t.includes(':') && t.includes(';'))) hits.css++;
    if (YAML_KEY.test(t) && !';,{('.includes(end)) [hits.yaml, keys] = [hits.yaml + 1, keys + 1];
    else if (t === '---' || t.startsWith('- ')) hits.yaml++;
    const word = /^[\w.-]+/.exec(t)?.[0];
    if (continued || t.startsWith('$ ') || SHELL.has(word) || t.endsWith(' \\')) hits.bash++;
    continued = t.endsWith('\\');
    const opener = PY_OPENER.test(t) && end === ':';
    if (opener || (pyIndent >= 0 && indent > pyIndent) || /^(import [\w.]+(, [\w.]+)*( as \w+)?|from [\w.]+ import .+)$/.test(t)) hits.python++;
    if (opener && (pyIndent < 0 || indent < pyIndent)) pyIndent = indent;
    else if (!opener && indent <= pyIndent) pyIndent = -1;
    if (JS_START.test(t) || t.includes('=>') || (end === ';' && !prop && !sql) || (end === '{' && t.includes('(') && !t.startsWith('@'))) hits.javascript++;
  }
  if (keys === 0) hits.yaml = 0;
  const scores = Object.entries(hits).map(([lang, n]) => [lang, counted ? n / counted : 0]);
  if (text.startsWith('<') && matchedTags(text)) scores.push(['html', 1]);
  if (SQL_LEAD.test(text)) for (const s of scores) if (s[0] === 'sql') s[1] = Math.min(1, s[1] + 0.5);
  scores.sort((a, b) => b[1] - a[1]);
  const [[top, best], [next, second]] = scores;
  if (best < GUESS_SCORE) return { why: 'no one language shows clearly in it' };
  if (best - second < GUESS_MARGIN) return { why: `it reads as ${top} or ${next} about as well` };
  return { lang: top };
}

const nameOf = (v) => (typeof v === 'string' ? v.trim() : '');
const sourceOf = (b) => [b.value, b.code, b.content, b.text].find((v) => typeof v === 'string');
// The key a block names its language under: the one it has as a string, else `first`.
const keyOf = (b, first, other) => (typeof b[first] !== 'string' && typeof b[other] === 'string' ? other : first);

/**
 * code-language's fix, in place: each code block (lang) and code tab (language) with no language gets the
 * one its code clearly reads as. { fixes, left }: each fix { rule, path, message: 'no language -> json' }, each
 * block left { rule, path, message } with why. Code in a terminal is never guessed: a session has no one language.
 */
export function fixCodeLanguages(blocks) {
  const fixes = [];
  const left = [];
  const terminals = new Set();
  // Is `path` inside a terminal: one of its ancestors' paths is one.
  const inTerminal = (path) => {
    for (let cut = path.lastIndexOf('/'); cut > 0; cut = path.lastIndexOf('/', cut - 1)) if (terminals.has(path.slice(0, cut))) return true;
    return false;
  };
  const tell = (path, label, holder, key) => {
    const guess = inTerminal(path) ? { why: 'code in a terminal is a session, not one language' } : guessLanguage(sourceOf(holder));
    if (guess.why) return void left.push({ rule: 'code-language', path, message: `${label}${guess.why}` });
    holder[key] = guess.lang;
    fixes.push({ rule: 'code-language', path, message: `${label}no language -> ${guess.lang}` });
  };
  eachBlock(blocks, (b, path) => {
    if (b.type === 'terminal') terminals.add(path);
    else if (b.type === 'code' && nameOf(b.lang ?? b.language) === '') tell(path, '', b, keyOf(b, 'lang', 'language'));
    else if (b.type === 'code-tabs' && Array.isArray(b.tabs)) {
      b.tabs.forEach((t, i) => {
        if (isMap(t) && nameOf(t.language ?? t.lang) === '') tell(path, `tab ${i + 1}: `, t, keyOf(t, 'language', 'lang'));
      });
    }
  });
  return { fixes, left };
}
