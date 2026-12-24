// SPDX-License-Identifier: Apache-2.0
// What is secret in a text of a settings file, wherever it stands: a value, a command, a note or a comment. The one rule
// the imports share (but for those marked in hides-keys.js): the login of an address (to its last @), a NAME=value or name: value whose name is a secret's
// (secret-name.js), a connection string's Password=…;, and a password or header in a command. What has the shape of a
// key is found by plain-keys.js. Every walk is linear: bounded patterns, and each address read once.

import { isAddress, namesValue, secretName, secretSetting, settingsUnder } from './secret-name.js';
import { secretFlag } from './shell-secrets.js';

// What a login or a flag may hold and still be shown, whole but for what closes something after it: a mark that it is
// hidden, or what only names another value: $NAME, ${NAME}, {{password}}. `strict`: after a secret's name, $NAME is one
// only when it is a secret's name too.
const MARK = /^(?:\(hidden\)|\(set\)|%28hidden%29|hidden|\*{2,})$/;
const NAMED = /^\$(?:[A-Z][A-Z\d_]*|[a-z_]+)$/;
const NOTE = /^(?:value|<[A-Za-z][A-Za-z_ -]*>)$/;
function noValue(value, strict = false) {
  if (value.length > 300) return false;
  const inner = value.replace(/[.,;:]+$/, '').replace(/(?<=[}\])%>])[)\]}]+$/, '');
  if (NAMED.test(inner)) return !strict || secretName(inner.slice(1));
  return [value, inner, `${inner}}`, `${inner})`].some((one) => MARK.test(one) || namesValue(one)) || (!strict && NOTE.test(inner));
}

// ---- Addresses

