// SPDX-License-Identifier: Apache-2.0
// Test data only. Build trees from the outside in. No production detector,
// rendered substring search or matching by secret value supplies coordinates.
import assert from 'node:assert/strict';
import { seeded } from '../../packages/text/import-work-cases.mjs';

const mark = '(hidden)';
const sep = text => ({ text });
const secret = (body, { left = '', extension = '', right = '' } = {}) => ({ left, body, extension, right });
const gap = value => secret('', { right: value });
const quote = s => JSON.stringify(s).slice(1, -1);
const encode = (escape, child) => ({ escape, child });
const json = child => ['{"url":', sep('"'), encode(quote, child), sep('",'), '"mail":"a@b"}'];

class MaskingRefused extends Error {
  constructor(code) {
    super('URL masking could not finish');
    this.name = 'MaskingRefused';
    this.code = code;
  }
}

// Each leaf is either a visible neighbour, reserved syntax, or one owned
// credential/value. Only the body was masked before #3659. Its two sides
// belong to the same secret. In a gap all or part is still visible today.
export function emit(tree, limit = 16384) {
  const plan = () => ({ shown: '', hidden: [] });
  const old = plan(), parent = plan(), target = plan();
  const owners = [], separators = [], neighbours = [];
  let source = '';
  function put(node, escape = String, depth = 0) {
    if (depth > 16) throw new MaskingRefused('masking_limit');
    if (Array.isArray(node)) {
      for (const part of node) put(part, escape, depth + 1);
      return;
    }
    if (node == null) throw new MaskingRefused('masking_boundary');
    if (node.escape) {
      put(node.child, s => escape(node.escape(s)), depth + 1);
      return;
    }
    const start = source.length;
    if (typeof node === 'string' || node.text !== undefined) {
      const plain = typeof node === 'string';
      const text = escape(plain ? node : node.text);
      source += text;
      if (text) (plain ? neighbours : separators).push([start, source.length]);
      for (const plan of [old, parent, target]) plan.shown += text;
    } else {
      const [left, body, extension, right] = [node.left, node.body, node.extension, node.right].map(escape);
      source += left + body + extension + right;
      if (start === source.length) throw new MaskingRefused('masking_boundary');
      const whole = [start, source.length];
      owners.push(whole);
      for (const plan of [old, parent, target]) {
        if (plan === target) {
          plan.shown += mark;
          plan.hidden.push([...whole]);
        } else {
          plan.shown += left + (body ? mark : '') + (plan === old ? extension : '') + right;
          if (body) plan.hidden.push([start + left.length, start + left.length + body.length + (plan === old ? 0 : extension.length)]);
        }
      }
    }
    if (source.length > limit) throw new MaskingRefused('masking_limit');
  }
  put(tree);
  if (source.startsWith('{"') || source.startsWith('[{')) {
    try { JSON.parse(source); } catch { throw new MaskingRefused('masking_boundary'); }
  }
  assert.ok(owners.length && neighbours.length && separators.length, 'empty fixture group');
  return { source, old, parent, target, owners, separators, neighbours };
}

export function draws(seed, count) {
  const next = seeded(seed);
  const atoms = ['p', 'β', '🥝', '%40', '%2F', '漢', 'e\u0301'];
  return Array.from({ length: count }, () => ({
    password: Array.from({ length: 1 + next(5) }, () => atoms[next(atoms.length)]),
    tail: Array.from({ length: 1 + next(4) }, () => 'xyz'[next(3)]),
    depth: 1 + next(3),
    items: Array.from({ length: 2 + next(4) }, () => next(4)),
  }));
}

