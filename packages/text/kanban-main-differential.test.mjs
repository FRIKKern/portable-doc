// SPDX-License-Identifier: Apache-2.0
// Fixed examples plus exhaustive grids of 144 field, 384 getter and 2,304 literal
// combinations. These compare output and exceptions for selected task cards.
// They do not measure growth or cover arbitrary getters, boards or plugin behaviour.
// Pin the pre-fix Kanban and inline writers so a change to either side cannot mask a
// difference. Resolve the remaining helper imports relative to this package as usual.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { writer } from './writers/kanban.js';

const base = '9273e84c6f0d8a65500dbb0b446d9a4c999354f5';
const dir = new URL('.', import.meta.url);
const source = (file) => execFileSync('git', ['show', `${base}:packages/text/${file}`], { cwd: dir, encoding: 'utf8' });
const moduleUrl = (js) => `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`;
const pinnedInline = source('inline.js');
const pinnedKanban = source('writers/kanban.js');

const inline = pinnedInline
  .replace("from '@portable-doc/validate'", `from '${import.meta.resolve('@portable-doc/validate')}'`)
  .replaceAll("from './", `from '${dir.href}`);
const kanban = pinnedKanban
  .replace("from '../inline.js'", `from '${moduleUrl(inline)}'`)
  .replaceAll("from '../", `from '${dir.href}`);
const { writer: main } = await import(moduleUrl(kanban));

// Compare the bytes actually exercised, before rewriting imports for the archive.
// Keep this separate so a replay of the old writer also runs the literal checks.
test('the live Kanban and inline writers each differ from their pinned source', () => {
  assert.notEqual(writer.format.write, main.format.write, 'the pinned writer must be loaded separately');
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  for (const [file, pinned] of [['writers/kanban.js', pinnedKanban], ['inline.js', pinnedInline]]) {
    assert.notEqual(hash(readFileSync(new URL(file, dir))), hash(pinned), `${file} is identical to the reference`);
  }
});

const board = (items) => [{ type: 'list', task: true, items }];
const card = (...content) => board([{ content }]);
const cards = (out) => out.split('\n').filter((line) => line.startsWith('- [ ] '));

// Build each document twice: the first write can add, replace or delete input fields.
function outcome(format, make) {
  const doc = make();
  try {
    return { out: format.write(doc, {}) };
  } catch (error) {
    return { name: error.name, message: error.message };
  }
}

function compare(make, label) {
  const expected = outcome(main.format, make);
  const actual = outcome(writer.format, make);
  if ('out' in actual && 'out' in expected) {
    // Literal look-alikes are valid input. Only those exact sequences at the same
    // offsets in main's output may survive the final marker decoding.
    const markers = (s) => Array.from(s.matchAll(/[\uE000\uE001][a-e\uE002]/gu), (m) => [m.index, m[0]]);
    assert.deepEqual(markers(actual.out), markers(expected.out), `leaked or altered marker: ${label}`);
  }
  assert.deepEqual(actual, expected, label);
  return actual;
}

const examples = [
  ['legacy text with empty children', () => card({ type: 'text', text: 'Review', children: [] }), ['- [ ] Review']],
  ['numeric value with empty children', () => card({ type: 'text', value: 42, children: [] }), ['- [ ] 42']],
  ['checked appends a card', () => {
    const items = [{ content: ['A'], get checked() { items.push('B'); return false; } }];
    return board(items);
  }, ['- [ ] A', '- [ ] B']],
  ['chip supplies a later code value', () => {
    const b = { type: 'code' };
    const chip = Object.defineProperty({ type: 'chip' }, 'text', { get() { b.value = 'B'; return 'A'; } });
    return card(chip, b);
  }, ['- [ ] A`B`']],
  ['code never probes has', () => card(new Proxy({ type: 'code', value: 'A' }, {
    has() { throw new Error('has'); },
  })), ['- [ ] `A`']],
  ['text leaves inherited content alone', () => card(Object.assign(
    Object.create({ get content() { throw new Error('inherited'); } }), { type: 'text', value: 'Review' },
  )), ['- [ ] Review']],
  ['a spread omits hidden bold marks', () => card(Object.defineProperty(
    { type: 'text', value: 'Review' }, 'marks', { value: ['bold'] },
  )), ['- [ ] Review']],
];

