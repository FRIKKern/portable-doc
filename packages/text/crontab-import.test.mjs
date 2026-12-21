// SPDX-License-Identifier: Apache-2.0
// fromCrontab reads a crontab (crontab-import.js): the environment with secret values hidden, each job's schedule
// in plain words (lists, ranges, steps, names, @ shorthands), # lines above a job as its description, a field out
// of range flagged, a system file's user column; { } < > kept as text; and hostile inputs cut by the import's one
// work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { RANGE, SYNTAX, fromCrontab } from './crontab-import.js';

const CRONTAB = `CRON_TZ=Europe/Oslo
MAILTO="ops@example.com"
API_TOKEN=abc123verysecret

# Nightly backup, weekdays only.
30 2 * * 1-5 /usr/local/bin/backup --all
*/15 * * * * /usr/bin/check-queue
0 */6 * * * /usr/bin/rotate
0 0 1 * * /usr/bin/invoice
15,45 8-10 * jan-mar,dec sun /usr/bin/report
0 9 1,15 * mon /usr/bin/both
5-30/5 * * * * /usr/bin/burst
@reboot /usr/bin/start-agent
@yearly a
@annually b
@monthly c
@weekly d
@daily e
@midnight f
@hourly g
75 * * * * /usr/bin/never
`;

const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.value)).join('');
const short = (b) => (b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : `${b.type === 'heading' ? '# ' : ''}${words(b.content)}`);

test('a crontab imports to its environment and jobs, each schedule in words, the token hidden and a field out of range flagged', () => {
  const { doc, notices } = fromCrontab(CRONTAB, undefined, { title: 'crontab' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'crontab');
  assert.deepEqual(doc.blocks.map(short), [
    '# Environment',
    ['Name | Value', '`CRON_TZ` | `Europe/Oslo`', '`MAILTO` | `ops@example.com`', '`API_TOKEN` | `(hidden)`'],
    '# Jobs',
    [
      'Schedule | When | Command | Description',
      '`30 2 * * 1-5` | at 02:30 on Monday to Friday | `/usr/local/bin/backup --all` | Nightly backup, weekdays only.',
      '`*/15 * * * *` | every 15 minutes | `/usr/bin/check-queue` | ',
      '`0 */6 * * *` | at minute 0 past every 6th hour | `/usr/bin/rotate` | ',
      '`0 0 1 * *` | at 00:00 on day 1 of the month | `/usr/bin/invoice` | ',
      '`15,45 8-10 * jan-mar,dec sun` | at minute 15 and 45 past hour 8 to 10 on Sunday in January to March and December | `/usr/bin/report` | ',
      '`0 9 1,15 * mon` | at 09:00 on day 1 and 15 of the month or on Monday | `/usr/bin/both` | ',
      '`5-30/5 * * * *` | at minute every 5th from 5 to 30 past every hour | `/usr/bin/burst` | ',
      '`@reboot` | at reboot | `/usr/bin/start-agent` | ',
      '`@yearly` | at 00:00 on 1 January | `a` | ',
      '`@annually` | at 00:00 on 1 January | `b` | ',
      '`@monthly` | at 00:00 on day 1 of the month | `c` | ',
      '`@weekly` | at 00:00 on Sunday | `d` | ',
      '`@daily` | at 00:00 every day | `e` | ',
      '`@midnight` | at 00:00 every day | `f` | ',
      '`@hourly` | at minute 0 past every hour | `g` | ',
      '`75 * * * *` | not valid: minute 75 is out of range (0 to 59) | `/usr/bin/never` | ',
    ],
  ]);
  assert.equal(JSON.stringify(doc).includes('abc123verysecret'), false);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[RANGE, 21]]);
  assert.equal(formatOf('jobs.crontab', CRONTAB)?.id, 'crontab');
  assert.equal(formatOf('backup.cron', CRONTAB)?.id, 'crontab');
  assert.equal(formatOf('jobs.crontab', CRONTAB).read(CRONTAB, { name: 'jobs.crontab' }).doc.title, 'jobs');
});

