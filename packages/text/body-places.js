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

import { hideLastly, textPlaces } from './masked-doc.js';
import { andThen, joined, pairPlaces, put } from './places.js';
import { knownKeySpans } from './plain-keys.js';
import { isAddress, secretGroup, secretName, settingsUnder } from './secret-name.js';
import { commandSecrets, valuesBelow } from './secret-text.js';
import { isJsonText } from './url-mask-readers.js';

// What textPlaces can find something by: a secret's word, a flag, or what a key's shape has. A text with none of it, as
// most texts in a body are, is not read further.
const TELLS =
  /@|-[A-Za-z]|\w{16}|key|token|secret|pass|pasw|pw|priv|sess|cookie|jwt|bearer|cred|auth|encrypted|kennwort|wachtwoord|contras|senord|mnemonic|sid|pat|psk|sig|totp|otp|pin|mfa|seed|login|hook|eyj|xox|xapp|sg\.|whsec|gocspx|sk-|aiza|gl[a-z]{2,5}-|:aa|sensitive/i;
const tells = (text) => TELLS.test(text) || (text.includes('=') && /[/?&;]/.test(text));

const ESCAPE = /%[\da-f]{2}/i;

/** Where what is secret in the text `text` stands, but for what TELLS shows can't be there. */
export const textIn = (text) => (ESCAPE.test(text) ? joined(tells(text) ? textPlaces(text) : [], codedIn(text)) : tells(text) ? textPlaces(text) : []);

// Whether a name is a secret's: a body says the same few over and over.
const asked = new Map();
function isSecretName(name) {
  let is = asked.get(name);
  if (is === undefined) {
    if (asked.size > 2000) asked.clear();
    is = !/^private$/i.test(name) && secretName(name);
    if (name.length < 100) asked.set(name, is);
  }
  return is;
}