for (const [label, make, lines] of examples) {
  test(`Kanban matches main: ${label}`, () => assert.deepEqual(cards(compare(make, label).out), lines));
}

test('a hidden type leaves the marked value intact in the display text fallback', () => {
  const make = () => {
    const node = Object.defineProperty({ value: '{' }, 'type', { value: 'text' });
    const item = Object.defineProperty({ text: 'alt', checked: false }, 'content', { value: [node] });
    return board([item]);
  };
  assert.equal(validate(make()).ok, true);
  assert.deepEqual(cards(compare(make, 'hidden type').out), ['- [ ] \\{']);
});

test('Kanban quotes only literal fields when a spread drops the type or text', (t) => {
  const locations = ['own', 'hidden', 'inherited'];
  let count = 0;
  for (const type of locations) for (const value of locations) for (const text of [...locations, 'absent']) {
    for (const words of ['{', '} > 2026-03-14', '{ #plan }', '\uE001c\uE001\uE002 {x}']) {
      const { out } = compare(() => {
        const proto = {};
        const node = Object.create(proto);
        for (const [key, where, data] of [['type', type, 'text'], ['value', value, words], ['text', text, '\uE001d']]) {
          if (where !== 'absent') Object.defineProperty(where === 'inherited' ? proto : node, key, {
            value: data, enumerable: where !== 'hidden',
          });
        }
        // Both prefixes are visible to main, including when the words are hidden.
        return card({ type: 'code', value: '\uE000\uE001' }, node);
      }, JSON.stringify({ type, value, text, words }));
      assert.equal(cards(out).length, 1);
      if (type === 'own' && words === '{') assert.deepEqual(cards(out), ['- [ ] `\uE000\uE001`\\{']);
      count++;
    }
  }
  assert.equal(count, 144);
  t.diagnostic(`${count} field ownership combinations`);
});

test('a copied slice quotes display fields other than value even when their text equals a marker', () => {
  for (const key of ['text', 'title', 'label', 'name']) {
    const { out } = compare(() => {
      const node = Object.defineProperty({ value: '{', [key]: '\uE001c' }, 'type', { value: 'text' });
      return card({ type: 'code', value: '\uE000' }, node);
    }, key);
    assert.deepEqual(cards(out), ['- [ ] `\uE000`\uE001c']);
  }
});

test('a type getter can turn a marked value or its parent into code during spread', () => {
  for (const parent of [false, true]) {
    const { out } = compare(() => {
      let reads = 0;
      const node = parent ? { children: ['{'] } : { value: '{' };
      Object.defineProperty(node, 'type', {
        enumerable: true,
        get() { return ++reads === (parent ? 4 : 3) ? 'code' : parent ? 'strong' : 'text'; },
      });
      return card(node);
    }, parent ? 'code children' : 'code value');
    assert.deepEqual(cards(out), ['- [ ] `\\{`']);
  }
});

test('Kanban matches main across alias, mark, ownership and getter combinations', (t) => {
  let count = 0;
  for (const [key, value] of [['text', 'Review'], ['value', 42], ['value', 'Review {x} > 2026-03-14 #plan']]) {
    for (const marks of [[], ['bold'], [{ type: 'code' }], [{ type: 'link', attrs: { href: 'https://example.test/' } }]]) {
      for (const children of [false, true]) for (const own of [false, true]) for (const enumerable of [false, true]) {
        for (const change of ['none', 'delete', 'replace', 'append']) {
          const label = JSON.stringify({ key, value, marks, children, own, enumerable, change });
          const result = compare(() => {
            const proto = {};
            const node = Object.assign(Object.create(proto), { type: 'text', marks });
            if (children) node.children = [];
            const items = [{ content: [node] }];
            const receiver = own ? node : proto;
            Object.defineProperty(receiver, key, {
              enumerable, configurable: true,
              get() {
                if (change === 'delete') delete receiver[key];
                if (change === 'replace') Object.defineProperty(receiver, key, { value: 'Later' });
                if (change === 'append') items.push('Added');
                return value;
              },
            });
            return board(items);
          }, label);
          // Only own aliases count. Copying a node with children drops hidden fields.
          if (key === 'text' && !marks.length && change === 'none')
            assert.deepEqual(cards(result.out), own && (!children || enumerable) ? ['- [ ] Review'] : [], label);
          count++;
        }
      }
    }
  }
  assert.equal(count, 384);
  t.diagnostic(`${count} getter combinations`);
});