test('a system crontab reads the user before each command, by its header or the system option, and a long command is cut', () => {
  const text = `# m h dom mon dow user  command\n17 * * * * root cd / && run-parts --report /etc/cron.hourly\n0 4 * * * www-data /usr/bin/${'x'.repeat(300)}\n`;
  const { doc, notices } = formatOf('etc.cron', text).read(text, { name: 'etc.cron' });
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, []);
  const [head, hourly, long] = [doc.blocks[1].head, ...doc.blocks[1].rows];
  assert.deepEqual([head, hourly].map((r) => r.map(words).join(' | ')), [
    'Schedule | When | User | Command | Description',
    '`17 * * * *` | at minute 17 past every hour | root | `cd / && run-parts --report /etc/cron.hourly` | ',
  ]);
  assert.equal(long[3][0].value.length, 201);
  assert.ok(long[3][0].value.endsWith('…'));
  assert.equal(fromCrontab('0 4 * * * root /bin/true\n', undefined, { system: true }).doc.blocks[1].rows[0][2][0].value, 'root');
  // Without the system option a line with no command after the five fields is no job.
  assert.deepEqual(fromCrontab('0 4 * * *\n').notices.map((n) => n.code), [SYNTAX]);
});

test('{ } < > in commands, comments and values stay text', () => {
  const text = 'GREETING=<b>{{ hi }}</b>\n# Says <script>alert(1)</script> {x}\n0 1 * * * echo "<img src=x>" {} > /dev/null\n';
  const { doc } = fromCrontab(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    '# Environment',
    ['Name | Value', '`GREETING` | `<b>{{ hi }}</b>`'],
    '# Jobs',
    ['Schedule | When | Command | Description', '`0 1 * * *` | at 01:00 every day | `echo "<img src=x>" {} > /dev/null` | Says <script>alert(1)</script> {x}'],
  ]);
  for (const b of doc.blocks.filter((x) => x.type === 'table')) for (const row of b.rows) for (const c of row) assert.ok(c.every((n) => n.type === 'text' || n.type === 'code'));
});

test('100,000 jobs, a field of 50,000 values and a 5 MB command end with the budget notice, each under 1 s', () => {
  const CASES = {
    jobs: Array.from({ length: 100_000 }, (_, i) => `${i % 60} * * * * /usr/bin/job-${i}\n`).join(''),
    list: `${Array.from({ length: 50_000 }, (_, i) => i % 60).join(',')} * * * * /bin/true\n`,
    command: `0 1 * * * ${'x'.repeat(5_000_000)}\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromCrontab(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this crontab was not read: the import's work budget ran out.", name);
  }
  // What was read before the cut is kept.
  assert.ok(fromCrontab(CASES.jobs, { budget: 100_000 }).doc.blocks[1].rows.length > 100);
  // The importer can admit a field larger than the masking budget.
  assert.deepEqual(underBudget(1000, () => fromCrontab(CASES.command)), {
    doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' },
  });
  for (const text of [CASES.jobs, CASES.list, CASES.command.slice(0, 1_900_000)])
    assert.ok(validate(underBudget(1000, () => fromCrontab(text)).doc).ok);
});

test("a job's leading secret-named setting has its value hidden, in a user crontab and a system file", () => {
  const user = fromCrontab('*/5 * * * * API_TOKEN=abc123 DEBUG=1 /usr/bin/sync\n').doc;
  assert.ok(validate(user).ok);
  assert.equal(JSON.stringify(user).includes('abc123'), false);
  assert.equal(user.blocks[1].rows[0][2][0].value, 'API_TOKEN=(hidden) DEBUG=1 /usr/bin/sync');
  const system = fromCrontab(`0 4 * * * root DB_PASSWORD="s3cr3t pass" LANG=C /usr/bin/dump API_KEY=kept\n`, undefined, { system: true }).doc;
  assert.ok(validate(system).ok);
  assert.equal(JSON.stringify(system).includes('s3cr3t'), false);
  // A secret-named pair later in the command is hidden too, by the one URL and pair masker (url-secret.js).
  assert.equal(system.blocks[1].rows[0][3][0].value, 'DB_PASSWORD=(hidden) LANG=C /usr/bin/dump API_KEY=(hidden)');
});
