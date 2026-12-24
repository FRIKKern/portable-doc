// SPDX-License-Identifier: Apache-2.0
// The imports' masking (hideAll, masked-doc.js) hides more of what looks like a key than its first step (hideInText),
// and never shows what that one hid. The inputs are made from what the code itself counts as secret: the shapes in
// KEY_SHAPES and the names the reader of a whole address takes. A new shape or name is in this test the day it lands.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCaddyfile } from './caddyfile-import.js';
import { fromGemfile } from './gemfile-import.js';
import { hideAll, hideInText } from './masked-doc.js';
import { fromNginx } from './nginx-import.js';
import { KEY_SHAPES, fieldSpans, importedKeySpans, keySpans } from './plain-keys.js';
import { fromPodfile } from './podfile-import.js';
import { fromPyRequirements } from './pyrequirements-import.js';
import { fromTerraform } from './terraform-import.js';
import { SECRET, readUrlTokens, secret } from './url-mask-readers.js';

let seed = 11;
const pick = (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) >> 8) % n;

/** A string a regular expression's source matches, by chance: groups, classes, \w, ?, {n}, {n,}, {n,m}, | and plain characters. */
function sample(source) {
  let i = 0;
  const oneOf = (set) => set[pick(set.length)];
  const word = 'abcXYZ019_';
  function atom() {
    const c = source[i++];
    if (c === '(') {
      if (source.startsWith('?:', i)) i += 2;
      const made = either();
      i++;
      return made;
    }
    if (c === '[') {
      let set = '';
      while (source[i] !== ']') {
        if (source[i] === '\\') (set += source[i + 1] === 'w' ? word : source[i + 1]), (i += 2);
        else if (source[i + 1] === '-' && source[i + 2] !== ']') {
          for (let n = source.charCodeAt(i); n <= source.charCodeAt(i + 2); n++) set += String.fromCharCode(n);
          i += 3;
        } else set += source[i++];
      }
      i++;
      return () => oneOf(set);
    }
    if (c === '\\') {
      const escaped = source[i++];
      return () => (escaped === 'w' ? oneOf(word) : escaped);
    }
    return () => ('^$'.includes(c) ? '' : c);
  }
  function either() {
    const ways = [[]];
    while (i < source.length && source[i] !== ')') {
      if (source[i] === '|') {
        i++;
        ways.push([]);
        continue;
      }
      const made = atom();
      let [low, high] = [1, 1];
      if (source[i] === '?') [low, high, i] = [0, 1, i + 1];
      else if (source[i] === '{') {
        const [all, from, , to] = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(i));
        [low, high, i] = [Number(from), Math.min(to === '' ? Infinity : Number(to ?? from), Number(from) + 4), i + all.length];
      }
      ways.at(-1).push(() => Array.from({ length: low + pick(high - low + 1) }, made).join(''));
    }
    return () => oneOf(ways).map((part) => part()).join('');
  }
  return either()();
}

