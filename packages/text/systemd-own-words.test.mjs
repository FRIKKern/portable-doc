// SPDX-License-Identifier: Apache-2.0
// A timer's words come only from fromSystemd's own word tables (systemd-import.js). The unit, day, shorthand and
// On*Sec tables were plain objects, so a word that names an Object.prototype member was read as one of their
// entries: OnBootSec=5constructor was "5 function Object() { [native code] }s after boot", OnCalendar=constructor
// a text node whose value was a function (lost when the doc is written as JSON), and a Timer key named toString
// or constructor with a span was given that function's source as its "In words". Such a word is now no unit, day,
// shorthand or key.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { calendarWords, fromSystemd, spanWords } from './systemd-import.js';

const MEMBERS = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf', 'toLocaleString'];
// The Timer table's "In words" cells, by the key on their row.
const inWords = (unit) =>
  fromSystemd(unit, undefined, { name: 'a.timer' })
    .doc.blocks.filter((b) => b.type === 'table')
    .flatMap((b) => b.rows)
    .map((r) => [r[0][0]?.value, r[2]]);

test('a span unit naming an Object.prototype member is no unit', () => {
  for (const m of MEMBERS) {
    assert.equal(spanWords(`5${m}`), '', m);
    assert.equal(spanWords(`1 ${m}`), '', m);
    assert.equal(spanWords(`1h 5${m}`), '', m);
  }
  assert.equal(spanWords('5min'), '5 minutes');
  assert.equal(spanWords('1h 30min'), '1 hour 30 minutes');
});

test('an OnCalendar shorthand or day naming an Object.prototype member is not read', () => {
  for (const m of MEMBERS) {
    assert.equal(calendarWords(m), '', m);
    assert.equal(calendarWords(`${m} 02:30`), '', m);
  }
  assert.equal(calendarWords('daily'), 'every day at 00:00');
  assert.equal(calendarWords('Mon..Fri 02:30'), 'Monday to Friday at 02:30');
});

test('a timer with such words or keys is a valid doc whose every value is text', () => {
  const lines = MEMBERS.flatMap((m) => [`OnBootSec=5${m}`, `OnCalendar=${m}`, `${m}=5min`]);
  const unit = `[Timer]\n${lines.join('\n')}\n`;
  const { doc } = fromSystemd(unit, undefined, { name: 'a.timer' });
  assert.equal(validate(doc).ok, true, JSON.stringify(validate(doc)));
  const values = [];
  JSON.stringify(doc, (k, v) => (k === 'value' && values.push(v), v));
  for (const v of values) assert.equal(typeof v, 'string', String(v));
  const json = JSON.stringify(doc);
  assert.ok(!/native code|function /.test(json), json);
  for (const [key, cell] of inWords(unit)) {
    assert.deepEqual(cell, [], `${key}: ${JSON.stringify(cell)}`);
  }
});

test('the real timer words are still written', () => {
  const rows = inWords('[Timer]\nOnBootSec=5min\nOnCalendar=weekly\nOnUnitActiveSec=1h\n');
  assert.deepEqual(
    rows.map(([k, cell]) => [k, cell.map((n) => n.value).join('')]),
    [
      ['OnBootSec', '5 minutes after boot'],
      ['OnCalendar', 'every Monday at 00:00'],
      ['OnUnitActiveSec', '1 hour after the unit last started'],
    ],
  );
});
