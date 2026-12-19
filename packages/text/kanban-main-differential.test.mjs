// SPDX-License-Identifier: Apache-2.0
// The last main writer before the marker fix. Pin it so the comparison survives a merge.
// Only rebase the relative imports: both writers use the same inline writer and alias tables.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { writer } from './writers/kanban.js';

const base = '9273e84c6f0d8a65500dbb0b446d9a4c999354f5';
const source = execFileSync('git', ['show', `${base}:packages/text/writers/kanban.js`], {
  cwd: new URL('.', import.meta.url), encoding: 'utf8',
});
const absolute = source.replaceAll("from '../", `from '${new URL('.', import.meta.url).href}`);
const { writer: main } = await import(`data:text/javascript;base64,${Buffer.from(absolute).toString('base64')}`);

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
  assert.deepEqual(outcome(writer.format, make), expected, label);
  return expected;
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

test('Kanban matches main across alias, mark, ownership and getter combinations', (t) => {
  let count = 0;
  for (const [key, value] of [['text', 'Review'], ['value', 42], ['value', 'Review {x} > 2026-03-14 #plan']]) {
    for (const marks of [[], ['bold'], [{ type: 'code' }], [{ type: 'link', attrs: { href: 'https://example.test/' } }]]) {
      for (const children of [false, true]) for (const own of [false, true]) for (const enumerable of [false, true]) {
        for (const change of ['none', 'delete', 'replace', 'append']) {
          const label = JSON.stringify({ key, value, marks, children, own, enumerable, change });
          compare(() => {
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