// Explicit productions keep coverage independent of the random choices.
// A repeated subtree emits fresh coordinates for every occurrence.
export function* grammar({ password, tail, depth, items }) {
  const p = password.join(''), t = tail.join('');
  const url = (plant, prefix = 'https://') => [prefix, plant, sep('@'), 'h/x'];
  const simple = url(secret('u:' + p));
  const shared = url(secret(p), 'https://u:');
  const multi = (stopgap, end = t, prefix) => url(secret('u:' + p, stopgap ? { extension: '@' + end } : { right: '@' + end }), prefix);
  const pair = [sep('&token='), secret('abc@TAIL')];
  yield ['shared', 'duplicate', [shared, sep('|'), shared, sep(' '), '(hidden)']];
  yield ['shared', 'shared-slash', url(secret(p, { left: '//v:' }), 'https://u:')];
  yield ['credentials', 'unicode', simple];
  yield ['credentials', 'tail', multi(false, t + '==')];
  yield ['value', 'assignment', [sep('DB='), simple]];
  yield ['command', 'bare', ['curl ', simple]];
  yield ['command', 'separate', ['curl --url ', simple]];
  yield ['command', 'joined', ['curl --url=', simple]];
  yield ['command', 'address', ['curl --url u:', secret(p), sep('@'), 'h']];
  yield ['command', 'script', ["sh -c 'curl ", simple, sep(';'), " echo OK'"]];
  yield ['command', 'split', ["env -S 'curl ", simple, sep("'")]];
  yield ['raw', 'form', ['url=', simple, pair]];
  yield ['raw', 'quoted', ['url=', sep('"'), simple, sep('"&mail='), 'a@b']];
  yield ['raw', 'encoded', ['url=', encode(encodeURIComponent, url(gap('u:' + p))), sep('&mail='), 'a@b']];
  yield ['raw', 'query', ['https://outer/p?next=', multi(true), sep('&mail='), 'a@b']];
  yield ['raw', 'fragment', ['https://outer/p#next=', simple, sep('&foo:bar=1&mail='), 'a@b']];
  yield ['raw', 'lines', ['note=x', sep('\n'), simple, sep(' '), simple]];
  yield ['raw', 'json', json([simple, sep(' '), simple])];
  const choices = [simple, multi(true), multi(false, t, '//'), [simple, sep(' '), simple]];
  const array = items.map(i => json(choices[i]));
  yield ['raw', 'array', ['[', array.flatMap((child, i) => i ? [sep(','), child] : [child]), ']']];
  let nested = json(simple);
  for (let i = 0; i < depth; i++) nested = json(nested);
  yield ['raw', 'nested', nested, depth + 1];
  yield ['raw', 'escaped', json(['https://h', sep('?token='), secret(p + '\\')])];
  yield ['raw', 'json-unicode', ['{"url":"https://', gap('u\\u003a' + p), sep('\\u0040'), 'h","mail":"a@b"}']];
  yield ['raw', 'json-quote', json(url(gap('u:' + p + '"' + t)))];
  yield ['raw', 'json-slash', ['{"url":"https:\\/\\/', gap('u:' + p), sep('@'), 'h/x","mail":"a@b"}']];
  yield ['raw', 'path', ['https://h/p//', secret('u:' + p), sep('@'), t + '@h/x']];
  yield ['raw', 'bare-host', ['bare.host/x ', multi(true)]];
  yield ['raw', 'network-query', ['https://h?next=', multi(false, t, '//')]];
  yield ['endpoint', 'strict', multi(true)];
  yield ['endpoint', 'placeholder', multi(true, t, '{{proto}}://')];
  yield ['raw', 'slash', url(secret('v:' + p, { left: 'u://' }))];
  yield ['raw', 'network', multi(false, t, '//')];
  yield ['raw', 'jdbc', multi(false, t, 'jdbc:postgresql://')];
  yield ['raw', 'apostrophe', multi(false, t + "'!x", 'HTTPS://')];
  yield ['raw', 'backslash', multi(false, t + '\\x')];
  yield ['raw', 'xml', ['<url>', multi(false), '</url>']];
  yield ['raw', 'after-escape', [sep('\\'), multi(false)]];
  for (const [name, delimiter] of [['comma', ','], ['semicolon', ';'], ['fields', '&url='], ['link', '](']]) {
    const lead = delimiter === '&url=' ? 'cb=' : delimiter === '](' ? '[' : '';
    yield ['raw', 'list-' + name, [lead + 'https://first/p', sep(delimiter), multi(false), delimiter === '](' ? ')' : '']];
  }
  for (const delimiter of [';more=', '&more='])
    yield ['raw', delimiter, ['https://', secret('u:' + p, { right: '@' + t + delimiter + 'abc' }), sep('@'), 'h/x']];
  // #3659 sweep 310/311/314 and 534/535/538. Unlike the standalone
  // authorities above, these fields end before the visible ;more= sibling.
  for (const [kind, prefix] of [['query', 'https://outer/path?redirect='], ['fragment', 'https://outer/path#redirect='], ['form', 'url=']]) {
    for (const two of [false, true]) {
      const head = two ? 'a' : 'u:' + p;
      const extra = two ? '@b:' + p : '';
      const field = secret(head, { extension: extra });
      const sibling = [sep(';'), 'more', sep('='), 'abc9@host/x'];
      const next = kind === 'form' ? [sep('&other='), 'https://', secret('v:q'), sep('@'), 'second/y'] : [];
      yield ['raw', kind + (two ? '-two' : '-one'), [prefix + 'https://', field, sep('@'), t, sibling, next]];
    }
  }
  yield ['raw', 'overlap', ['https://', secret('u:' + p), sep('@'), gap(t), sep(';token='), secret('abc@host/x')]];
}

