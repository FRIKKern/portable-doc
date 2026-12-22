// SPDX-License-Identifier: Apache-2.0
// maskedDoc: an importer that hides the password in every address of its file before it reads the file. The order
// is always the same: an address is decoded as its format writes it, looked at whole, and hidden once. Only then
// does the importer split, shorten or describe anything, so no part of the password is left for it to show. A file
// with no such password is read exactly as written. The importers of dependency and settings files use this;
// import-mask.test.mjs fails for one that does not.
//
// The shared masking (url-secret.js) decides what a password is. It reads a stand-in of the address, one character
// for each, in which what it does not know is spelled as something it does: an escape as its character, a \ as a
// letter, an IPv6 host as a name. Its finds are then hidden in the address as written.

import { MaskingRefused } from './url-mask-map.js';
import { hideUrlPassword, maskedImport, protectUrls } from './url-secret.js';

const HIDDEN = '(hidden)';
// The same with no brackets, which end an address, for an importer that reads the address on.
const HIDDEN_IN_ADDRESS = '%28hidden%29';
// A word: up to white space, a quote or < and >. An escape (with a line end too) and an expression are inside it.
const WORD = /(?:(?:#|\${1,2})\{[^{}\n]*\}|\\\r?\n|\\[^\r\n]|[^\s"'`<>\\])+/g;
const NAMED = /=(?=[a-z][a-z\d+.:-]*:\/\/)/gi;

// What a word is written with: an expression, a \ and its line end, an escape or an XML entity, else one character.
const EXPRESSION = String.raw`(?:#|\${1,2})\{[^{}\n]*\}|\\\r?\n`;
const ESCAPE = String.raw`\\(?:u\{[ \t]*[\da-fA-F]{1,6}[ \t]*\}|u[\da-fA-F]{4}|U[\da-fA-F]{8}|x[\da-fA-F]{1,2}|[0-7]{1,3}|[^\r\n])`;
const ENTITY = String.raw`&(?:amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-fA-F]{1,6});`;
const UNITS = {
  written: new RegExp(EXPRESSION, 'g'),
  escaped: new RegExp(`${EXPRESSION}|${ESCAPE}`, 'g'),
  xml: new RegExp(`${EXPRESSION}|${ENTITY}`, 'g'),
};
const NAMED_ESCAPES = { n: '\n', r: '\r', t: '\t', s: ' ', b: '\b', f: '\f', v: '\v', e: '\x1b', a: '\x07' };
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const fromCode = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : 'v');

// The character(s) a unit stands for.
function decoded(unit) {
  if (/^\\\r?\n$/.test(unit)) return '';
  if (unit[0] !== '\\' && unit[0] !== '&') return 'v'.repeat(unit.length);
  const body = unit.slice(1);
  if (unit[0] === '&') return body[0] === '#' ? fromCode(/^#x/i.test(body) ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)) : ENTITIES[body.slice(0, -1)];
  const hex = /^(?:[uU]\{?[ \t]*|x)([\da-fA-F]+)/.exec(body);
  if (hex && body.length > 1) return fromCode(parseInt(hex[1], 16));
  if (/^[0-7]+$/.test(body)) return fromCode(parseInt(body, 8));
  return NAMED_ESCAPES[body] ?? body;
}

// `word` as { text, at }: its stand-in, and where in the word each of its characters starts (null: the same place).
function standIn(word, units, slash) {
  let text = '';
  let at = null;
  let from = 0;
  const copy = (to) => {
    if (at) for (let i = from; i < to; i++) at.push(i);
    text += word.slice(from, to);
  };
  if (/[\\{&]/.test(word)) {
    for (const m of word.matchAll(units)) {
      at ??= Array.from({ length: from }, (_, i) => i);
      copy(m.index);
      // An expression after a : reads as a port, which a / or ? may follow: ${HOST}:${PORT}/x
      const chars = /^[#$]/.test(m[0]) && text.endsWith(':') ? '0'.repeat(m[0].length) : decoded(m[0]);
      for (let i = 0; i < chars.length; i++) at.push(chars.length === m[0].length ? m.index + i : m.index);
      text += chars;
      from = m.index + m[0].length;
    }
  }
  copy(word.length);
  at?.push(word.length);
  return { text: hostsRead(text.replaceAll('\\', slash)), at };
}

// A host, after its user and password with none of / ? and #, and its port; then a query's first field, or a # and an @.
const HOST = /(?:[^/?#]*@)?(?:(?:[a-z\d-]+(?:\.[a-z\d-]+)+|localhost)(?::\d{1,5})?|[$\w-]+(?:\.[$\w-]+)*:(?:\d{1,5}|0+))(?=\?[\w.%~-]+=|#@)/iy;
const IPV6 = /(?<=@|:\/\/)\[[\da-f:.]{2,45}\](?=[:/?#]|$)/gi;
// A :// after no scheme, or before one more /, is inside a password.
const NO_SCHEME = /(?<![a-z\d+.-]):\/\/|(?<!^[a-z\d+.:-]*|file):\/\/(?=\/)/gi;
const NO_HOST = /@(?!(?:[\w.$-]+|\{\w+\})(?:[:/?#()[\]{},;|]|$))(?=[^@]*@)/g;

// A user, its : and a password: what follows the : is no port.
const PASSWORD = /([^/:]*):(?!(?:\d{1,5}|0+)(?:[/?#;,|&]|$))[^@]*@/y;

// What is before the :// of a password that holds one: a user, or a user and the password's start. A list's next
// address has only its scheme there, after a comma.
const USER_THEN_SLASHES = /^(?:[^/?#@,|;]*|[^/]*:[^/:,|;]*)$/;

// `text` with each address spelled so that its parts are plain to see:
//   its host      an IPv6 host as a name, and an @ after a host, which ends no user, as a letter: /@scope/name,
//                 ?package=@org/name, ?email=a@b.example
//   its password  what follows user: and is no port is a password, so a sign in it that would end it is a letter, and so
//                 is every @ before the last one that can end it
function hostsRead(text) {
  if (!text.includes('@') && !text.includes('[')) return text;
  // An @ with no host after it is part of what comes before a later @.
  text = text.replace(IPV6, (host) => `v.${'v'.repeat(host.length - 2)}`).replace(NO_HOST, 'v').replace(NO_SCHEME, ':vv');
  const lastAt = text.lastIndexOf('@');
  let nextAt = -1;
  let out = '';
  let from = 0;
  const write = (to, change) => ((out += change ? change(text.slice(from, to)) : text.slice(from, to)), (from = to));
  const plainHost = (end) => {
    HOST.lastIndex = from;
    if (!HOST.test(text)) return false;
    write(HOST.lastIndex, (s) => s.replace(/@(?=[^@]*@)/g, 'v'));
    write(end, (s) => s.replaceAll('@', 'v'));
    return true;
  };
  for (let at = text.indexOf('://'); at !== -1; ) {
    let next = text.indexOf('://', at + 3);
    write(at + 3);
    // user://password@host: the :// is the : after the user and a password that starts with //.
    if (next !== -1 && USER_THEN_SLASHES.test(text.slice(at + 3, next)) && lastAt > next) {
      write(next + 1);
      write(next + 3, () => 'vv');
      next = text.indexOf('://', from);
    }
    const end = next === -1 ? text.length : next;
    if (/file:\/\/$/i.test(text.slice(Math.max(0, at - 4), at + 3))) write(end, (s) => s.replaceAll('@', 'v'));
    else if (!plainHost(end)) {
      // As one piece up to the first @; then, before the next / ? or #, up to the last.
      if (nextAt < from) nextAt = lastAt < from ? text.length : text.indexOf('@', from);
      if (nextAt < end) {
        PASSWORD.lastIndex = from;
        const m = PASSWORD.exec(text);
        if (m && PASSWORD.lastIndex <= end) {
          write(from + m[1].length, (s) => s.replace(/[?#@]/g, 'v'));
          write(PASSWORD.lastIndex - 1, (s) => s.replace(/[/?#;,|&]/g, 'v'));
        } else if (!text.slice(from, nextAt).includes('/')) write(nextAt);
        if (text[from] === '@') {
          const rest = text.slice(from, end);
          const stop = rest.search(/[/?#,]/);
          const last = rest.lastIndexOf('@', stop === -1 ? rest.length : stop);
          write(from + last, (s) => s.replaceAll('@', 'v'));
          write(from + 1);
          plainHost(end);
        }
      }
    }
    write(end);
    at = next;
  }
  return out + text.slice(from);
}

// A value that only names a variable, filled in later, or that an importer has hidden already. Each starts with a
// sign no other part of a value may hold, so there is one way to read a run of them.
const VARIABLE = String.raw`#\{[^{},|]*\}|\${1,2}\{\{?[ \t]*[A-Za-z_][\w.]*[ \t]*\}?\}|\$\([\w.]+\)|\{\{[^{}]*\}\}|\{\$\w+\}|\{env\.\w+\}|%[A-Z_][A-Z\d_]*%|%s|%\(\w+\)s|\(hidden\)`;
const VARIABLES = new RegExp(`${VARIABLE}|\\$[A-Z_][A-Z\\d_]*(?![a-z])`, 'g');
const NGINX_VARIABLES = new RegExp(`${VARIABLE}|\\$[A-Za-z_][A-Z\\d_]*(?![a-z])|\\$[a-z_][a-z\\d_]*(?![A-Z])`, 'g');
const onlyNames = (value, names) => /^\0+[()[\]:;,.…]*$/.test(value.replace(names, '\0'));
const onlyNamesUser = (user, names) => /^(?:[\w.~%\0-]*:)?\0+$/.test(user.replace(names, '\0'));

// The names written with % that the shared masking reads in a whole address: in a command it leaves them.
const IN_COMMAND = { permitted: () => true };

// The passwords in one word, as [start, end] places in it.
function passwords(word, { text, at }, { variables = VARIABLES, command, unit }) {
  const scheme = text.indexOf('://');
  const slash = text.indexOf('/');
  const query = slash === -1 ? -1 : text.indexOf('?', slash);
  // Where the first address starts: a scheme, or the query of a path.
  const address = scheme === -1 ? query : query === -1 ? scheme : Math.min(scheme, query);
  if (address === -1) return [];
  const opened = [...text.slice(0, Math.min(address, 64))].map((c) => ({ '[': ']', '(': ')', '{': '}' })[c] ?? '').join('');
  const found = [];
  const read = (part, offset) => {
    for (const { start, end } of protectUrls(part, command ? IN_COMMAND : undefined).spans) {
      const a = start + offset;
      let b = end + offset;
      // The bracket that closes one opened before the address is not the value's: [https://h/x?token=…]
      while (b === text.length && b > a + 1 && opened.includes(text[b - 1])) b--;
      if (a <= address || (unit && /sig(?:nature)?=$/i.test(text.slice(Math.max(0, a - 12), a)))) continue;
      const place = at ? [at[a], at[b]] : [a, b];
      const value = word.slice(place[0], place[1]);
      if (onlyNames(value, variables)) continue;
      if (text[b] === '@') {
        const user = text.lastIndexOf('://', a) + 3;
        if (user > 2 && onlyNamesUser(word.slice(at ? at[user] : user, place[1]), variables)) continue;
      }
      found.push(place);
      // A systemd command's reader hides what follows an = when a secret word is before it: here that word is hidden.
      const equals = unit && text[b] === '@' && SECRET_WORD.test(value) ? text.indexOf('=', b) : -1;
      if (equals !== -1) {
        const stop = text.slice(equals).search(/[&;,\s]/);
        const last = stop === -1 ? text.length : equals + stop;
        if (last > equals + 1) found.push(at ? [at[equals + 1], at[last]] : [equals + 1, last]);
      }
    }
  };
  read(text, 0);
  // A name written with % is read only in a whole address, one with no brackets or commas: its value may hold them.
  if (text.includes('%') && !command) {
    const bare = text.replace(/^[()[\]{}]+|[()[\]{}.,;]+$/g, (edge) => ' '.repeat(edge.length));
    const from = bare.length - bare.trimStart().length;
    for (const m of bare.trim().matchAll(/[^;\s"'`<>]+?(?=[|,][a-z][a-z\d+.:-]*:\/\/|[;\s"'`<>]|$)/gi)) {
      const scheme = Math.max(0, m[0].search(/[a-z][a-z\d+.-]*:\/\//i));
      read(m[0].slice(scheme).replace(/[()[\]{},|]|%(?![\da-f]{2})/gi, 'v'), from + m.index + scheme);
    }
  }
  // The address after a name= is a whole one too.
  let from = 0;
  for (const name of text.matchAll(NAMED)) read(text.slice(from, name.index + 1), from), (from = name.index + 1);
  if (from) read(text.slice(from), from);
  return found;
}

const SECRET_WORD = /key|token|secret|pass|pwd|auth|credential/i;
const MAY_HOLD = /[@=\\]|&#/;

/**
 * `text` with the passwords in its addresses shown as (hidden). `format` says how the text is written:
 * `units`: 'escaped' (a \ starts an escape) or 'xml' (entities); else a \ is itself.
 * `variables`: 'nginx', where $name is a variable.
 * `commands`: (text) => [[start, end, how], ...], the shell commands in it, where the shared masking leaves a name
 * written with %. `how` is 'own' to hide nothing, where the importer does it as it shows the command, 'part' where the
 * shared masking reads the command after this, or 'unit' for a systemd command, whose reader decides on a signature.
 * `leave`: words the importer reads itself.
 * `optional`: in a command, an address too long for this is left to the importer's own pass.
 */
export function hideInAddresses(text, { units = 'written', variables, commands, optional, leave } = {}) {
  if (!/[/\\]|&#/.test(text)) return text;
  const inCommand = commands?.(text) ?? [];
  let next = 0;
  return text.replace(WORD, (word, index) => {
    if (!word.includes('/') && !word.includes('\\') && !word.includes('&#')) return word;
    if (!MAY_HOLD.test(word) || leave?.test(word)) return word;
    while (next < inCommand.length && inCommand[next][1] <= index) next++;
    const command = next < inCommand.length && inCommand[next][0] <= index;
    const how = command ? inCommand[next][2] : '';
    if (how === 'own') return word;
    const format = { variables: variables === 'nginx' ? NGINX_VARIABLES : VARIABLES, command, unit: how === 'unit' };
    let found;
    try {
      found = passwords(word, standIn(word, UNITS[units], 'v'), format);
    } catch (error) {
      if (optional && command && error instanceof MaskingRefused && error.code === 'masking_limit') return word;
      throw error;
    }
    // A comment in a format with escapes is written plainly, so a \ there is read as itself too.
    if (units === 'escaped' && word.includes('\\')) for (const place of passwords(word, standIn(word, UNITS.written, '/'), format)) found.push(place);
    if (!found.length) return word;
    found.sort((a, b) => a[0] - b[0]);
    let out = '';
    let at = 0;
    for (let i = 0; i < found.length; ) {
      const [start] = found[i];
      let [, end] = found[i];
      for (i++; i < found.length && found[i][0] < end; i++) end = Math.max(end, found[i][1]);
      out += word.slice(at, start) + (how === 'unit' || how === 'part' ? HIDDEN_IN_ADDRESS : HIDDEN);
      at = end;
    }
    return out + word.slice(at);
  });
}

// A shell command as an importer shows it: its addresses, then the shared masking's own rules for the whole of it.
const ALL = (text) => [[0, text.length, 'part']];
export function hideInCommand(command, units, shared = hideUrlPassword) {
  const hidden = hideInAddresses(command, { units, commands: ALL });
  return hidden === command ? shared(command) : shared(hidden).replaceAll(HIDDEN_IN_ADDRESS, HIDDEN);
}

/**
 * What `read` (an importer's reader: source, limits, options → { doc, notices }) gives for `source` with the
 * passwords in its addresses hidden; `format` as for hideInAddresses. Masking that cannot finish is a usage
 * failure, never a throw (decision 0022).
 */
export function maskedDoc(read, source, limits, options, format) {
  return maskedImport(() => read(typeof source === 'string' ? hideInAddresses(source, format) : source, limits, options));
}
