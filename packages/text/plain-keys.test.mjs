// SPDX-License-Identifier: Apache-2.0
// The second step of the imports' masking (hideMore, masked-doc.js) hides more of what looks like a key, and never
// shows what the first step hid. The inputs are made from what the code itself counts as secret: the shapes in
// KEY_SHAPES and the names the reader of a whole address takes. A new shape or name is in this test the day it lands.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCaddyfile } from './caddyfile-import.js';
import { fromGemfile } from './gemfile-import.js';
import { hideInText, hideMore } from './masked-doc.js';
import { fromNginx } from './nginx-import.js';
import { KEY_SHAPES, fieldSpans, keySpans } from './plain-keys.js';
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
/** Whether `after` is `before` with only some pieces put as (hidden): each piece between is there, in the same order. */
function onlyHides(before, after) {
  const pieces = after.split(HIDDEN);
  let at = 0;
  for (const [i, piece] of pieces.entries()) {
    const found = i === 0 ? (before.startsWith(piece) ? 0 : -1) : i === pieces.length - 1 && piece ? before.lastIndexOf(piece) : before.indexOf(piece, at);
    if (found < at || (i === 0 && found !== 0)) return false;
    at = found + piece.length;
  }
  return pieces.length > 1 ? !pieces.at(-1) || before.endsWith(pieces.at(-1)) : before === after;
}

const keys = KEY_SHAPES.flatMap((shape) => Array.from({ length: 12 }, () => sample(shape)));
const START = ['', '2', '1', '0_', '-', '.', '_', 'x', 'my.', 'a-', '%32', 'æ', '$', '!', `${'long_'.repeat(20)}`];
/** `name` with one of its letters written as a % code. */
const coded = (name) => {
  const at = pick(name.length);
  return `${name.slice(0, at)}%${name.charCodeAt(at).toString(16)}${name.slice(at + 1)}`;
};
const names = START.flatMap((start) => Array.from({ length: 14 }, (_, n) => start + (n % 4 ? sample(SECRET.source) : coded(sample(SECRET.source))))).filter((name) => secret([...new URLSearchParams(`${name}=`).keys()][0] ?? ''));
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
        const shown = hideMore(first);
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
      const shown = hideMore(hideInText(text));
      assert.ok(!shown.includes(key) && shown.includes(HIDDEN), `${text}\n${shown}`);
    }
    // A key longer than its shape's bound is taken to its end.
    if (!key.startsWith('-----')) assert.equal(hideMore(`see ${key}${'a1'.repeat(200)}, or not`), `see ${HIDDEN}, or not`);
    // A private key with no end line is hidden to the end of the text.
    assert.equal(hideMore(`see ${key}, or not`), key.startsWith('-----') ? `see ${HIDDEN}` : `see ${HIDDEN}, or not`);
  }
});

test('nothing the first step hid comes back, and all that differs is (hidden)', () => {
  const pieces = [() => keys[pick(keys.length)], () => names[pick(names.length)], () => '=', () => '&', () => ';', () => '?', () => '/', () => '//', () => '://', () => '@', () => ':', () => '#', () => ',', () => '|', () => ' ', () => '"', () => "'", () => '\\', () => HIDDEN, () => '${NAME}', () => '{', () => '}', () => '%3D', () => 'http', () => 'h.example.test', () => '[::1]', () => 'word', () => 'token=x', () => `http://bob:pw@h.example.test/x?${names[pick(names.length)]}=Zz9pw&a=b`];
  let differs = 0;
  for (let n = 0; n < 60_000; n++) {
    const text = Array.from({ length: 1 + pick(14) }, () => pieces[pick(pieces.length)]()).join('');
    const first = hideInText(text);
    const shown = hideMore(first);
    if (shown !== first) differs++;
    assert.ok(onlyHides(first, shown), `${text}\n${first}\n${shown}`);
  }
  assert.ok(differs > 10_000, `${differs} differ`);
  // The check itself catches a step that gives something back, drops a word, or adds one.
  for (const [before, wrong] of [[`a ${HIDDEN} b`, 'a pw b'], [`a ${HIDDEN} b`, 'a  b'], ['a b c', `a ${HIDDEN}`.replace('a', 'x')], ['a b c', `${HIDDEN} b x`], ['a b c', 'a c'], ['a b', `a b ${HIDDEN} c`]]) assert.ok(!onlyHides(before, wrong), `${before} | ${wrong}`);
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

test('ordinary text stays as it was', () => {
  for (const text of [
    'https://h.example.test/x?a=1&b=2#top', 'https://h.example.test/x?page=1&sort=a&x=b', 'https://h.example.test/x?access_token=${TOKEN}', 'https://h.example.test/x?access_token=(hidden)', 'https://h.example.test/x?0_token_file=/run/a', 'a?access_token=x', 'access_token=x',
    'sk-short', 'scikit-learn==1.4.0', 'risk-averse-and-other-long-words-here', 'task-runner-with-a-very-long-name', 'npm_config_registry', 'ghp_short', 'AKIA', 'eyJ', 'commit 3f2b953d96c08da42919132beaf378a423ba7572', 'sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
  ]) assert.equal(hideMore(text), text);
  assert.equal(hideMore('{https://h.example.test/x?access_token=Zz9pw}, b'), `{https://h.example.test/x?access_token=${HIDDEN}}, b`);
});

test('1 MB of any one of these pieces is read in linear time', () => {
  for (const piece of ['?', '&', '=', '?a', '&2token', '&2token=x', '&2token=x)', 'http://', ',http', '/', '%32', 'sk-', 'eyJaaaaaaaaaa.', 'ghp_', '-----BEGIN ', '-----BEGIN PRIVATE KEY-----', '-----END', ')', '&2token=}', ' a/b?2token=x']) {
    const text = `http://h.example.test/x?a=1${piece.repeat(1_000_000 / piece.length)}`;
    underBudget(300, () => hideMore(text));
    underBudget(150, () => keySpans(text));
    underBudget(250, () => fieldSpans(text));
  }
});