// A port, or a variable in its place, right after a host's colon: no password.
const PORT = /^(?:(?:\d{1,5}|\$\{[^{}]*\}|\$\w+|\{\{[^{}]*\}\}|\{\$?[\w.-]*\}|%\w+%)(?=[/?#"'`<>)\]},;|]|$)|(?=[/?#]|$))/;
// What stands between two values of a list or an object: an address ended before it.
const BETWEEN = /["'`]\s*[,:\]})]|[<>]\s*[<>]/;
const HOST = /^(?:[\p{L}\d_$%{[(-])/u;

// A whole host and a sign that parts a list.
const AN_ENTRY = /^(?:[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}|localhost)(?::\d+)?[,;|]/i;

/** The end of the login in `rest`, an address's word after its ://, or -1. */
function loginEnd(rest) {
  // An IPv6 host has colons of its own.
  if (/^\[[\da-f.]*:[\da-f:.]*\]/i.test(rest.slice(0, 64))) return -1;
  const path = rest.search(/[/?#]/);
  const stop = rest.search(/[/?#"'`<>\\]/);
  const host = stop === -1 ? rest.length : stop;
  const colon = rest.indexOf(':');
  // The last @ before the path; but one after a host and a comma (…@h.example.com,ops@example.com) is of the next entry.
  let at = -1;
  for (let more = rest.indexOf('@'); more !== -1 && more < host; more = rest.indexOf('@', more + 1)) {
    if (at !== -1 && AN_ENTRY.test(rest.slice(at + 1, more))) break;
    at = more;
  }
  if (at > 0 && host > 0) {
    // A password may hold @ and then / ? or #: the host after this @ is then no host, and another @ follows.
    const name = rest.slice(at + 1, host);
    const next = colon !== -1 && colon < at && host < rest.length && !/[.:$%{[]|^localhost$/.test(name) ? rest.lastIndexOf('@') : -1;
    return next > at && !BETWEEN.test(rest.slice(0, next)) && /^[\w-]+\.[\w.-]*\w|^localhost/.test(rest.slice(next + 1)) ? next : at;
  }
  if (colon <= 0 || (path !== -1 && colon > path) || PORT.test(rest.slice(colon + 1, colon + 80))) return -1;
  const last = rest.lastIndexOf('@');
  return last > colon + 1 && !BETWEEN.test(rest.slice(0, last)) && HOST.test(rest.slice(last + 1)) ? last : -1;
}

const NEXT = /[,|;]?[a-z][a-z\d+.-]{0,30}:(?:[a-z][a-z\d+.-]{0,30}:)?\\?\/\\?\/$/i;

/** The logins in `text`'s addresses: the password after its user, or a user alone that reads as a token. */
function logins(text, spans) {
  if (!text.includes('@')) return;
  const space = /\s/g;
  let blank = -1; // the next white space, looked for once from the left
  // Each ://, or :\/\/ as JSON may write it: where it stands and its length. One at the start may have lost its scheme.
  const marks = [...(text.startsWith('//') ? [{ index: -1, length: 3 }] : []), ...Array.from(text.matchAll(/:(?:\/\/|\\\/\\\/)/g), (m) => ({ index: m.index, length: m[0].length }))];
  for (let i = 0; i < marks.length; i++) {
    const from = marks[i].index + marks[i].length;
    const next = marks[i + 1]?.index ?? -1;
    const after = next === -1 ? -1 : next + marks[i + 1].length;
    if (blank < from) {
      space.lastIndex = from;
      blank = space.exec(text)?.index ?? text.length;
    }
    let end = Math.min(blank, next === -1 ? text.length : after);
    // The next address of a list starts at its scheme.
    if (next !== -1 && end === after) end = from + Math.max(0, text.slice(Math.max(from, end - 66), end).search(NEXT)) + Math.max(0, end - 66 - from);
    const rest = text.slice(from, end);
    const stop = rest.includes('@') ? loginEnd(rest) : -1;
    if (stop > 0) {
      const login = rest.slice(0, stop);
      const colon = login.indexOf(':');
      const start = colon !== -1 ? colon + 1 : (login.length >= 8 && /\d/.test(login)) || login.length >= 20 ? 0 : stop;
      if (start < stop && !noValue(login.slice(start)) && !noValue(login)) spans.push({ start: from + start, end: from + stop });
    }
  }
}

// user:password@tcp(host), Oracle's user/password@//host, and user:password@host.example.com with no scheme.
const DRIVER = /(?<![^\s"'`=(,;])[\w.%+-]{1,64}:(?!\/\/)([^\s"'`]{1,256})@(?=(?:tcp|udp|unix)[46]?\()/g;
const ORACLE = /:(?:thin|oci):[\w.$#-]{1,64}\/([^\s"'`]{1,256})@(?=\/\/|[\w.-]+:\d)/g;
const BARE = /(?<![^\s"'`=(,;])([\w.%+-]{1,64}):([^\s"'`/@]{1,128}(?:@[^\s"'`/@]{1,128})?)@(?=[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}(?![\w-]))/gi;
const NOT_A_USER = /^(?:mailto|acct|sips?|xmpp|im|npm|from|to|cc|bcc|by|e-?mail|contact|author|owner|user|https?|git|ssh)$/i;

function bareLogins(text, spans) {
  if (!text.includes('@')) return;
  const add = (index, before, password) => noValue(password) || spans.push({ start: index + before, end: index + before + password.length });
  for (const pattern of [DRIVER, ORACLE]) for (const m of text.matchAll(pattern)) add(m.index, m[0].length - m[1].length - 1, m[1]);
  for (const m of text.matchAll(BARE)) if (/\d/.test(m[2]) && !NOT_A_USER.test(m[1])) add(m.index, m[1].length + 1, m[2]);
}

// ---- Names and values


const NAME = /(?<![\p{L}\w.$-])(\\{0,3}["'`]?)([\p{L}_][\p{L}\w.-]{0,80})\1\]?(\*{0,3}[ \t]{0,4}(?:=>|\|\|=?|\?\?=?|[:?+]?=(?!=)|==(?=[^\s=])|:(?![:=/]))(?:[*_]{1,3}(?=[ \t]))?[ \t]{0,4})/gu;
const QUOTE = /\\{0,3}["'`]/y;
// Words said after "password:" in a note; one alone is no password.
const SAID = /^(?:required|optional|none|empty|unset|unused|see|yes|no|string|text|hidden|auto|random|generated|default|secret|password|token|key|basic|bearer|digest|required|needed|missing|invalid|expired|changed|here|below|above|varies|any|public|private|enabled|disabled|deprecated|todo|tbd|n\/a|boolean|number|object|undefined|array)$/i;
// What a script does with one: npm run token:refresh, rake db:password:reset.
const DOES = /^(?:reset|generate|refresh|rotate|set|get|create|update|list|show|check|sync|push|pull|build|test|lint|dev|prod|start|stop|clear|delete|remove|add|init|validate|verify|hash|encrypt|decrypt|new|gen|all|install|migrate|seed|run|watch|ci|e2e|unit|types?|name|file|url|id)$/i;
const RUNS = /(?:^|\s)(?:npm|yarn|pnpm|bun|npx|rake|rails|artisan|composer|task|make|just|run|exec|turbo|nx)\s[^\n]*$/;
// The first of two words that name one: API key, database password.
const FIRST = /(?:^|[^\w-])((?:api|access|secret|private|client|auth|app|licen[cs]e|signing|encryption|master|service|db|database|admin|user|root|wi-?fi|account)[ -])$/i;
const SCHEME = /(?:Bearer|Basic|Token|Digest|Negotiate|ApiKey)[ \t]+/iy;
const CLOSES = { ')': '(', ']': '[', '}': '{' };

// A colon that is none of a name and its value: a package of Java's (com.auth0:java-jwt), and a host and its port
// (auth-service:8080, auth.example.com:443). No part of the name is a secret's word itself, but in the packages named here.
const KNOWN_PACKAGE = /^(?:io\.jsonwebtoken|com\.auth0|com\.google\.auth|org\.springframework\.session)$/;
const PACKAGE = /^(?:com|org|io|net|dev|jakarta|javax)\.[a-z\d][\w.-]*$/;
const ARTIFACT = /^[a-z][a-z\d]*(?:[-.][a-z\d]+)*(?::[\w.${}-]{1,60}){0,3}$/;
const HOST_NAME = /^(?:[a-z\d-]+-)?(?:service|svc|server|proxy|authproxy|authelia|api|web|gateway|backend)$|^[a-z\d-]+(?:\.[a-z\d-]+)+$/;
const SECRET_PART = /(?<!com)pass(?!port|ay)|pwd|secret|(?:^|[.-])(?:pw|token|key|auth|cookie|session|sid|psk|pin|credentials?)s?\d*(?=[.-][^.]*$|$)/;
const otherColon = (name, value) => (/^\d{2,5}$/.test(value) ? HOST_NAME.test(name) && (/-(?:service|svc|server|proxy|api|web|gateway|backend)$|^auth\./.test(name) ? !/pass(?!port)|pwd|secret/.test(name) : !SECRET_PART.test(name)) : (KNOWN_PACKAGE.test(name) || (PACKAGE.test(name) && !SECRET_PART.test(name))) && ARTIFACT.test(value));

/** Whether `word`, with `rest` of the line after it, is a word of a sentence and not a value. */
function inWords(word, rest) {
  const plain = word.replace(/[.,;:!?)]+$/, '');
  return !/[\d_=/+$#@*&^%~|\\-]/.test(plain) && !/\p{Ll}\p{Lu}/u.test(plain) && (SAID.test(plain) || /^[ \t]+[\p{L}(]/u.test(rest));
}

/**
 * Where the quoted text that opens before `from` ends: at its closing `quote`. One that is never closed, or not before the
 * next paragraph, takes the rest of its line and no more.
 */
function quoteEnd(text, from, quote) {
  let end = -1;
  if (quote.length > 1) end = text.indexOf(quote, from);
  else {
    for (let i = from; i < text.length && end === -1; i++) {
      if (text[i] === '\\') i++;
      else if (text[i] === quote) end = i;
    }
  }
  if (end !== -1 && !NEXT_BLOCK.test(text.slice(from, end))) return end;
  const line = text.indexOf('\n', from);
  return line === -1 ? text.length : line;
}
// An empty line, or a heading, a list, a quote or code in Markdown.
const NEXT_BLOCK = /\n(?=[ \t]{0,40}\r?\n|[ \t]{0,3}(?:#{1,6}[ \t]|[-*+>][ \t]|\d{1,9}[.)][ \t]|```|~~~))/;

// More of a value after a space: a word with a digit or a sign in it.
const MORE_VALUE = /(?:[ \t]{1,4}(?=[^\s"'`]{0,64}[\d#$%&!^])(?![\w.-]{1,64}[:=])[^\s"'`,;<>()[\]{}]{1,64}){1,8}/y;

/** The end of a value with no quotes: at white space or a quote, without what closes something before it. */
function valueEnd(text, from, inQuery, seen = {}) {
  const stop = inQuery ? /[&;#\s"'`<>]/g : /[\s"'`]|,(?=\s*[\w.-]{1,64}=)|;(?=\s|$)/g;
  // Many names may stand in one long word: where it ends is looked for once.
  if (!(seen.from <= from && from <= seen.end && seen.inQuery === inQuery)) {
    stop.lastIndex = from;
    Object.assign(seen, { from, end: stop.exec(text)?.index ?? text.length, inQuery });
  }
  let end = seen.end;
  if (end - from > 4096) return end;
  const opens = {}; // whether each bracket is open in the value
  for (; end > from; end--) {
    const c = text[end - 1];
    if (CLOSES[c] ? (opens[c] ??= text.slice(from, end).includes(CLOSES[c])) : !',;'.includes(c)) break;
  }
  return end;
}

const LIST = /\[[^\][{}]{0,4096}\]/y;
const QUOTED = /(["'`])((?:\\.|(?!\1)[^\\]){0,1024})\1/g;
const CODE_NAME = /^[a-z_$][A-Za-z_$]*(?:\??\.[A-Za-z_$]+)+$/;
// A part of a connection string after this one: ;Name=…
const NEXT_PART = /;[ \t]*[A-Za-z][\w ]{0,40}=/g;

function pairs(text, spans) {
  if (!/[=:]/.test(text)) return;
  let done = 0; // the end of the last connection string part or quoted value taken
  const seen = {}; // the end of the word being read
  // Where the next ;Name= is, looked for once from the left.
  NEXT_PART.lastIndex = 0;
  let part = 0;
  for (const m of text.matchAll(NAME)) {
    if (m.index < done) continue;
    const [all, nameQuote, word, sep] = m;
    const before = text.slice(Math.max(0, m.index - 80), m.index);
    // ${NAME:-x}: what stands in its place is read by defaults().
    if (sep[0] === ':' && /(?:\$\{|\{\$)$/.test(before)) continue;
    const name = (nameQuote ? '' : (FIRST.exec(before)?.[1] ?? '')) + word;
    if (!secretName(name)) continue;
    const mark = sep.replace(/[*_\s]/g, '');
    const spaced = /[ \t]/.test(sep);
    let from = m.index + all.length;
    QUOTE.lastIndex = from;
    const quote = QUOTE.exec(text)?.[0] ?? '';
    // ENV['TOKEN'] || 'x' has a value only in quotes.
    if (/^(?:\|\||\?\?)/.test(mark) && !quote) continue;
    // flag ? API_TOKEN : 'x' names no value.
    if (mark === ':' && !nameQuote && (all.includes(']') || (/^[ \t]/.test(sep) && /\?[^\n]*$/.test(before)))) continue;
    // key: and key= alone name a field of anything, but not in a list of name=value.
    const listed = mark === '=' && !spaced && !quote && /(?:^|[?&;\s])$/.test(before);
    if (/^private$/i.test(name) || (mark === ':' && /^keys?$/i.test(name)) || (spaced && /^key$/i.test(name))) continue;
    if (!quote && !listed && (mark === ':' ? /^(?:auth|session)$/i : /^(?:keys?|auth|session)$/).test(name)) continue;
    let end;
    if (quote) {
      from += quote.length;
      end = quoteEnd(text, from, quote);
    } else {
      while (part !== -1 && part <= from) part = NEXT_PART.exec(text)?.index ?? -1;
      SCHEME.lastIndex = from;
      if (/^(?:proxy-)?authorization$/i.test(name) && SCHEME.test(text)) from = SCHEME.lastIndex;
      if (from < done) continue;
      const inQuery = /[?&]$/.test(before);
      const inParts = mark === '=' && !inQuery && (/=[^;=]*;[ \t]*$/.test(before) || (part !== -1 && part - from < 4096 && /(?:^|["'])$/.test(before) && !text.slice(from, part).includes('\n')));
      if (text[from] === '[') LIST.lastIndex = from;
      const list = text[from] === '[' ? (LIST.exec(text)?.[0] ?? '') : '';
      if (list) {
        // Each text in a list of them.
        const items = [...list.matchAll(QUOTED)];
        for (const item of items) if (secretSetting(name, item[2])) spans.push({ start: from + item.index + 1, end: from + item.index + 1 + item[2].length });
        if (!items.length && list.length > 2 && /^[A-Z]/.test(word) && !spaced) spans.push({ start: from, end: from + list.length });
        done = from + list.length;
        continue;
      }
      // A list that goes on past this text, or holds others: its texts are read by the importer.
      if (text[from] === '[' && !/^\[[^\s"'`[\]{(]/.test(text.slice(from, from + 2))) {
        done = from + 1;
        continue;
      }
      if (inParts) {
        const close = /[;"'\n]/g;
        close.lastIndex = from;
        end = close.exec(text)?.index ?? text.length;
      } else if (/[{(]/.test(text[from] ?? '') && !/^\{\{|^\{\$?[\w.-]+\}/.test(text.slice(from, from + 80))) {
        if (nameQuote || spaced) continue; // what an object holds is judged by its own names
        end = valueEnd(text, from, inQuery, seen);
      } else end = valueEnd(text, from, inQuery, seen);
      if (/cookie$/i.test(name) && mark === ':') end = text.indexOf('\n', from) === -1 ? text.length : text.indexOf('\n', from);
      else if (mark === ':' && !nameQuote && !spaced && ((end - from < 200 && (otherColon(name, text.slice(from, end)) || DOES.test(text.slice(from, end)) || (RUNS.test(before) && /^[a-z:-]+$/.test(text.slice(from, end))))) || /[:/]$/.test(before))) continue;
      else if (spaced && inWords(text.slice(from, end), text.slice(end, end + 40))) continue;
    }
    const value = text.slice(from, end);
    // Postman's own words: Example "passwordReset": 200 OK. And a permission given to no one: encrypted-media=().
    if ((nameQuote && spaced && /^\d{3}$/.test(value) && /Example $/.test(before) && /^ [A-Z]/.test(text.slice(end, end + 2))) || value === '()') continue;
    // Pass: 12 of 14 tests.
    if (mark === ':' && /^pass$/i.test(name) && /^\d{1,3}$/.test(value) && /^[ \t]+of[ \t]+\d/.test(text.slice(end, end + 8))) continue;
    // password: | in YAML: the value stands on the lines below (valuesBelow).
    if (!quote && spaced && mark === ':' && /^[|>][+-]?\d?[+-]?$/.test(value)) continue;
    // The version of a package that is named for one: passlib==1.7.4.
    if (mark === '==' && /^\d+(?:\.[\w*]+)+$/.test(value)) continue;
    // Code that names another value: token: item.token, token = API_TOKEN. NAME=value with no space is no code.
    if (!quote && (mark !== '=' || spaced) && mark !== '==' && ((CODE_NAME.test(value) && secretName(value.split('.').at(-1))) || (/^[A-Z]+(?:_[A-Z]+)+$/.test(value) && secretName(value)))) continue;
    // A call or a comment in code (password = optional(string), /* … */) is no value of its own.
    if (!quote && spaced && /^(?:[A-Za-z_][\w.]*\(|\/\*)/.test(value)) continue;
    if (end <= from) continue;
    done = end;
    if (/^value$/i.test(value) && /^(?:\w+\.)?keys?$/i.test(name)) continue; // key=value says how a pair is written
    if ((!quote && noValue(value, true)) || !secretSetting(name, value) || (spaced && !quote && !secretSetting(name, value.replace(/[.,;:!?]+$/, '')))) continue;
    // auth: https://example.com/docs says where to read of it; DEPLOY_KEY: https://… is what the key is set to.
    if (mark === ':' && isAddress(value) && !/[_.-]|\p{Ll}\p{Lu}/u.test(name)) continue;
    // The next words too, when they are none of a sentence: password: x9 y8.
    if (!quote && spaced && mark === ':') {
      MORE_VALUE.lastIndex = end;
      end = MORE_VALUE.exec(text) ? MORE_VALUE.lastIndex : end;
      done = end;
    }
    spans.push({ start: from, end });
  }
}

// A name in YAML with its value on the lines below: password: |, password: and one more in, or tokens: and - x. An anchor,
// a tag or a comment may stand after the colon.
const MARKED = String.raw`(?:[ \t]{1,8}[&!][^\s"'#[\]{}]{0,60}){0,3}`;
const BELOW = new RegExp(String.raw`(?:^|\n)([ \t]{0,40})((?:-[ \t]{1,4})?)(["']?)([\p{L}_][\p{L}\w.-]{0,80})\3:${MARKED}(?:[ \t]{1,8}([|>][+-]?\d?[+-]?))?[ \t]{0,8}(?:#[^\n]{0,300})?\r?(?=\n)`, 'gu');
// And with a list on the same line: tokens: [x, y].
const FLOW = new RegExp(String.raw`(?:^|\n)[ \t]{0,40}(?:-[ \t]{1,4})?(["']?)([\p{L}_][\p{L}\w.-]{0,80})\1:${MARKED}[ \t]{1,8}\[([^[\]{}\n]{1,4096})\]`, 'gu');
// And with an anchor or a tag before its value: password: !!str x.
const TAGGED = new RegExp(String.raw`(?:^|\n)[ \t]{0,40}(?:-[ \t]{1,4})?(["']?)([\p{L}_][\p{L}\w.-]{0,80})\1:(?:[ \t]{1,8}[&!][^\s"'#[\]{}]{0,60}){1,3}[ \t]{1,8}(?![&!#|>[{\s])([^\n]{1,4096})`, 'gu');
const FIELD = /^(?:-[ \t]+)?["']?[\p{L}_][\p{L}\w.-]*["']?:(?:[ \t]|$)/u;
const LOOSE = /^(?:keys?|private|auth|sessions?|cookies?)$/i;

/**
 * Where the values stand in a YAML text on the lines under a secret's name, in a list beside it or after a tag: [{ start, end }], in
 * order. A line that names a field is judged by its own name. For a body that is YAML: in a note, such lines are a list in words.
 */
export function valuesBelow(text) {
  const spans = [];
  let under = { name: null, hides: null }; // the last name, read once for all the values under it
  const add = (name, start, raw) => {
    if (under.name !== name) under = { name, hides: settingsUnder(name) };
    const quote = /^(["'])[^]*\1$/.test(raw) && raw.length > 1 ? 1 : 0;
    const word = raw.slice(quote, raw.length - quote);
    if (word && !noValue(word, true) && under.hides(word)) spans.push({ start: start + quote, end: start + quote + word.length });
  };
  for (const m of text.matchAll(FLOW)) {
    if (!secretName(m[2]) || LOOSE.test(m[2])) continue;
    let at = m.index + m[0].length - m[3].length - 1;
    for (const item of m[3].split(',')) {
      add(m[2], at + item.length - item.trimStart().length, item.trim());
      at += item.length + 1;
    }
  }
  for (const m of text.matchAll(TAGGED)) {
    const value = m[3].replace(/[ \t]#[^\n]*$/, '').trimEnd();
    if (secretName(m[2]) && !LOOSE.test(m[2])) add(m[2], m.index + m[0].length - m[3].length, value);
  }
  let read = 0; // the end of the last lines read, so none is read twice
  for (const m of text.matchAll(BELOW)) {
    if (m.index < read || !secretName(m[4]) || LOOSE.test(m[4])) continue;
    const indent = m[1].length + m[2].length;
    let at = m.index + m[0].length + 1;
    while (at < text.length) {
      const stop = text.indexOf('\n', at) === -1 ? text.length : text.indexOf('\n', at);
      const line = text.slice(at, stop).trimEnd();
      const depth = line.length - line.trimStart().length;
      const item = m[5] ? 0 : (/^-[ \t]+/.exec(line.slice(depth))?.[0].length ?? 0);
      if (line && (depth < indent || (depth === indent && !item))) break;
      if (line && !m[5] && FIELD.test(line.slice(depth))) break;
      const word = line.slice(depth + item);
      if (m[5] || !word.startsWith('#')) add(m[4], at + depth + item, word);
      at = stop + 1;
    }
    read = at - 1;
  }
  return merged(spans);
}

// ${NAME:-value}, and Caddy's {$NAME:value}: what is used in place of one that isn't set.
const DEFAULT_OF = /(?:\$\{|\{\$)([A-Za-z_][\w.]{0,80})(:[-=?+]?|[-=?+])|[{}]/g;

/** The value given in the place of a secret's name, or of one that stands inside it. */
function defaults(text, spans) {
  if (!text.includes('{')) return;
  const open = []; // each { not closed: where its value starts and the names it stands under
  const values = []; // those of them with a value
  for (const m of text.matchAll(DEFAULT_OF)) {
    const under = values.at(-1);
    if (m[1] !== undefined) {
      if (under) under.inner = true;
      open.push({ from: m.index + m[0].length, names: [...(under?.names ?? []), m[1]].slice(-8), inner: false });
      values.push(open.at(-1));
    } else if (m[0] === '{') open.push(null);
    else {
      const one = open.pop();
      if (!one) continue;
      values.pop();
      let value = text.slice(one.from, m.index);
      // A } in a later paragraph closes something else.
      if (!one.inner && NEXT_BLOCK.test(value)) value = text.slice(one.from, valueEnd(text, one.from, false));
      // ${jjwt-api.version} is one name of Maven's.
      if (/\.version$/.test(value) && text[one.from - 1] === '-' && text[one.from - 2] !== ':') continue;
      if (value && !one.inner && one.names.some((name) => secretSetting(name, value))) spans.push({ start: one.from, end: one.from + value.length });
    }
  }
  // One that is never closed, to the next space.
  const rest = values.at(-1);
  if (rest) {
    const end = valueEnd(text, rest.from, false);
    if (end > rest.from && rest.names.some((name) => secretSetting(name, text.slice(rest.from, end)))) spans.push({ start: rest.from, end });
  }
}

// { name = "DB_PASSWORD", value = "…" }, in HCL, JSON or YAML.
const NAME_AND_VALUE = /(?<![\w.-])(\\{0,3}["']?)(?:name|key)\1\s{0,8}[:=]\s{0,8}(\\{0,3}["']?)([\w.-]{1,80})\2\s{0,8},?\s{0,40}(\\{0,3}["']?)value\4\s{0,8}[:=]\s{0,8}/gi;
const SCALAR = /[\w.+-]+/y;
// <password>…</password>
const ELEMENT = /<([A-Za-z_][\w.:-]{0,80})(?:\s[^<>]{0,200})?>([^<>]{1,4096})<\/\1>/g;

// ENV.fetch('TOKEN', 'x'), os.getenv("TOKEN", "x"), ENV.fetch('TOKEN') { 'x' }
const GETS = /(?<!\w)(?:fetch|getenv|get|env|lookup)\(\s{0,4}(["'])([\w.-]{1,80})\1\s{0,4}(?:,\s{0,4}|\)\s{0,4}\{\s{0,4})(?=(["']))/g;
// A part of a form: name="password", an empty line and its value.
const PART = /(?<![\w-])name="([^"\r\n]{1,80})"[^\r\n]{0,200}\r?\n(?:[\w-]{1,40}:[^\r\n]{0,200}\r?\n){0,4}\r?\n(?!--)([^\r\n]+)/g;

// variable "db_password" { default = "…" }: a Terraform variable and its default, wherever its text ended up.
const VARIABLE = /(?<![\w-])variable\s{1,8}"([\w.-]{1,80})"\s{0,8}\{((?:[^{}"]|"(?:[^"\\\n]|\\.){0,1024}"){0,2000})/g;
const DEFAULT = /(?<![\w-])default\s{0,20}=\s{0,20}(?:"((?:[^"\\]|\\.){0,1024})"|(\d{3,}))/;

/** The value that begins at `from`, after a field written in quotes or not (`quoted`): { start, end }. */
function valueAt(text, from, quoted, seen) {
  QUOTE.lastIndex = from;
  const quote = QUOTE.exec(text)?.[0] ?? '';
  if (quote) return { start: from + quote.length, end: quoteEnd(text, from + quote.length, quote) };
  if (!quoted) return { start: from, end: valueEnd(text, from, false, seen) };
  // In JSON, a number or a word; an object or a list is none.
  SCALAR.lastIndex = from;
  return { start: from, end: from + (SCALAR.exec(text)?.[0].length ?? 0) };
}

function byName(text, spans) {
  let done = 0;
  const seen = {};
  for (const m of text.matchAll(NAME_AND_VALUE)) {
    if (m.index < done) continue;
    const span = valueAt(text, m.index + m[0].length, m[4], seen);
    const value = text.slice(span.start, span.end);
    done = span.end;
    if (value && secretSetting(m[3], value) && !noValue(value)) spans.push(span);
  }
}

function named(text, spans) {
  if (text.includes('default')) {
    for (const m of text.matchAll(VARIABLE)) {
      const found = DEFAULT.exec(m[2]);
      const value = found?.[1] ?? found?.[2] ?? '';
      if (!value || namesValue(value) || !(secretSetting(m[1], value) || /(?<![\w-])sensitive\s{0,20}=\s{0,20}true/.test(m[2]))) continue;
      const start = m.index + m[0].length - m[2].length + found.index + found[0].lastIndexOf(value);
      spans.push({ start, end: start + value.length });
    }
  }
  if (/value/i.test(text)) byName(text, spans);
  if (text.includes('(')) {
    for (const m of text.matchAll(GETS)) {
      const from = m.index + m[0].length + 1;
      const end = quoteEnd(text, from, m[3]);
      if (end > from && secretSetting(m[2], text.slice(from, end))) spans.push({ start: from, end });
    }
  }
  if (text.includes('name="')) for (const m of text.matchAll(PART)) if (secretSetting(m[1], m[2])) spans.push({ start: m.index + m[0].length - m[2].length, end: m.index + m[0].length });
  if (text.includes('</')) for (const m of text.matchAll(ELEMENT)) if (!/^(?:key|private)$/i.test(m[1]) && secretSetting(m[1], m[2].trim())) spans.push({ start: m.index + m[0].length - m[1].length - 3 - m[2].length, end: m.index + m[0].length - m[1].length - 3 });
}

// ---- Commands

// --password X, --password=X, -Ddb.password=X, "--requirepass","X"
const FLAG = /(?<![\w-])-(-?[A-Za-z][\w.-]{0,80})(=|[ \t]{1,4}|["'][ \t]{0,4},?[ \t]{0,4}(?=["']))/g;
// mysql -pX, docker login -p X, sshpass -p X, redis-cli -a X, curl -u user:X, signtool /p X
const SHORT_FLAGS = [
  /(?<![\w-])(?:mysql|mysqldump|mysqladmin|mysqlimport|mysqlshow|mariadb|mariadb-dump|mariadb-admin)(?![\w-])[^\n;&|]{0,200}?[ \t"']-p(?=[^\s"'-]|["'][^\s"',\]])/g,
  /(?<![\w-])sshpass["']?[ \t,]{1,4}["']?-p["']?[ \t,]{0,4}(?=[^\s-])/g,
  /(?<![\w-])(?:redis|keydb)-cli(?![\w-])[^\n;&|]{0,200}?[ \t"']-a["']?[ \t,]{0,4}(?=[^\s-])/g,
  /(?<![\w-])(?:curl|wget|https?|lftp|ftp)(?![\w-])[^\n;|]{0,200}?[ \t"'](?:-[a-zA-Z]{0,6}[uU]|--user|--proxy-user)["']?[ \t,=]{0,4}["']?[^\s:"']{1,128}:(?=[^\s])/g,
  /(?<![\w-])mongo(?:sh|dump|restore|export|import|stat|top)?(?![\w-])[^\n;&|]{0,200}?[ \t"']-p["']?[ \t,]{0,4}(?=[^\s,-])/g,
  /(?<![\w-])(?:docker|podman|nerdctl|helm|oras|az|cf|oc)[ \t"',]{1,6}(?:[a-z]{1,20}[ \t"',]{1,6})?login(?![\w-])[^\n;&|]{0,200}?[ \t"']-p["']?[ \t,]{0,4}(?=[^\s,-])/g,
  /(?<![\w-])signtool(?:\.exe)?(?![\w-])[^\n;&|]{0,200}?[ \t]\/p[ \t]{1,4}(?=[^\s])/gi,
];
// echo user:X | chpasswd, and SQL's IDENTIFIED BY 'X' and PASSWORD 'X'.
const OTHER_COMMANDS = [/(?<![\w-])echo[ \t"',]{1,6}[\w.-]{1,64}:(?=[^\s"'|]{1,200}[ \t"',]{0,6}\|[ \t"',]{0,6}(?:sudo[ \t"',]{1,6})?chpasswd)/g, /(?<!\w)(?:IDENTIFIED(?: WITH \w{1,40})? BY|(?:WITH|ENCRYPTED|ROLE \w{1,64}|USER \w{1,64}) PASSWORD)[ \t]{1,4}(?=\\?['"])/gi];
// Words after a flag in a sentence: the --token option, use --password to log in.
const AFTER_FLAG = /^(?:options?|flags?|arguments?|parameters?|switch|settings?|values?|to|is|are|and|or|with|for|from|if|when|in|on|as|the|an?|must|should|can|may|will|instead|here|only|not|which|that)[.,;:]?$/i;
const URL_FLAG = /^(?:url|uri|dsn)$/;

// requirepass X, as redis.conf writes it.
const SETTING = /(?<![\w.-])(?:requirepass|masterauth),?[ \t]{1,8}(?=[^\s=:])/g;

/** text.matchAll(pattern), which makes a new expression each time, only for a text that has a match: most have none. */
const matches = (text, pattern) => (text.search(pattern) === -1 ? [] : text.matchAll(pattern));

function flags(text, spans) {
  if (!/-|signtool|requirepass|masterauth|identified|passw/i.test(text)) return;
  let done = 0; // the end of the last value read: a flag before it is a part of that value
  const take = (from, words) => {
    QUOTE.lastIndex = from;
    const quote = QUOTE.exec(text)?.[0] ?? '';
    const start = from + quote.length;
    const end = quote ? quoteEnd(text, start, quote) : valueEnd(text, start, false);
    const value = text.slice(start, end);
    done = Math.max(done, end);
    if (end <= start || noValue(value) || (words && !quote && AFTER_FLAG.test(value))) return;
    spans.push({ start, end });
  };
  for (const m of matches(text, FLAG)) {
    if (m.index < done) continue;
    const name = m[1].replace(/^-/, '');
    const property = m[1][0] === 'D' && m[2] === '=';
    if (property ? !secretName(name.slice(1)) : m[1][0] !== '-' && name.length < 3) continue;
    if (!property && (URL_FLAG.test(name) || !secretFlag(name) || /^no-/i.test(name))) continue;
    const from = m.index + m[0].length;
    const next = text.slice(from, from + 80);
    if (m[2] !== '=' && (/^["']?--?[A-Za-z]/.test(next) || /^["']?\.{0,2}\//.test(next))) continue;
    if (!/^["']/.test(m[2]) && !/^(?:true|false)\b/.test(next)) take(from, m[2] !== '=');
    else if (/^["']/.test(m[2])) take(from, false);
  }
  done = 0;
  for (const m of matches(text, SETTING)) {
    const from = m.index + m[0].length;
    if (m.index < done) continue;
    if (!/^[\p{L}]+[ \t]+[\p{L}(]/u.test(text.slice(from, from + 80))) take(from, true);
  }
  if (/chpasswd|identified|password/i.test(text)) for (const pattern of OTHER_COMMANDS) for (const m of text.matchAll(pattern)) take(m.index + m[0].length, false);
  for (const pattern of SHORT_FLAGS) for (const m of matches(text, pattern)) if (!/^\d+(?::\d+)?(?![\w@])/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 24)) || pattern !== SHORT_FLAGS[3]) take(m.index + m[0].length, false);
}

/** Where the passwords in the addresses of `text` stand, those with a scheme: [{ start, end }], in order. */
export function addressLogins(text) {
  const spans = [];
  logins(text, spans);
  return spans;
}

/** `spans` in order, with those that overlap or meet as one. */
function merged(spans) {
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  const all = [];
  for (const span of spans) {
    const last = all.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else all.push(span);
  }
  return all;
}

/** Where the passwords given to a command in `text` stand: [{ start, end }], in order, none overlapping. */
export function commandSecrets(text) {
  const spans = [];
  flags(text, spans);
  return merged(spans);
}

/** Where what is secret in `text` stands, but for keys by their shape: [{ start, end }], in order, none overlapping. */
export function textSecrets(text) {
  const spans = [];
  if (text.length < 4) return spans;
  logins(text, spans);
  bareLogins(text, spans);
  pairs(text, spans);
  defaults(text, spans);
  named(text, spans);
  flags(text, spans);
  return merged(spans);
}
