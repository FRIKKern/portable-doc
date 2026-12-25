// SPDX-License-Identifier: Apache-2.0
// Where what is secret stands in a request, by the rule the imports share (secret-name.js, secret-text.js): what an import of
// requests hides beside what its own steps have found. Each gives places (places.js) in the text as it is written.
//
//   a text (a note, a header's value, an address) ─► textIn
//   a body, whatever its type says it is ──────────► bodyPlaces: JSON or nearly so, by its names; any other as a text
//   the finished doc ──────────────────────────────► written: every text in it, each written once
//
// In JSON, with {{id}} for a value too and with one line after another (NDJSON), a place lies inside one text or is one whole
// number, with a mark in quotes (walk, within): so it is JSON still, with the same names, and written() looks once more.
// Nothing is hidden for being equal to something else.
//
// A field goes by the names that are a secret's in a request too (requestUnder): in a request and an answer, a .http file's
// variables, an <input>, and an address in any text.

import { hideLastly, textPlaces } from './masked-doc.js';
import { andThen, joined, moved, pairPlaces, put } from './places.js';
import { knownKeySpans } from './plain-keys.js';
import { isAddress, isErrorCode, isOrdinary, isSentence, requestKind, requestUnder, secretGroup, secretName, settingsUnder } from './secret-name.js';
import { commandSecrets, valuesBelow } from './secret-text.js';
import { isJsonText } from './url-mask-readers.js';

// What textPlaces can find something by: a secret's word, a flag, or what a key's shape has. A text with none of it, as
// most texts in a body are, is not read further.
const TELLS =
  /@|-[A-Za-z]|\w{16}|key|token|secret|pass|pasw|pw|priv|sess|cookie|jwt|bearer|cred|auth|encrypted|kennwort|wachtwoord|contras|senord|mnemonic|sid|pat|psk|sig|totp|otp|pin|mfa|seed|login|hook|eyj|xox|xapp|sg\.|whsec|gocspx|sk-|aiza|gl[a-z]{2,5}-|:aa|sensitive/i;
const tells = (text) => TELLS.test(text) || (text.includes('=') && /[/?&;]/.test(text));

const ESCAPE = /%[\da-f]{2}/i;