test('Kanban matches both successful writes and thrown errors from proxy traps', () => {
  let ok = 0, errors = 0;
  for (const type of ['text', 'chip', 'code', 'custom']) {
    for (const trap of ['has', 'ownKeys', 'getOwnPropertyDescriptor', 'get']) {
      for (const enumerable of [true, false]) {
        const result = compare(() => {
          const node = { type, value: 'Review', text: 'Review', children: [] };
          Object.defineProperty(node, 'unused', { value: true, enumerable });
          return card(new Proxy(node, {
            [trap](target, key, receiver) {
              if (trap === 'get' && key !== 'unused') return Reflect.get(target, key, receiver);
              throw new TypeError(`${trap} on ${String(key)}`);
            },
          }));
        }, `${type} ${trap} ${enumerable}`);
        if (type === 'text' && trap === 'has') assert.deepEqual(cards(result.out), ['- [ ] Review']);
        if (trap === 'get' && enumerable) assert.deepEqual(result, { name: 'TypeError', message: 'get on unused' });
        if ('out' in result) ok++;
        else errors++;
      }
    }
  }
  assert.equal(ok + errors, 32);
  assert.ok(ok > 0 && errors > 0);
});

test('shared chips, split marks and link attributes retain main’s observable reads', () => {
  const shared = compare(() => {
    let reads = 0;
    const chip = { type: 'chip', get text() { if (++reads > 1) throw new Error('second read'); return 'Review'; } };
    return board([{ content: [chip] }, { content: [chip] }]);
  }, 'shared getter');
  assert.deepEqual(shared, { name: 'Error', message: 'second read' });

  const split = compare(() => {
    let reads = 0;
    return card({ type: 'text', value: 'a #tag b', get marks() { return ++reads % 2 ? ['bold'] : []; } });
  }, 'split text');
  assert.ok(split.out.includes('#tag'));

  const attrs = compare(() => {
    const target = new Proxy({ href: 'https://example.test/' }, {
      getOwnPropertyDescriptor() { throw new Error('descriptor'); },
    });
    return card({ type: 'text', value: 'Review', marks: [{ type: 'link', attrs: target }] });
  }, 'attribute descriptor');
  assert.deepEqual(attrs, { name: 'Error', message: 'descriptor' });
});

test('Kanban keeps shared and hidden literals even when the card uses every private-use character', () => {
  const chars = [];
  for (const [lo, hi] of [[0xe000, 0xf8ff], [0xf0000, 0xffffd], [0x100000, 0x10fffd]]) {
    for (let cp = lo; cp <= hi; cp++) chars.push(String.fromCodePoint(cp));
  }
  const all = chars.join('');
  const otherHighs = Array.from({ length: 1023 }, (_, i) => String.fromCharCode(0xd801 + i)).join('');
  for (const hidden of [false, true]) {
    const make = () => {
      if (hidden) {
        const chip = Object.defineProperty({ type: 'chip' }, 'text', { get() { return '\uD800c'; } });
        return card({ type: 'code', value: all }, chip);
      }
      const chip = { type: 'chip', text: '\uD800' };
      return card({ type: 'code', value: all.repeat(2) + otherHighs }, chip, chip, { type: 'text', value: 'c' });
    };
    const { out } = compare(make, hidden ? 'hidden prefix' : 'shared prefix');
    assert.ok(cards(out)[0].endsWith(hidden ? '\uD800c' : '\uD800\uD800c'));
  }
});