const none = () => false;
/** Whether a value of the field `name` of a request is hidden, as a function of the value: the name is read once for them all. */
function fieldUnder(name) {
  if (!isSecretName(name)) return none;
  const hidden = settingsUnder(name);
  // As in a text, auth: https://… says where to read of it.
  const oneWord = !/[_.-]|\p{Ll}\p{Lu}/u.test(name);
  return (value) => hidden(value) && !(oneWord && isAddress(value));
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

const PLAIN_LIST = Object.freeze({ list: true, name: null, group: false, owner: null, of: null, from: 0 });

/**
 * One walk through `text` as JSON, whether it is whole or not. `values` are the places of the values a name tells: the name
 * beside one, above it, or next to it in the same object ({ "name": "db_password", "value": … }). `texts` are the strings:
 * [start, end, start, end, …], inside their quotes, and `names` where those begin that are a field's name in JSON: they stay
 * as they are. `kind` is 'strict' for JSON, 'loose' for what is nearly so, where a name
 * may have no quotes or single ones, and 'text' for any other, where a word with no quotes is one of a sentence. A group
 * that is never closed hides its first value alone, but all of them where the text `goesOn`: it is the beginning of one.
 */
function walk(text, mark, kind, goesOn) {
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
    if (!known.has(own)) known.set(own, { hides: own === null ? none : fieldUnder(own), group: isGroup(own), inGroup: inGroupUnder(own ?? '') });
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
    name = null;
    if (raw === '' || !(quoted || kind !== 'text' || /^-?\d/.test(raw))) return;
    const { hides, inGroup } = under(own);
    const hide = (quoted || !bareName) && hides(raw);
    if (!hide && !watched && !owner) return;
    if (owner) owner.values.push(found.length);
    const isCount = watched === 1 && !quoted && !top.list && RESULTS.test(top.name ?? '') && FEW.test(raw);
    found.push({ start, end, write: write ?? `"${mark}"`, raw, hide, inGroup: watched > 0 && !isCount && inGroup(raw, quoted) });
  };
  const open = (list) => {
    const top = stack.at(-1);
    const own = nameHere(top);
    const owner = top?.list ? top.owner : top && /^value$/i.test(name ?? '') ? top : null;
    name = null;
    if (list && own === null && !owner) return stack.push(PLAIN_LIST);
    const one = { list, name: own, group: under(own).group, owner: list ? owner : null, of: list ? null : owner, from: found.length, values: [], ranges: [], label: null };
    if (one.group || one.of) watched++;
    return stack.push(one);
  };
  const close = (whole) => {
    const one = stack.pop();
    if (!one || one === PLAIN_LIST) return;
    const range = [one.from, whole ? found.length : Math.min(one.from + 1, found.length)];
    if (one.group) groups.push(range);
    if (one.of) one.of.ranges.push(range);
    if (one.group || one.of) watched--;
    if (one.label === null) return;
    const { hides, group } = under(one.label);
    for (const i of one.values) if (hides(found[i].raw)) found[i].hide = true;
    if (group) for (const inside of one.ranges) groups.push(inside);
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
    else if (sign.startsWith('{{')) name = null;
    else {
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
        bareName = !quoted;
        if (kind === 'strict') names.add(start);
        TOKEN.lastIndex = COLON.lastIndex;
        continue;
      }
      // One that is never closed is hidden to the end of its line.
      if (!closed && !goesOn) end = lineEnd(text, start);
      value(start, end, quoted ? nameOf(text.slice(start, end)) : inner, quoted ? mark : undefined);
      if (!closed) break;
    }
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

function jsonPlaces(text, mark, depth, form, goesOn = false) {
  const strict = isJson(text);
  const { values, ...strings } = walk(text, mark, strict ? 'strict' : 'loose', goesOn);
  const held = { mark, isData: strict || isAllData(text, strings.texts), strict };
  // Where it is JSON, its names and strings are all there is, but for a command written as a list.
  const all = strict ? (/"-{1,2}[A-Za-z]/.test(text) ? commandSecrets(text) : []) : textIn(text);
  const found = [insideTexts(text, strings, mark, depth, form), within(text, all, strings, held)].reduce(joined, values);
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

/** The places in a form or a query `text`, parted by `sign`: by its names, and as a text. One that begins as a field's value ends with it. */
function formPlaces(text, mark, sign, asText = textIn(text)) {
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
    return joined(formPlaces(url, mark, /[?&#]/, tells(url) ? textPlaces(url) : []), ESCAPE.test(url) ? codedIn(url) : []);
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
    const named = own.filter(({ value }) => value.length <= 200 && isSecretName(value));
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
 * the lines below a name. `goesOn`: it is the beginning of a longer one.
 */
export function bodyPlaces(text, { mark = '(hidden)', type = '', goesOn = false } = {}) {
  const form = /x-www-form-urlencoded/i.test(type);
  if (asJson(text)) return jsonPlaces(text, mark, 0, form, goesOn);
  const yaml = /[/+](?:x-)?yaml\b/i.test(type);
  const asText = taggedIn(text, mark).filter(({ start, end }) => !namesNext(text, start, end) && !(yaml && isMark(text, start, end)));
  const found = joined(walk(text, mark, 'text', goesOn).values, form ? formPlaces(text, mark, FIELDS, asText) : asText);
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

/**
 * `text` for a doc that goes through written(). `own` are the places the importer's own steps have found, one step after the
 * other: they always count. `added` are those of the shared rule: what textIn finds, if not said.
 */
export const told = (text, own = [], added = textIn(text)) => new Told(text, own, added);

function write({ text, own, added }) {
  const before = andThen(text, own, knownKeySpans);
  const shown = put(text, joined(before, added)).out;
  if (!added.length || !BEGINS.test(text)) return shown;
  // A last look, with the last check of import's table: what is JSON after the importer's own steps still is. No body we have
  // made needs it, but for places made to break one.
  const left = put(text, before).out;
  if (!isJson(left) || isJson(hideLastly(shown))) return shown;
  // If not, the shared rule reads what those steps left, where all that they hid is hidden; or nothing is added to it.
  const again = put(left, bodyPlaces(left)).out;
  return isJson(hideLastly(again)) ? again : left;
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