/** Where what is secret in the text `text` stands, but for what TELLS shows can't be there. */
export const textIn = (text) => joined(foundIn(text), fieldsIn(text));
// Its two halves. Who cuts a place where a field or a JSON text ends, cuts each before they are joined: joined first, a password
// that goes on past the field (https://kari:Vinter7&Sol9@h) would be cut with the field it began in.
const foundIn = (text) => (tells(text) ? textPlaces(text) : []);
function fieldsIn(text) {
  const coded = ESCAPE.test(text) ? codedIn(text) : [];
  return text.includes('=') && (/[?&#]/.test(text) || (text.includes(';') && /:\/\/|^(?:\/|\{\{)/.test(text))) ? joined(coded, askedIn(text)) : coded;
}
// The fields of an address in a text that are a secret's in a request alone: https://h/cb?code=…, https://h/cb;code=…, and a
// {{variable}} whole, with a space in it or not. In a page's script, a&&code=="Enter" asks and sets nothing.
const ASKED = /(?<=[?&#;])([^\s?&#;="'`<>\\]{1,200})=(?!=+["'`\s])(\{\{[^{}"\n]{0,200}\}\}(?![^\s&#;"'`<>\\])|[^\s&#;"'`<>\\]+)/g;
const askedIn = (text) =>
  Array.from(text.matchAll(ASKED)).flatMap(({ 0: all, 1: name, 2: value, index }) => (isRequestName(decode(name)) && requestUnder(decode(name))(decode(value)) ? [{ start: index + name.length + 1, end: index + all.length }] : []));

// Those of an address, where the fields of its path end as its query begins: /cb;code=x?page=2.
function askedOf(url) {
  const query = url.includes('?') ? url.indexOf('?') : url.length;
  return [...askedIn(url.slice(0, query)), ...moved(askedIn(url.slice(query)), query)];
}

// What is asked of a name, or of a value under one: a body says the same few over and over.
function remembered(ask) {
  const asked = new Map();
  return (name) => {
    let is = asked.get(name);
    if (is === undefined) {
      if (asked.size > 2000) asked.clear();
      is = ask(name);
      if (name.length < 100) asked.set(name, is);
    }
    return is;
  };
}
const isSecretName = remembered((name) => !/^private$/i.test(name) && secretName(name));
// Whether it is one in a request, whatever it is elsewhere: code, otp, pin.
const isRequestName = remembered((name) => requestKind(name) !== '');

const none = () => false;
/**
 * Whether a value of the field `name` of a request is hidden, as a function of the value: the name is read once for them all.
 * `inJson`: it stands in JSON, the only place where a sentence under an ordinary word is shown.
 */
function fieldUnder(name, inJson = false) {
  if (!isSecretName(name)) return isRequestName(name) ? requestUnder(name, inJson) : none;
  const hidden = settingsUnder(name);
  // As in a text, auth: https://… says where to read of it.
  const oneWord = !/[_.-]|\p{Ll}\p{Lu}/u.test(name);
  // "compassion": "kindness first" is no secret; one word alone, or a number, may be one.
  const ordinary = inJson && isOrdinary(name);
  return (value) => hidden(value) && !(oneWord && isAddress(value)) && !(ordinary && isSentence(value));
}
/** Whether `value`, the field `name` of a request, is hidden. */
export const fieldSecret = (name, value) => fieldUnder(name)(value);

// ---- JSON

/** Whether all in an object or a list under `name` is hidden, but for the fields of OPEN. */
const isGroup = (name) => name !== null && isSecretName(name) && secretGroup(name);
// How many pass: "pass": { "count": 3, "percent": 92.5 }. A PIN has four digits or more.
const RESULTS = /^pass$/i;
const FEW = /^\d{1,3}(?:\.\d{1,3})?$/;
const OPEN = {
  text: new Set('type format kind pattern $ref required name title label description summary user username login email'.split(' ')),
  number: new Set('minlength maxlength minitems maxitems min max length size count expiresin ttl'.split(' ')),
  time: new Set('created updated expires expiry issued lastused'.split(' ')),
};
const TIME = /^\d{4}-\d\d-\d\d(?:[T ][\d:.,+Z-]{0,30})?$/;

const underSecret = settingsUnder('secret');
/** Whether a value of the field `name`, in a group under a secret's name (isGroup), is hidden: a function of it, and of whether it is quoted. */
function inGroupUnder(name) {
  const field = name.length > 100 ? '' : name.toLowerCase().replace(/[^a-z\d$]/g, '');
  const [text, number, time] = [OPEN.text.has(field), OPEN.number.has(field), OPEN.time.has(field.replace(/at$/, ''))];
  return (value, quoted) => {
    if (quoted ? text : number && /^\d{1,10}$/.test(value)) return false;
    if (time && (quoted ? TIME : /^\d{10,13}$/).test(value)) return false;
    // Nothing, yes or no, and what only names another value.
    return underSecret(value);
  };
}

// What matters in JSON: a variable of the request's tool ({{user_2}}, {{$randomInt 5 200}}), taken whole; a quote; what opens,
// parts and closes; and a number or a word.
const TOKEN = /\{\{[^{}"\n]{0,200}\}\}|["'[\]{},]|[^\s"'`[\]{},:()<>;=&]+/g;
const COLON = /\s*:/y;
// A variable with what is written right up to it: {{prefix}}4829.
const VARIABLES = /(?:\{\{[^{}"\n]{0,200}\}\}|[^\s"'`[\]{},:]|:(?![\s"'[]|\{(?!\{)|$))+/y;

// No more than {{variables}} and signs, as {{host}}:{{port}}, or with a name after them: {{code}}cookie: is no value.
const isVariable = (raw) => raw.startsWith('{{') && (raw.endsWith(':') || !/[\p{L}\p{N}]/u.test(raw.replace(VARIABLE, '')));

/** The end of the JSON string that begins at `at`: where its closing quote stands, or -1 for one that is never closed. */
function closing(text, at) {
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '"') return i;
  }
  return -1;
}
const lineEnd = (text, from) => (text.indexOf('\n', from) === -1 ? text.length : text.indexOf('\n', from));

/** A name as JSON reads it: to\u006ben is token. */
function nameOf(raw) {
  if (!raw.includes('\\')) return raw;
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return raw;
  }
}

/** The JSON text of `raw`, and where each of its letters stands in `raw`: `at[i]` for the i-th, and its end last. */
function decoded(raw) {
  const at = [];
  let text = '';
  for (let i = 0; i < raw.length; ) {
    at.push(i);
    if (raw[i] !== '\\' || i + 1 === raw.length) {
      text += raw[i++];
      continue;
    }
    const code = raw[i + 1] === 'u' && /^[\da-f]{4}$/i.test(raw.slice(i + 2, i + 6)) ? parseInt(raw.slice(i + 2, i + 6), 16) : -1;
    text += code !== -1 ? String.fromCharCode(code) : ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[raw[i + 1]] ?? raw[i + 1]);
    i += code !== -1 ? 6 : 2;
  }
  at.push(raw.length);
  return { text, at };
}

// What stands beside an error's code in an answer, or is the name of the object it stands in.
const BESIDE_ERROR = /^(?:message|msg|error|errors|error_?description|error_?message|detail|details)$/i;
const OF_ERROR = /^(?:error|errors|extensions)$/i;
// "card": { "number": "4000 0012 3456 7899" }
const CARD = /cards?$/i;
const CARD_DIGITS = /^(?:\d[ -]?){12,19}$/;

const PLAIN_LIST = Object.freeze({ list: true, name: null, group: false, owner: null, of: null, from: 0 });

/**
 * One walk through `text` as JSON, whether it is whole or not. `values` are the places of the values a name tells: the name
 * beside one, above it, or next to it in the same object ({ "name": "db_password", "value": … }). `texts` are the strings:
 * [start, end, start, end, …], inside their quotes, and `names` where those begin that are a field's name in JSON: they stay
 * as they are. `kind` is 'strict' for JSON, 'loose' for what is nearly so, where a name
 * may have no quotes or single ones, and 'text' for any other, where a word with no quotes is one of a sentence. A group
 * that is never closed hides its first value alone, with the {{variables}} before it, but all of them where the text `goesOn`: it
 * is the beginning of one.
 * In an `answer`, a code that an error is known by is shown.
 */
function walk(text, mark, kind, goesOn, answer = false) {
  const loose = kind === 'loose';
  const found = []; // the values that may be hidden: { start, end, write, hide, inGroup }
  const texts = [];
  const names = new Set();
  const groups = []; // [from, to] in `found`: all of them stand in a group
  const stack = [];
  let watched = 0; // how many of the open ones are a group, or a value next to its name
  let name = null; // the name before this value
  let bareName = false;
  let line = -1; // where this line ends, looked for once
  // What is asked of each name, once for all the values under it: a list may hold a million, and the name be as long.
  const known = new Map();
  const under = (own) => {
    if (!known.has(own)) {
      const isAsked = own !== null && !isSecretName(own) && isRequestName(own);
      const isCode = answer && isAsked && requestKind(own) === 'code';
      const hides = own === null ? none : fieldUnder(own, kind !== 'text');
      // A list may hold the same {{variable}} a hundred thousand times.
      known.set(own, { hides: isAsked ? remembered(hides) : hides, isAsked: isAsked && kind !== 'text', isCode, group: isGroup(own), inGroup: inGroupUnder(own ?? '') });
    }
    return known.get(own);
  };
  let unquoted = 0; // up to here, a ' is no quote
  // The name a value goes by: its own, that of the list it stands in, or in "session": { "value": … } the one above it.
  const nameHere = (top) => {
    if (!top || (name !== null && (top.list || top.name === null || !/^value$/i.test(name)))) return name;
    return top.list || (name !== null && under(top.name).hides !== none) ? top.name : name;
  };

  const value = (start, end, raw, write) => {
    const top = stack.at(-1);
    const own = nameHere(top);
    const owner = top?.list ? top.owner : top && /^value$/i.test(name ?? '') ? top : null;
    const quoted = write !== undefined;
    if (top && !top.list && quoted && /^(?:name|key)$/i.test(name ?? '') && raw.length <= 200 && isSecretName(raw)) top.label = raw;
    const isCard = quoted && top && !top.list && top.name?.length <= 100 && /^number$/i.test(name ?? '') && CARD.test(top.name) && CARD_DIGITS.test(raw);
    name = null;
    if (raw === '' || !(quoted || kind !== 'text' || /^-?\d/.test(raw))) return;
    const { hides, inGroup, isCode } = under(own);
    const hide = isCard || ((quoted || !bareName) && hides(raw));
    if (!hide && !watched && !owner) return;
    if (owner) owner.values.push(found.length);
    if (hide && isCode && top && !top.list && isErrorCode(raw)) top.codes.push(found.length);
    const isCount = watched === 1 && !quoted && !top.list && RESULTS.test(top.name ?? '') && FEW.test(raw);
    found.push({ start, end, write: write ?? `"${mark}"`, raw, hide, inGroup: watched > 0 && !isCount && inGroup(raw, quoted) });
  };
  const open = (list) => {
    const top = stack.at(-1);
    const own = nameHere(top);
    const owner = top?.list ? top.owner : top && /^value$/i.test(name ?? '') ? top : null;
    name = null;
    if (list && own === null && !owner) return stack.push(PLAIN_LIST);
    const one = { list, name: own, group: under(own).group, owner: list ? owner : null, of: list ? null : owner, from: found.length, values: [], ranges: [], label: null, codes: [], isError: !list && own !== null && OF_ERROR.test(own) };
    if (one.group || one.of) watched++;
    return stack.push(one);
  };
  let firsts = []; // for those never closed: where the first value from each of `found` on ends, past the {{variables}} before it
  const close = (whole) => {
    const one = stack.pop();
    if (!one || one === PLAIN_LIST) return;
    const range = [one.from, whole ? found.length : (firsts[one.from] ?? found.length)];
    if (one.group) groups.push(range);
    if (one.of) one.of.ranges.push(range);
    if (one.group || one.of) watched--;
    if (one.isError) for (const i of one.codes) found[i].hide = false;
    if (one.label === null) return;
    const { hides, group } = under(one.label);
    for (const i of one.values) if (hides(found[i].raw)) found[i].hide = true;
    if (group) for (const inside of one.ranges) groups.push(inside);
  };

  let read = 0; // up to here, a value with a {{variable}} in it is read: none is read again from each variable in it
  /** Where the value from `start` on ends, with all that is written right up to its {{variables}}, or `end` where that is a name. */
  const wholeEnd = (start, end) => {
    if (start < read) return end;
    VARIABLES.lastIndex = start;
    VARIABLES.test(text);
    // What stands before a : is a name, with a space between or not.
    COLON.lastIndex = read = VARIABLES.lastIndex;
    return COLON.test(text) ? end : read;
  };

  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    const [sign] = m;
    let end = TOKEN.lastIndex;
    if (sign === '{' || sign === '[') open(sign === '[');
    else if (sign === '}' || sign === ']') {
      name = null;
      close(true);
    } else if (sign === ',') name = null;
    else if (sign.startsWith('{{')) {
      // With no quotes too, {{Sommer9}} may be the PIN itself.
      const own = nameHere(stack.at(-1));
      // In a text that is no JSON a value with no quotes is a number alone: the one after {{prefix}} is read by itself.
      if (under(own).isAsked) {
        end = wholeEnd(m.index, end);
        const all = text.slice(m.index, end);
        if (under(own).hides(all)) value(m.index, (TOKEN.lastIndex = end), all);
      }
      name = null;
    } else {
      let inner = sign;
      let start = m.index;
      const quoted = sign === '"' || sign === "'";
      let closed = true;
      if (sign === '"') {
        start++;
        end = closing(text, m.index);
        closed = end !== -1;
        if (!closed) end = text.length;
      } else if (sign === "'") {
        if (!loose || m.index < unquoted) continue;
        if (line < start++) line = lineEnd(text, start);
        for (end = start; end < line && text[end] !== "'"; end++) if (text[end] === '\\') end++;
        if (end >= line) {
          unquoted = line;
          continue;
        }
      }
      if (quoted) {
        inner = text.slice(start, end);
        texts.push(start, end);
        TOKEN.lastIndex = Math.min(end + 1, text.length);
      }
      COLON.lastIndex = TOKEN.lastIndex;
      if (closed && (quoted || loose) && COLON.test(text)) {
        name = nameOf(inner);
        if (answer && stack.length && !stack.at(-1).list && BESIDE_ERROR.test(name)) stack.at(-1).isError = true;
        bareName = !quoted;
        if (kind === 'strict') names.add(start);
        TOKEN.lastIndex = COLON.lastIndex;
        continue;
      }
      // A number with a variable right after it is one value: 4829{{x}}.
      if (!quoted && text.startsWith('{{', end)) {
        const { isAsked, hides } = under(nameHere(stack.at(-1)));
        const to = isAsked ? wholeEnd(start, end) : end;
        const all = text.slice(start, to);
        if (isAsked && hides(all)) [inner, end, TOKEN.lastIndex] = [all, to, to];
      }
      // One that is never closed is hidden to the end of its line.
      if (!closed && !goesOn) end = lineEnd(text, start);
      value(start, end, quoted ? nameOf(text.slice(start, end)) : inner, quoted ? mark : undefined);
      if (!closed) break;
    }
  }
  if (stack.length && !goesOn) {
    firsts = new Int32Array(found.length);
    for (let i = found.length - 1; i >= 0; i--) firsts[i] = isVariable(found[i].raw) ? (firsts[i + 1] ?? i + 1) : i + 1;
  }
  while (stack.length) close(goesOn);

  // How many groups each value stands in, counted from where they begin and end.
  const steps = new Int32Array(found.length + 1);
  for (const [from, to] of groups) if (from < to) (steps[from]++, steps[to]--);
  const values = [];
  let inside = 0;
  found.forEach(({ start, end, write, hide, inGroup }, i) => {
    inside += steps[i];
    if (hide || (inside && inGroup)) values.push({ start, end, write });
  });
  return { values, texts, names };
}

/** Where the JSON escape that `at` stands inside begins (\n, \", \u0041), or -1. */
function escapeAt(text, at) {
  for (let from = at - 1; from >= at - 5 && from >= 0; from--) {
    if (text[from] !== '\\') continue;
    let first = from;
    while (first > 0 && text[first - 1] === '\\') first--;
    // Of several, two and two are one.
    if ((from - first) % 2) from--;
    const length = /^\\u[\da-f]{4}$/i.test(text.slice(from, from + 6)) ? 6 : 2;
    return from + length > at ? from : -1;
  }
  return -1;
}

// A number, a word or a name with no quotes. A : with no space after it is a part of it: password: x9:y8.
const BARE = /(?:[^\s"'`[\]{},:()<>;=&]|:(?![\s"'`[\]{},()<>;=&]|$))+/g;
const LITERAL = /^(?:true|false|null)$/;

/**
 * `places` found by reading a JSON `text` as a text, held to what one may be in JSON, whichever rule found it. It lies inside
 * one of the `texts`, and neither begins nor ends inside an escape: in "deploy --token x\"" the \ is none of the value. Or it
 * is one whole number, or word with no quotes, and its mark has quotes. What reaches further is cut to that; what begins at a
 * quote or a bracket goes, and so do true, false and null. A name (`names`) stays as it is.
 *
 * `isData` is false for a text that only begins as JSON does ([db], password = x): outside its quotes, any place may stand there.
 */
function within(text, places, { texts, names }, { mark, isData, strict }) {
  const out = [];
  let i = 0;
  let done = 0; // the end of the last one outside the texts
  const bare = (from, to, all) => {
    // From the beginning of the word it begins in.
    while (from > done && !/[\s"'`[\]{},:()<>;=&]/.test(text[from - 1])) from--;
    BARE.lastIndex = from;
    for (let m = BARE.exec(text); m && m.index < to && (all || m.index === from); m = BARE.exec(text)) {
      done = m.index + m[0].length;
      if (!LITERAL.test(m[0])) out.push({ start: m.index, end: done, write: `"${mark}"` });
    }
  };
  for (const place of places) {
    while (i < texts.length && texts[i + 1] <= place.start) i += 2;
    let { start } = place;
    if (i < texts.length && start >= texts[i]) {
      if (names.has(texts[i])) continue;
      let end = Math.min(place.end, texts[i + 1]);
      const from = escapeAt(text, start);
      const to = escapeAt(text, end);
      if (from !== -1) start = from;
      if (to !== -1) end = to + 1 === end ? to : to + 6;
      // A part of a command in this very text ends at the next quote or line break in it: insideTexts reads all of it.
      if (strict && /[\s\\]/.test(text.slice(Math.max(texts[i], start - 300), start))) end = start + (/\\["nrt]/.exec(text.slice(start, end))?.index ?? end - start);
      if (end > start) out.push({ ...place, start, end });
      continue;
    }
    // Outside them: up to the next one.
    let end = i < texts.length ? Math.min(place.end, texts[i] - 1) : place.end;
    if (end <= start || start < done || /["']/.test(text[start])) continue;
    const isList = text[start] === '[' && text[end - 1] === ']';
    // Beside a name in quotes, a list is the walk's, value by value.
    if (isList && /["']\s{0,8}:\s{0,8}$/.test(text.slice(Math.max(0, start - 18), start))) continue;
    if (isData) bare(start, end, isList);
    else out.push({ ...place, start: isList ? start + 1 : start, end: isList ? end - 1 : end });
  }
  return out.filter(({ start, end }) => start < end);
}

/** Whether a JSON-like `text` holds nothing outside its `texts` but names, numbers and what opens, parts and closes. */
function isAllData(text, texts) {
  let at = 0;
  for (let i = 0; i <= texts.length; i += 2) {
    const gap = text.slice(at, i < texts.length ? Math.max(at, texts[i] - 1) : text.length).replace(VARIABLE, '0');
    if (!/^[\s[\]{},:\w.+$-]*$/.test(gap) || /[\w.+$-][ \t]+[\w.+$-]/.test(gap)) return false;
    at = texts[i + 1] + 1;
  }
  return true;
}

const VARIABLE = /\{\{[^{}"\n]{0,200}\}\}/g;
// How JSON begins, but for a number or a word alone.
const BEGINS = /^\s*(?:\[\s*(?:["[{\]\d-]|true\b|false\b|null\b)|\{\s*["}]|")/;
const parses = (text) => BEGINS.test(text) && isJsonText(text);
/** Whether `text` is JSON, with {{id}} for a value or without, or a line of it after another (NDJSON). */
export function isJson(text) {
  if (parses(text)) return true;
  if (!BEGINS.test(text)) return false;
  const plain = text.includes('{{') ? text.replace(VARIABLE, '0') : text;
  if (plain !== text && parses(plain)) return true;
  const lines = plain.trim().split('\n');
  return lines.length > 1 && lines.every((line) => !line.trim() || parses(line));
}
// Whether a text is read as JSON: it begins as an object or a list does, or is one text in quotes.
const asJson = (text) => /^\s*[[{]/.test(text) || (/^\s*"/.test(text) && isJson(text));
// How deep JSON inside a JSON text is read.
const DEPTH = 3;

/**
 * The places in each of the strings of a JSON `text`, but for the names of its fields (walk): read as the texts they are, and
 * as JSON where they are that. Sent as a `form`, each is read as one too.
 */
function insideTexts(text, { texts, names }, mark, depth, form) {
  const out = [];
  for (let i = 0; i < texts.length; i += 2) {
    if (names.has(texts[i])) continue;
    const raw = text.slice(texts[i], texts[i + 1]);
    const isForm = form && raw.includes('=');
    if (!isForm && (raw.length < 4 || !(tells(raw) || ESCAPE.test(raw)))) {
      // An escape may hide the word that tells.
      if (!raw.includes('\\u')) continue;
    }
    const { text: own, at } = raw.includes('\\') ? decoded(raw) : { text: raw, at: null };
    const found = depth < DEPTH && BEGINS.test(own) && !own.trimStart().startsWith('"') ? jsonPlaces(own, mark, depth + 1, form) : isForm ? joined(pairPlaces(own, formSecret, mark, FIELDS), taggedIn(own)) : taggedIn(own);
    for (const { start, end, write } of found) {
      const place = at ? { start: at[start], end: at[end] } : { start, end };
      out.push({ start: texts[i] + place.start, end: texts[i] + place.end, ...(write === undefined ? {} : { write: JSON.stringify(write).slice(1, -1) }) });
    }
  }
  return out;
}

/** What is secret in the names of the fields of a JSON `text`, each read as a text: { "https://kari:x@h": 1 }. */
function inNames(text) {
  const { texts, names } = walk(text, '(hidden)', 'strict', false);
  const own = texts.filter((_, i) => names.has(texts[i - (i % 2)]));
  return insideTexts(text, { texts: own, names: new Set() }, '(hidden)', DEPTH, false);
}

function jsonPlaces(text, mark, depth, form, goesOn = false, answer = false) {
  const strict = isJson(text);
  const { values, ...strings } = walk(text, mark, strict ? 'strict' : 'loose', goesOn, answer);
  const held = { mark, isData: strict || isAllData(text, strings.texts), strict };
  // Where it is JSON, its names and strings are all there is, but for a command written as a list.
  const all = strict ? [/"-{1,2}[A-Za-z]/.test(text) ? commandSecrets(text) : []] : [foundIn(text), fieldsIn(text)];
  const found = [insideTexts(text, strings, mark, depth, form), ...all.map((places) => within(text, places, strings, held))].reduce(joined, values);
  return form && !strict ? joined(found, within(text, formPlaces(text, mark, FIELDS, []), strings, held)) : found;
}

// What decodeURIComponent throws for: a % with no two digits, and bytes that make no letter. An error is slow, and a query may
// hold hundreds of thousands of values.
const BROKEN = /%(?![\da-f]{2})|%c[01]|%f[5-9a-f]|%[cd][\da-f](?!%[89ab])|%e[\da-f](?!%[89ab][\da-f]%[89ab])|%e0%[89]|%ed%[ab]|%f0%8|%f4%[9ab]|%f[0-4](?!(?:%[89ab][\da-f]){3})|(?<!%[89a-f][\da-f])%[89ab]/i;
// `text` decoded, or undefined where it can't be.
function decoding(text) {
  if (!text.includes('%')) return text;
  if (BROKEN.test(text)) return undefined;
  try {
    return decodeURIComponent(text);
  } catch {
    return undefined;
  }
}
// A form's or a query's name or value, as it is read.
const decode = (text) => decoding(text.replace(/\+/g, ' ')) ?? text;
// The signs and plain letters of a value of which not all can be read (%zz, %FF).
const decodeSome = (text) => text.replace(/%([0-7][\da-f])/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
/**
 * Whether a field's `value` is encoded, up to three times, and has something secret in what it says: an address to go back to
 * after a login (next=https%3A%2F%2Fh%2Fcb%3Ftoken%3Dx), or JSON.
 */
export function codedSecret(value) {
  // What stands encoded in what it says is read in the next round, not by itself.
  if (inCoded) return false;
  const known = answers?.get(value);
  if (known !== undefined) return known;
  inCoded = true;
  let is = false;
  try {
    let text = value.replace(/\+/g, ' ');
    for (let i = 0; i < 3 && ESCAPE.test(text); i++) {
      const read = decoding(text) ?? decodeSome(text);
      if (read === text) break;
      text = read;
      is = valuePlaces(text).length > 0 || pairPlaces(text, fieldSecret, undefined, /[?&#\s]/).length > 0;
      if (is) break;
    }
  } finally {
    inCoded = false;
  }
  answers?.set(value, is);
  return is;
}
let inCoded = false;
// What codedSecret has said of each value of the address that is being read (addressPlaces): there, each is asked about twice. The
// answer goes by the value alone, whatever its name is.
let answers = null;
// A field of an address in a text, or one after a space, a quote or nothing (next=…, go("next=…")); and a text that is one
// encoded value: an address in it has its : and / encoded.
const CODED = /((?:^|[?&#;\s"'`])[^\s?&#;="'`<>\\]{1,200}=)([^\s&#;"'`<>\\]+)/g;
const ONE_VALUE = /^[^\s?&#;="'`<>\\/:]+$/;
/** Where the encoded values with a secret in them stand in `text`. */
function codedIn(text) {
  if (inCoded) return [];
  if (ONE_VALUE.test(text)) return codedSecret(text) ? [{ start: 0, end: text.length }] : [];
  return Array.from(text.matchAll(CODED)).flatMap(({ 0: all, 2: value, index }) => (value.includes('%') && codedSecret(value) ? [{ start: index + all.length - value.length, end: index + all.length }] : []));
}
// A name with a quote in it is no field's: the = stands inside a text of JSON.
function formSecret(name, value) {
  if (/["']/.test(name)) return false;
  const hides = fieldUnder(decode(name));
  return (hides !== none && hides(decode(value))) || codedSecret(value);
}

// What parts the fields of a form.
const FIELDS = /[&\n]/;

/**
 * The places in a form or a query `text`, parted by `sign`: by its names, and as a text. One of `asText` (foundIn) that begins as
 * a field's value ends with it; those of fieldsIn are joined after.
 */
function formPlaces(text, mark, sign, asText) {
  const fields = pairPlaces(text, () => true, mark, sign);
  let i = 0;
  const cut = asText.map((place) => {
    while (i < fields.length && fields[i].start < place.start) i++;
    return fields[i]?.start === place.start ? { ...place, end: Math.min(place.end, fields[i].end) } : place;
  });
  return joined(pairPlaces(text, formSecret, mark, sign), cut.filter(({ start, end }) => start < end));
}

/** Where what is secret in the address `url` stands: in it as a text, and the values in its query and fragment by their names. */
export function addressPlaces(url, mark = '(hidden)') {
  if (!/[?#]/.test(url)) return textIn(url);
  answers = new Map();
  try {
    return joined(formPlaces(url, mark, /[?&#]/, foundIn(url)), joined(ESCAPE.test(url) ? codedIn(url) : [], url.includes(';') ? askedOf(url) : []));
  } finally {
    answers = null;
  }
}

// ---- HTML and XML

const TAG = /<([A-Za-z_][\w.:-]*)/g;
const ATTRIBUTE = /[\s/]*([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(["'])([^\n>]*)|([^\s"'<>`]+)))?/y;
// A box to tick or a button, and what stands on one or tells it from the next: words, or a small number.
const CHOICE = /^(?:checkbox|radio|submit|button|reset|image)$/i;
const CHOICE_VALUE = /^(?:[\p{L} ,.!?'’-]{1,80}|\d{1,3})$/u;
// Elements with a name of their own, that is none of what is written in them.
const NAMED_ELEMENT = /^(?:a|button|details|fieldset|form|iframe|frame|map|object|output|select|slot)$/i;

// Of a name that stands more than once in a tag, the first counts, as in a browser: a tag may hold a hundred thousand.
const first = (all, one) => all.some(({ field }) => field === one.field) || all.push(one);

/**
 * Where the values stand of the tags in `text` that a secret's name stands in, in any order and with others between:
 * <input name="password" type="password" value="x">, <meta name="csrf-token" content="x">, <entry key="token">x</entry>.
 * `open` are places in them with no secret: those names (of key="DbPassword" the name is not the secret), and what a box or a
 * button says. Each tag is read once.
 */
function tagPlaces(text, mark) {
  const places = [];
  const open = [];
  TAG.lastIndex = 0;
  for (let m = TAG.exec(text); m; m = TAG.exec(text)) {
    const own = []; // the names that stand in the tag
    const values = [];
    let isChoice = /^button$/i.test(m[1]);
    let at = TAG.lastIndex;
    ATTRIBUTE.lastIndex = at;
    for (let a = ATTRIBUTE.exec(text); a; a = ATTRIBUTE.exec(text)) {
      at = ATTRIBUTE.lastIndex;
      const value = a[2] ?? a[3] ?? a[5] ?? a[6];
      if (!value) continue;
      const end = a[2] === undefined && a[3] === undefined ? at : at - 1; // before its quote
      const one = { start: end - value.length, end, value, field: a[1].toLowerCase() };
      if (/^(?:name|key|id)$/.test(one.field)) first(own, one);
      else if (/^(?:value|content)$/.test(one.field)) first(values, one);
      else if (one.field === 'type') {
        if (CHOICE.test(value)) isChoice = true;
        else if (/^password$/i.test(value)) first(own, one);
      }
    }
    TAG.lastIndex = at;
    // A field of a form is sent as a request's: <input name="SAMLResponse" value="x">.
    const isInput = /^input$/i.test(m[1]);
    const named = own.filter(({ value }) => value.length <= 200 && (isSecretName(value) || (isInput && isRequestName(value))));
    if (!named.length) continue;
    // What is written in the element, up to the next tag.
    const close = /\s*>\s*/y;
    close.lastIndex = at;
    if (!NAMED_ELEMENT.test(m[1]) && text[at - 1] !== '/' && close.test(text)) {
      const start = close.lastIndex;
      const stop = text.indexOf('<', start);
      const value = text.slice(start, stop === -1 ? lineEnd(text, start) : stop).trimEnd();
      values.push({ start, end: start + value.length, value, field: 'text' });
      TAG.lastIndex = start + value.length;
    }
    let found = false;
    for (const { start, end, value, field } of values) {
      // An id is that of the element, a heading's too: it names what a field holds, and not what is written in one.
      const by = field === 'text' ? named.filter((one) => /^(?:name|key)$/.test(one.field)) : named;
      if (value === '' || !by.some((one) => fieldSecret(one.value, value))) continue;
      if (isChoice && CHOICE_VALUE.test(value)) {
        open.push({ start, end });
        continue;
      }
      places.push({ start, end, write: mark });
      found = true;
    }
    if (found) for (const one of named) open.push(one);
  }
  return { places: places.sort((a, b) => a.start - b.start), open };
}

/** textIn, or what is given as it (`asText`), for a text that may have tags in it. */
function taggedIn(text, mark, asText = textIn(text)) {
  if (!text.includes('<')) return asText;
  const { places, open } = tagPlaces(text, mark);
  const isOpen = new Set(open.map(({ start, end }) => `${start} ${end}`));
  return joined(places, asText.filter(({ start, end }) => !isOpen.has(`${start} ${end}`)));
}

/**
 * Where what is secret in the body `text` stands. `mark` is written in the place of a value its name tells, (hidden) in
 * the place of what is found in a text. `type` is what its Content-Type says: in a form its pairs are read too, and in YAML
 * the lines below a name. `goesOn`: it is the beginning of a longer one. `answer`: it is a response's.
 */
export function bodyPlaces(text, { mark = '(hidden)', type = '', goesOn = false, answer = false } = {}) {
  const form = /x-www-form-urlencoded/i.test(type);
  if (asJson(text)) return jsonPlaces(text, mark, 0, form, goesOn, answer);
  const yaml = /[/+](?:x-)?yaml\b/i.test(type);
  const asText = taggedIn(text, mark, form ? foundIn(text) : textIn(text)).filter(({ start, end }) => !namesNext(text, start, end) && !(yaml && isMark(text, start, end)));
  const found = joined(walk(text, mark, 'text', goesOn).values, form ? joined(formPlaces(text, mark, FIELDS, asText), fieldsIn(text)) : asText);
  return yaml ? joined(found, valuesBelow(text).map((place) => ({ ...place, write: mark }))) : found;
}

// <add key="DbPassword" value="x"/>: the key is the name of the value beside it.
const namesNext = (text, start, end) =>
  end - start <= 80 && /(?<![\w.-])key=["']$/i.test(text.slice(Math.max(0, start - 6), start)) && /^["']\s{1,8}value\s?=/i.test(text.slice(end, end + 20)) && isSecretName(text.slice(start, end));
// tokens: # prod, tokens: &t [x], password: !!str |: a comment, or an anchor or a tag in YAML with the value after it.
const isMark = (text, start, end) =>
  end - start < 80 && /^(?:#|&[\w-]+|!!?[A-Za-z:./-]*)$/.test(text.slice(start, end)) && (text[start] === '#' ? /^[ \t]+\S/ : /^[ \t]+[^\s#]/).test(text.slice(end, end + 10));

// How much of a body past the part of it that is shown is read, to say what is secret in that part.
const AHEAD = 65_536;

/** bodyPlaces for a body of which the first `limit` characters are shown: a value the cut falls in is hidden to the cut. */
export function shownPlaces(text, limit, options) {
  const goesOn = text.length > limit + AHEAD;
  const places = bodyPlaces(goesOn ? text.slice(0, limit + AHEAD) : text, { ...options, goesOn }).filter(({ start }) => start < limit);
  return places.map((place) => (place.end > limit ? { ...place, end: limit } : place));
}

/** Where what is secret in a value stands: a text, or JSON as one. */
export const valuePlaces = (text, mark = '(hidden)') => (asJson(text) ? bodyPlaces(text, { mark }) : taggedIn(text, mark));

// ---- The doc

/** A text with places of its own, for written(): it stands in the doc where its string will. */
class Told {
  constructor(text, own, added) {
    Object.assign(this, { text, own, added });
  }
}

// A string's first quote, or a value with no quotes: a number, a word, {{variables}} and what is written right up to them.
const PIECE = /"|(?:\{\{[^{}"\n]{0,200}\}\}|[^\s"[\]{},:])+/g;
/**
 * `places` of a text, held to the JSON its importer's own steps left of it: `left`, with their `marks` (put). Each is read there
 * value by value, inside a string or over a whole number, word or {{variable}} (48{{x}} goes with its {{x}}). So none takes a
 * bracket, a comma or a name with it, though a quote too many made it one string in the text as it was. In a text that is JSON
 * itself (`isWhole`) no rule gives a place that begins outside a value: it goes.
 */
function heldTo(left, marks, places, isWhole) {
  const out = [];
  let done = 0; // the marks before this place
  let by = 0; // how much longer the text is than `left`, up to here
  const inLeft = places.map(({ start, end, write = '(hidden)' }) => {
    const past = (at) => {
      for (; done < marks.length && marks[done].end <= at; done++) by = marks[done].end - marks[done].to;
      return done < marks.length && marks[done].start < at ? marks[done] : null;
    };
    const from = past(start)?.from ?? start - by;
    return { from, to: past(end)?.to ?? end - by, mark: write.startsWith('"') ? write.slice(1, -1) : write };
  });
  let i = 0;
  let k = 0;
  let begun = -1; // the last of the places that has begun inside a value
  PIECE.lastIndex = 0;
  for (let m = PIECE.exec(left); m && i < inLeft.length; m = PIECE.exec(left)) {
    const isString = m[0] === '"';
    const start = m.index + (isString ? 1 : 0);
    if (isString) PIECE.lastIndex = closing(left, m.index) + 1 || left.length;
    const end = PIECE.lastIndex - (isString ? 1 : 0);
    while (k < marks.length && marks[k].to <= m.index) k++;
    // What those steps hid whole stays as they wrote it, and a name stays, but for what inNames finds.
    COLON.lastIndex = PIECE.lastIndex;
    const stays = (k < marks.length && marks[k].from <= m.index && marks[k].to >= PIECE.lastIndex) || (isString ? COLON.test(left) : LITERAL.test(m[0]));
    while (i < inLeft.length && inLeft[i].to <= start) i++;
    for (let n = i; n < inLeft.length && inLeft[n].from < end; n++) {
      const { from, to, mark } = inLeft[n];
      if (from >= start) begun = n;
      if (stays || (isWhole && begun < n)) continue;
      if (!isString) {
        out.push({ start, end, write: `"${mark}"` });
        break;
      }
      const first = Math.max(from, start);
      const last = Math.min(to, end);
      const [head, cut] = [escapeAt(left, first), escapeAt(left, last)];
      out.push({ start: head === -1 ? first : head, end: cut === -1 ? last : cut + (left[cut + 1] === 'u' ? 6 : 2), write: mark });
    }
  }
  return joined(out, []);
}

/**
 * `text` for a doc that goes through written(). `own` are the places the importer's own steps have found, one step after the
 * other: they always count. `added` are those of the shared rule: what textIn finds, if not said.
 */
export const told = (text, own = [], added = textIn(text)) => new Told(text, own, added);

function write({ text, own, added }) {
  const before = andThen(text, own, knownKeySpans);
  const shown = put(text, joined(before, added)).out;
  if (!added.length || !BEGINS.test(text)) return shown;
  // A last look, with the last check of import's table: what is JSON after the importer's own steps still is.
  const { out: left, marks } = put(text, before);
  if (!isJson(left) || isJson(hideLastly(shown))) return shown;
  // If not, a place goes past what those steps hid: a quote too many, which they took away, parts the text in other strings than
  // `left` has. Each is held to the values of `left`, and the shared rule reads `left` too.
  return put(left, [bodyPlaces(left), inNames(left)].reduce(joined, heldTo(left, marks, added, isJson(text)))).out;
}

/**
 * `node`, an importer's finished { doc, notices } or a part of it, with every text in it written once, with a mark in each
 * of its places. A string the importer says nothing about goes by the shared rule for texts, so none can be forgotten.
 */
export function written(node) {
  if (typeof node === 'string') return tells(node) || ESCAPE.test(node) ? write(told(node)) : node;
  if (node instanceof Told) return write(node);
  if (node && typeof node === 'object') {
    for (const key of Object.keys(node)) {
      const shown = written(node[key]);
      if (shown !== node[key]) node[key] = shown;
    }
  }
  return node;
}