test('Kanban matches main for lone surrogates, runs and marker look-alikes across inline fields', (t) => {
  const textRun = (value) => [{ type: 'text', value }];
  const shapes = [
    textRun,
    (value) => [{ type: 'code', value }],
    (value) => [{ type: 'text', value, marks: ['code'] }],
    (value) => [{ type: 'chip', text: value, note: value }],
    (value) => [{ type: 'link', href: 'https://example.test/' + value, children: [value] }],
    (value) => [{ type: 'wikilink', target: value, children: [value] }],
    (value) => [{ type: 'text', value: 'label', marks: [{ type: 'link', attrs: { href: 'https://example.test/' + value } }] }],
    (value) => [{ type: 'text', value: 'label', marks: [{ type: 'valueref', fallback: value }] }],
    (value) => [{ type: 'custom', label: value }],
    (value) => [{ type: 'custom', content: [value] }],
    (value) => [{ type: 'wikilink', target: value + 'page', children: [value, ' {section}'] }],
    (value) => [{ type: 'text', value: 'label', marks: [{ type: 'wikilink', alias: value }] }],
    (value) => [{ type: 'text', value: 'label', marks: [{ type: 'blockref', anchor: value }] }],
    (value) => [{ type: 'text', value: 'label', marks: [{ type: 'tag', name: value }] }],
    (value) => [{ type: 'code', children: [{ type: 'text', text: value }] }],
    (value) => [{ type: 'chip', text: value.slice(0, -1) }, { type: 'text', value: value.slice(-1) }],
  ];
  let count = 0;
  for (const unit of ['\uD800', '\uDBFF', '\uDC00', '\uDFFF', '\uE000', '\uE001', '\u{F0000}', '\u{10FFFD}']) {
    for (const length of [1, 2, 17]) for (const suffix of ['a', 'b', 'c', 'd', 'e', '\uE002']) {
      const value = unit.repeat(length) + suffix;
      for (const shape of shapes) {
        // Make both candidate prefixes visible so main picks a different, absent character.
        // A space keeps the prefix apart from code shapes: two code runs side by side now
        // write one span, which main wrote as `a``b`. That join is tested on its own.
        const make = () => card({ type: 'code', value: '\uE000\uE001\uE002' }, ' ', ...shape(value), ' {x} > 2026-03-14');
        const result = compare(make, JSON.stringify({ value, count }));
        assert.ok(result.out.includes('\\{x\\} \\> @{2026-03-14}'));
        if (shape === textRun) assert.deepEqual(cards(result.out), ['- [ ] `\uE000\uE001\uE002` ' + value + ' \\{x\\} \\> @{2026-03-14}']);
        count++;
      }
    }
  }
  assert.equal(count, 2304);
  t.diagnostic(`${count} literal combinations`);
});

test('the chosen prefix from a hidden getter is literal, including at a shared chip boundary', () => {
  // With no visible prefix the pinned writer mistakes hidden U+E000 + c for a brace.
  // Give it the same words as enumerable text so it picks a different marker.
  const literal = '\uE000c';
  const hidden = Object.defineProperty({ type: 'chip' }, 'text', { get: () => literal });
  const actual = writer.format.write(card(hidden), {});
  assert.deepEqual(cards(actual), ['- [ ] \uE000c']);
  assert.equal(actual, main.format.write(card({ type: 'chip', text: literal }), {}));

  for (const split of [true, false]) {
    const make = () => {
      const code = { type: 'code', value: '\uE000\uE001' };
      const chip = Object.defineProperty({ type: 'chip' }, 'text', { get() { return split ? '\uE001' : '\uE001c'; } });
      return split ? card(code, chip, chip, 'c') : card(code, chip);
    };
    const { out } = compare(make, split ? 'shared prefix' : 'hidden prefix');
    assert.ok(cards(out)[0].endsWith(split ? '\uE001\uE001c' : '\uE001c'));
  }
});