const HIDDEN = '(hidden)';
const KEY = new RegExp(`${KEY_SHAPES.at(-1)}|(?:(?<![\\w-])|(?<=\\\\[nrt]|-----))(?:${KEY_SHAPES.join('|')})[\\w-]*`, 'y');
const FIVE_PARTS = new RegExp(`(?<=\\\\[nrt]|-----)(?:${KEY_SHAPES.find((shape) => shape.startsWith('eyJ') && shape.split('\\.').length === 5)})[\\w-]*`, 'y');
const VALUE = /[^&;#\s"'`<>\\]+/y;
const PRIVATE_KEY = new RegExp(KEY_SHAPES.at(-1), 'g');
/**
 * Where a piece of `text` that begins at `at` may end when it is one to take away: a key, whole, or the value of a
 * secret field in an address, up to the next address of a list, with or without what closes something after it.
 */
function mayEnd(text, at) {
  const ends = [];
  KEY.lastIndex = at;
  const key = KEY.exec(text)?.[0];
  const lastLine = (from) => {
    const line = text.indexOf('-----', text.indexOf('-----END', from) + 8);
    return text.includes('-----END', from) && line !== -1 ? line + 5 : text.length;
  };
  if (key?.startsWith('-----')) ends.push(lastLine(at + key.length));
  else if (key && !/^sk-\D*$/.test(key)) ends.push(at + key.length);
  // A token of five parts whose first three read as a signed one: all of it goes too.
  FIVE_PARTS.lastIndex = at;
  const five = FIVE_PARTS.exec(text)?.[0];
  if (five) ends.push(at + five.length);
  const word = /[^\s"'`<>]*$/.exec(text.slice(0, at))[0];
  const name = /[?&;]([^&;=]*)=$/.exec(word)?.[1];
  if (name !== undefined && word.includes('/') && [name, ...name.split('?').slice(1)].some((n) => secret([...new URLSearchParams(`${n}=`).keys()][0] ?? ''))) {
    VALUE.lastIndex = at;
    const value = VALUE.exec(text)?.[0] ?? '';
    const next = value.search(/[,|][a-z][a-z\d+.-]*:\/\//i);
    let end = at + (next === -1 ? value.length : next);
    for (; end > at; end--) {
      ends.push(end);
      if (!')]},.:'.includes(text[end - 1])) break;
    }
  }
  // A piece and a private key that begins inside it are hidden as one.
  PRIVATE_KEY.lastIndex = at + 1;
  const inside = ends.length ? PRIVATE_KEY.exec(text) : null;
  return inside && inside.index < Math.max(...ends) ? [lastLine(PRIVATE_KEY.lastIndex)] : ends;
}
// The rest of a private key's first line.
const FIRST_LINE = / [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----/y;
/**
 * Whether `after` is `before` but for new (hidden)s, each in the place of one whole piece that mayEnd says to take. A
 * (hidden) with the rest of a private key's first line right after it may take the rest of the key too, and no other may.
 */
function onlyTakes(before, after) {
  const pieces = after.split(HIDDEN);
  const tried = new Set();
  const fits = (from, i) => {
    if (tried.has(`${from} ${i}`) || !before.startsWith(pieces[i], from)) return false;
    tried.add(`${from} ${i}`);
    const at = from + pieces[i].length;
    if (i === pieces.length - 1) return at === before.length;
    if (before.startsWith(HIDDEN, at)) {
      if (fits(at + HIDDEN.length, i + 1)) return true;
      FIRST_LINE.lastIndex = at + HIDDEN.length;
      if (FIRST_LINE.test(before)) {
        const close = before.indexOf('-----END', FIRST_LINE.lastIndex);
        const line = close === -1 ? -1 : before.indexOf('-----', close + 8);
        if (fits(line === -1 ? before.length : line + 5, i + 1)) return true;
      }
    }
    return mayEnd(before, at).some((end) => fits(end, i + 1));
  };
  return fits(0, 0);
}

// What begins sk- is a key in an import only with a digit in it.
const keys = KEY_SHAPES.flatMap((shape) => Array.from({ length: 12 }, () => sample(shape).replace(/^sk-\D*$/, '$&7')));
const START = ['', '2', '1', '0_', '-', '.', '_', 'x', 'my.', 'a-', '%32', 'æ', '$', '!', `${'long_'.repeat(20)}`];
/** `name` with one of its letters written as a % code. */
const coded = (name) => {
  const at = pick(name.length);
  return `${name.slice(0, at)}%${name.charCodeAt(at).toString(16)}${name.slice(at + 1)}`;
};
const names = START.flatMap((start) => Array.from({ length: 16 }, (_, n) => start + (n % 4 ? sample(SECRET.source) : coded(sample(SECRET.source))))).filter((name) => secret([...new URLSearchParams(`${name}=`).keys()][0] ?? ''));
const HOSTS = ['h.example.test', 'h.example.test:8443', '[::1]:8080', '192.0.2.1'];
const AROUND = [(a) => a, (a) => `see ${a} there`, (a) => `"${a}"`, (a) => `{${a}}`, (a) => `(${a}).`, (a) => `a b\n${a}\nc`, (a) => `https://docs.example.test/x,${a}`, (a) => `${a}|https://docs.example.test/guide`];
const IMPORTS = {
  Gemfile: (text) => fromGemfile(`gem "a", "1.0" # ${text}\n`),
  Podfile: (text) => fromPodfile(`target "${text}" do\n  pod "a", "1.0"\nend\n`),
  Caddyfile: (text) => fromCaddyfile(`a.example {\n  respond "${text}" 200\n}\n`),
  Terraform: (text) => fromTerraform(`variable "a" {\n  description = "${text}"\n}\n`),
  nginx: (text) => fromNginx(`# ${text}\nserver { listen 80; }\n`),
  requirements: (text) => fromPyRequirements(`pkg==1 # ${text}\n`),
};

test('the inputs are what the code counts as secret, and enough of them', () => {
  assert.ok(keys.length >= 100 && names.length >= 150, `${keys.length} keys, ${names.length} names`);
  for (const [i, key] of keys.entries()) assert.match(key, new RegExp(`^(?:${KEY_SHAPES[Math.floor(i / 12)]})$`));
  for (const start of START) assert.ok(names.some((name) => name.startsWith(start)), start);
});

test('a secret field is hidden under every name the reader of a whole address takes, whatever stands around it', () => {
  let tried = 0;
  let strict = 0;
  for (const name of names) {
    const host = HOSTS[pick(HOSTS.length)];
    for (const query of [`${name}=Zz9pw`, `a=1&${name}=Zz9pw&mail=b@c.example`, `a=1&b=2&${name}=Zz9pw`, `a=1;${name}=Zz9pw`]) {
      const address = `http://${host}/x?${query}`;
      // The strict reader's own word on it, for the whole address. It skips one written with signs a browser rewrites.
      if (!host.startsWith('[') && !query.includes(';')) readUrlTokens(address).length ? strict++ : assert.match(name, /[^!-~]/, address);
      for (const around of AROUND) {
        tried++;
        const text = around(address);
        const first = hideInText(text);
        const shown = hideAll(text);
        assert.ok(!shown.includes('Zz9pw'), `${text}\n${shown}`);
        // This step takes no other address along.
        if (first.includes('docs.example.test')) assert.ok(shown.includes('https://docs.example.test/'), shown);
      }
    }
  }
  assert.ok(tried > 3000 && strict > 300, `${tried} tried, ${strict} taken by the strict reader`);
});

test('a key is hidden wherever it stands: under any field name, in a path, in words', () => {
  for (const key of keys) {
    for (const text of [`http://h.example.test/x?k=${key}&b=2`, `http://h.example.test/u/${key}/x`, `see ${key}, or not`, `k=${key}`, `"${key}"`, `[${key}]`, `http://h.example.test/x#${key}`]) {
      const shown = hideAll(text);
      assert.ok(!shown.includes(key) && shown.includes(HIDDEN), `${text}\n${shown}`);
    }
    // A key longer than its shape's bound is taken to its end.
    if (!key.startsWith('-----')) assert.equal(hideAll(`see ${key}${'a1'.repeat(200)}, or not`), `see ${HIDDEN}, or not`);
    // A private key with no end line is hidden to the end of the text.
    assert.equal(hideAll(`see ${key}, or not`), key.startsWith('-----') ? `see ${HIDDEN}` : `see ${HIDDEN}, or not`);
  }
});

test('all that differs from the first step is a (hidden) in the place of a key or a secret field', () => {
  const pieces = [() => keys[pick(keys.length)], () => names[pick(names.length)], () => '=', () => '&', () => ';', () => '?', () => '/', () => '//', () => '://', () => '@', () => ':', () => '#', () => ',', () => '|', () => ' ', () => '"', () => "'", () => '\\', () => HIDDEN, () => '${NAME}', () => '{', () => '}', () => '%3D', () => 'http', () => '\\n', () => 'h.example.test', () => '[::1]', () => 'word', () => 'token=x', () => 'sk-long-names-of-files-and-tools', () => `http://bob:pw@h.example.test/x?${names[pick(names.length)]}=Zz9pw&a=b`];
  let differs = 0;
  for (let n = 0; n < 60_000; n++) {
    const text = Array.from({ length: 1 + pick(14) }, () => pieces[pick(pieces.length)]()).join('');
    const first = hideInText(text);
    const shown = hideAll(text);
    if (shown !== first) differs++;
    // A key the first step took a part of (1234567890:AA… before an @) goes whole, with what it took.
    const over = importedKeySpans(text).map(({ start, end }) => text.slice(start, end)).filter((key) => !first.includes(key));
    assert.ok(over.length ? over.every((key) => !shown.includes(key)) : onlyTakes(first, shown), `${text}\n${first}\n${shown}`);
  }
  assert.ok(differs > 10_000, `${differs} differ`);
});

test('each walk only adds: what the shapes find, and what each step hid, is hidden', () => {
  const word = () => `W${pick(9000) + 1000}w`;
  const start = ['ghp_123456789012345678901234567890123456', 'AKIAIOSFODNN7EXAMPLE', 'sk-abcdefghij0123456789xyz', 'glpat-abcdefghij0123456789', 'sk-long-names-of-files-and-tools'];
  const pieces = [
    word, word, word, () => start[pick(start.length)], () => start[pick(start.length)], () => '-----END', () => '-----', () => '-----END PRIVATE KEY-----', () => '-----BEGIN PRIVATE KEY-----', () => '-----BEGIN%20PRIVATE%20KEY-----', () => ' PRIVATE KEY-----', () => `${HIDDEN} PRIVATE KEY-----`,
    () => HIDDEN, () => '%20', () => '\\n', () => '\n', () => '\\', () => ' ', () => ' ', () => '-', () => '_', () => '"', () => '(', () => 'https://h.example.test/x?token=', () => 'https://h.example.test/x?2fa_token=', () => '&b=', () => '@', () => 'https://bob:',
  ];
  const replaced = (text, spans) => {
    let out = '';
    let at = 0;
    for (const { start: from, end } of spans) (out += text.slice(at, from) + HIDDEN), (at = end);
    return out + text.slice(at);
  };
  const plain = (text) => (span) => !/^sk-\D*$/.test(text.slice(span.start, span.end));
  let more = 0;
  for (let n = 0; n < 60_000; n++) {
    const text = Array.from({ length: 1 + pick(12) }, () => pieces[pick(pieces.length)]()).join('');
    const found = importedKeySpans(text);
    for (const [i, span] of found.entries()) assert.ok(span.start < span.end && span.start >= (found[i - 1]?.end ?? 0), text);
    for (const { start: from, end } of keySpans(text).filter(plain(text))) assert.ok(found.some((span) => span.start <= from && span.end >= end), text);
    // Each step on what the one before it left: no word one of them hides is shown.
    const first = hideInText(text);
    const second = replaced(first, fieldSpans(first));
    const third = replaced(second, keySpans(second).filter(plain(second)));
    const shown = hideAll(text);
    const words = new Set(third.match(/W\d{4}w/g));
    for (const one of shown.match(/W\d{4}w/g) ?? []) assert.ok(words.has(one), `${text}\n${third}\n${shown}`);
    if (shown !== third) more++;
  }
  assert.ok(more > 1000, `${more} hide more`);
});

test('a key is hidden whatever stands right before it, and to its end', () => {
  const [begin, end] = ['-----BEGIN PRIVATE KEY-----', '-----END PRIVATE KEY-----'];
  const token = 'ghp_123456789012345678901234567890123456';
  for (const [text, shown] of [
    [`https://h.example.test/x?token=${begin} ${token}-----END-----Zz9pw`, `https://h.example.test/x?token=${HIDDEN}`],
    [`see ${HIDDEN} PRIVATE KEY----- ${token}-----END-----Zz9pw`, `see ${HIDDEN}`],
    [`a note\\n${begin}\\nZz9pw\\n${end}\\nmore`, `a note\\n${HIDDEN}\\nmore`], [`a note\\n${token} more`, `a note\\n${HIDDEN} more`],
    [`${begin}Zz9pw${end}${begin}Zz9pw${end} more`, `${HIDDEN}${HIDDEN} more`], [`${begin}\\nZz9pw\\n${end}\\n${begin}\\nZz9pw\\n${end}`, `${HIDDEN}\\n${HIDDEN}`],
    [`a note\\n${token}${begin} Zz9pw ${end} more`, `a note\\n${HIDDEN} more`], [`a note ${token}${begin} Zz9pw ${end} more`, `a note ${HIDDEN} more`],
    [`${begin} Zz9pw ${end}${begin.slice(3)} Zz9pw ${end} more`, `${HIDDEN} more`], [`${begin} Zz9pw ${end}${token} more`, `${HIDDEN}${HIDDEN} more`], [`-----${begin} Zz9pw ${end}`, `-----${HIDDEN}`], [`https://h.example.test/x?k=${`${begin} Zz9pw ${end}`.replaceAll(' ', '%20')}&b=2`, `https://h.example.test/x?k=${HIDDEN}&b=2`],
    [`sk-long-names-of-files-and-tools${begin} Zz9pw ${end} more`, `sk-long-names-of-files-and-tools${HIDDEN} more`],
  ]) assert.equal(hideAll(text), shown, text);
  assert.equal(hideAll('a note\\nsk-long-names-of-files-and-tools\\nnpm_config'), 'a note\\nsk-long-names-of-files-and-tools\\nnpm_config');
});

test('the check of that catches every way to get it wrong', () => {
  const url = 'see https://h.example.test/x?a=b&token=Zz9pw&c=d there';
  const key = `see ${keys.find((k) => k.startsWith('gh'))}, or not`;
  assert.ok(onlyTakes(url, url) && onlyTakes(url, url.replace('Zz9pw', HIDDEN)) && onlyTakes(key, `see ${HIDDEN}, or not`) && onlyTakes(`a ${HIDDEN} b`, `a ${HIDDEN} b`));
  const cut = `a ${HIDDEN} PRIVATE KEY----- b -----END PRIVATE KEY----- c`;
  assert.ok(onlyTakes(cut, cut) && onlyTakes(cut, `a ${HIDDEN} c`) && onlyTakes(cut.slice(0, 40), `a ${HIDDEN}`));
  for (const [what, before, wrong] of [
    ['a (hidden) put in for nothing', 'ab', `a${HIDDEN}b`], ['one put in beside another', `a ${HIDDEN} b`, `a ${HIDDEN}${HIDDEN} b`], ['one put in before a key', key, key.replace('see ', `see ${HIDDEN}`)],
    ['all is hidden', url, HIDDEN], ['all is hidden, with a key in it', key, HIDDEN], ['a word goes along', key, `see ${HIDDEN} or not`], ['the next field goes along', url, url.replace('Zz9pw&c=d', HIDDEN)],
    ['half a key is left', key, key.replace(/gh._.{9}/, HIDDEN)], ['half a value is left', url, url.replace('Zz9', HIDDEN)], ['an ordinary field is hidden', url, url.replace('a=b', `a=${HIDDEN}`)],
    ['something hidden comes back', `a ${HIDDEN} b`, 'a pw b'], ['what follows something hidden goes along', `a ${HIDDEN} b`, `a ${HIDDEN}`], ['what follows a private key goes along', cut, `a ${HIDDEN}`], ['a key elsewhere lets it', `${HIDDEN} b -----BEGIN PRIVATE KEY----- c`, HIDDEN], ['something hidden is lost', `a ${HIDDEN} b`, 'a  b'], ['a word is lost', 'a b c', 'a c'], ['a word is added', 'a b', 'a b c'], ['a name is hidden', 'sk-long-names-of-files-and-tools', HIDDEN],
  ]) assert.ok(!onlyTakes(before, wrong), what);
});

test('each import hides them, in a doc that is still valid', () => {
  for (const [name, read] of Object.entries(IMPORTS)) {
    for (let n = 0; n < 60; n++) {
      const [key, field] = [keys[pick(keys.length)], names[pick(names.length)]];
      if (key.startsWith('-----') || /[$"%]/.test(field)) continue;
      const { doc, notices } = read(`http://h.example.test/x?a=1&${field}=Zz9pw&k=${key}`);
      const shown = JSON.stringify({ doc, notices });
      assert.ok(validate(doc).ok, name);
      assert.ok(!shown.includes('Zz9pw') && !shown.includes(key), `${name} ${field} ${key}\n${shown}`);
    }
  }
});

test('a private key is hidden whole', () => {
  for (const [start, end] of [['-----BEGIN PRIVATE KEY-----', '-----END PRIVATE KEY-----'], ['-----BEGIN RSA PRIVATE KEY-----', '-----END RSA PRIVATE KEY-----']]) {
    for (const field of ['token', '2fa_token', 'a=1&token', 'k', 'k=ghp_&2fa_token']) {
      for (const [space, name] of [[' ', 'spaces'], ['\n', 'lines']]) {
        const text = `see http://h.example.test/x?${field}=${start}${space}Zz9pwBody${space}Zz9pwMore${space}${end} there, http://bob:Zz9pw@h.example.test/y`;
        assert.equal(hideAll(text), `see http://h.example.test/x?${field}=${HIDDEN} there, http://bob:${HIDDEN}@h.example.test/y`, name);
        // With no end line, to the end of the text.
        assert.equal(hideAll(text.slice(0, text.indexOf('-----END'))), `see http://h.example.test/x?${field}=${HIDDEN}`);
      }
      const text = `http://h.example.test/x?${field}=${start} Zz9pwBody ${end}`;
      for (const [name, read] of Object.entries(IMPORTS)) assert.ok(!JSON.stringify(read(text)).includes('Zz9pw'), `${name} ${field}`);
    }
  }
  const { doc, notices } = fromTerraform(`variable "a" {\n  description = <<EOT\nhttp://h.example.test/x?token=-----BEGIN PRIVATE KEY-----\nZz9pwBody\n-----END PRIVATE KEY-----\nEOT\n}\n`);
  assert.ok(!JSON.stringify({ doc, notices }).includes('Zz9pw'));
});

test('a private key is hidden whole in notes, options and sources', () => {
  const key = '-----BEGIN PRIVATE KEY----- Zz9pwBody Zz9pwMore -----END PRIVATE KEY-----';
  for (const field of ['token', 'a=1&api_key', '2fa_token', 'k']) {
    const text = `https://h.example.test/x?${field}=${key}`;
    for (const file of [`pod "a", "1.0" # see ${text} there\n`, `# see ${text} there\npod "a", "1.0"\n`, `source "${text}"\npod "a", "1.0"\n`, `pod "a", :git => "${text}"\n`, `pod "a", "1.0", :note => "${text}"\n`, `target "b" do\n  source "${text}"\n  pod "a", "1.0"\nend\n`]) {
      const { doc, notices } = fromPodfile(file);
      assert.ok(validate(doc).ok, file);
      assert.ok(!/Zz9pw|PRIVATE/.test(JSON.stringify({ doc, notices })), `${file}\n${JSON.stringify({ doc, notices })}`);
    }
  }
});

test('what is hidden already stays as it was written, and so does what closes something after it', () => {
  for (const mark of ['hidden', HIDDEN, '%28hidden%29']) {
    for (const field of ['key', 'token', 'a=1&access_token', '2fa_token']) {
      for (const text of [`https://h.example.test/x?${field}=${mark}&mode=edit`, `see https://h.example.test/x?${field}=${mark} there`]) assert.equal(hideAll(text), text);
    }
  }
  for (const end of ['}', ')}', '}.', '},', ']}']) {
    for (const text of [`{https://h.example.test/x?token=${HIDDEN}${end} 200`, `{https://h.example.test/x?2fa_token=${HIDDEN}${end}`]) assert.equal(hideAll(text), text);
  }
  // Something after it is no mark any more.
  for (const text of [`https://bob:${HIDDEN}Zz9pw@h.example.test/`, `https://bob:${HIDDEN}}Zz9pw@h.example.test/`, `https://h.example.test/x?token=${HIDDEN}}Zz9pw`, `https://h.example.test/x?2fa_token=hiddenZz9pw`, 'https://h.example.test/x?token=$Zz9pw}']) assert.ok(!hideAll(text).includes('Zz9pw'), text);
});

test('ordinary text stays as it was', () => {
  for (const text of [
    'https://h.example.test/x?a=1&b=2#top', 'https://h.example.test/x?page=1&sort=a&x=b', 'https://h.example.test/x?access_token=${TOKEN}', 'https://h.example.test/x?access_token=(hidden)', 'https://h.example.test/x?0_token_file=/run/a', 'a?access_token=x', 'access_token=x',
    'sk-short', 'sk-production-configuration-file.yaml', 'sk-learn-extra-classifiers==1.4.0', 'https://sk-production-assets-cdn.example.com/bundle.js', '/etc/sk-production-configuration.conf', 'scikit-learn==1.4.0', 'risk-averse-and-other-long-words-here', 'task-runner-with-a-very-long-name', 'npm_config_registry', 'ghp_short', 'AKIA', 'eyJ', 'commit 3f2b953d96c08da42919132beaf378a423ba7572', 'sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
  ]) assert.equal(hideAll(text), text);
  // Still a key with a digit in it, and still a secret field's value.
  assert.equal(hideAll('see sk-production-configuration-file7.yaml'), `see ${HIDDEN}.yaml`);
  assert.equal(hideAll('https://h.example.test/x?access_token=sk-production-configuration-file'), `https://h.example.test/x?access_token=${HIDDEN}`);
  assert.equal(keySpans('sk-production-configuration-file.yaml').length, 1);
  // A format's own variables.
  assert.equal(hideAll('https://h.example.test/x?access_token=$arg_x&sig=$arg_y1', /^\$\w+$/), 'https://h.example.test/x?access_token=$arg_x&sig=$arg_y1');
  assert.equal(hideAll('{https://h.example.test/x?2fa_token=Zz9pw}, b'), `{https://h.example.test/x?2fa_token=${HIDDEN}}, b`);
});

test('1 MB of any one of these pieces is read in linear time', () => {
  for (const piece of ['?', '&', '=', '?a', '&2token', '&2token=x', '&2token=x)', 'http://', ',http', '/', '%32', 'sk-', 'eyJaaaaaaaaaa.', 'ghp_', '-----BEGIN ', '-----BEGIN PRIVATE KEY-----', '(hidden) PRIVATE KEY-----', '(hidden) A ', '-----END', ')', '&2token=}', ' a/b?2token=x']) {
    const text = `http://h.example.test/x?a=1${piece.repeat(1_000_000 / piece.length)}`;
    underBudget(300, () => hideAll(text));
    underBudget(150, () => keySpans(text));
    underBudget(250, () => fieldSpans(text));
  }
});