// Build link destinations from their own leaves. Surrounding syntax is
// always visible to the cold reader. A label can still have legacy masks.
export function* linkGrammar({ password, depth }) {
  const p = password.join('');
  const wrap = s => s.repeat(depth);
  const body = 'a' + wrap('(') + p + wrap(')') + 'c';
  const inner = wrap('[') + 'b' + wrap(']') + wrap('(') + 'c' + wrap(')');
  for (const name of ['#token=', '?token=']) {
    const label = '[https://h' + name + p + ']';
    const nested = wrap('[') + label + wrap(']');
    const docs = 'https://docs.example/guide';
    // [source prefix, planted destination password, source suffix]
    yield [label];
    yield [label + '(' + docs + ')'];
    yield [label + '(https://i:', 'q', '@docs.example/guide)'];
    yield [nested + '(' + docs + ')'];
    yield [nested + '(https://i:', body, '@docs.example/guide)'];
    yield ['[docs](https://i:', 'a' + inner + p, '@docs.example/guide)'];
    yield ['[docs](https://h/a' + inner + name, p, ')'];
    yield ['[' + wrap('(') + 'https://h' + name + p + wrap(')') + '](' + docs + ' "title")'];
  }
}

// 38 families of links for which no new Markdown owner may be granted.
export function* uncertainLinks({ password }) {
  const url = 'https://h#token=' + password.join('');
  for (let n = 1; n <= 4; n++) {
    const label = '['.repeat(n) + 'alt' + ']'.repeat(n);
    for (const image of ['!', '']) yield '[' + image + label + '(' + url + ')PUBLIC](' + url + ')';
    for (const quote of ['"', "'", '(']) yield label + '(https://h ' + quote + url + (quote === '(' ? ' tail' : ') tail');
    for (const newline of ['\n', '\r\n']) {
      yield label + '(' + newline + url + ')';
      yield label + '(' + url + newline + ')';
    }
  }
  yield '[docs](<' + url + '> "unfinished ' + url + ') tail';
  yield '[docs](https://h "title" PUBLIC' + url + ')';
}

// Full, collapsed and shortcut references plus an ordinary bracketed label.
// Any definition is separate syntax, even when its label looks like a pair.
export function* referenceLabels({ tail }) {
  for (const prefix of ['', '!']) for (const field of ['see #token=', 'password=', 'token=']) {
    const label = '[' + field + tail.join('') + ']';
    const definition = ': https://docs.example/guide';
    yield prefix + label + '[ref]\n\n[ref]' + definition;
    yield prefix + label + '[]\n\n' + label + definition;
    yield prefix + label + '\n\n' + label + definition;
    yield prefix + label;
  }
}
