// SPDX-License-Identifier: Apache-2.0
// fromCrontab joins the two day fields as cron reads them: "or" only when neither field opens with *. A day
// field such as */2 or *,15 is a star field to cron, and then a job runs only on days both fields match.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromCrontab } from './crontab-import.js';

const when = (schedule) => fromCrontab(`${schedule} /usr/bin/job\n`).doc.blocks.find((b) => b.type === 'table').rows[0][1].map((n) => n.value).join('');

test('a day of the month that opens with * joins the day of the week with and', () => {
  assert.equal(when('0 0 */2 * 1'), 'at 00:00 on day every 2nd of the month and on Monday');
  assert.equal(when('0 0 *,15 * fri'), 'at 00:00 on day 1 to 31 and 15 of the month and on Friday');
});

test('a day of the week that opens with * joins the day of the month with and', () => {
  assert.equal(when('0 0 1 * */2'), 'at 00:00 on day 1 of the month and on every 2nd');
});

test('two day fields that do not open with * still join with or', () => {
  assert.equal(when('0 9 1,15 * mon'), 'at 09:00 on day 1 and 15 of the month or on Monday');
  assert.equal(when('0 0 1-31/2 * 1'), 'at 00:00 on day every 2nd from 1 to 31 of the month or on Monday');
});
