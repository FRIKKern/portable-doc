// SPDX-License-Identifier: Apache-2.0
// fromSystemd reads a systemd unit file (systemd-import.js): sections to headings and tables, the Exec lines as
// code, Environment as a table with secret values hidden, an EnvironmentFile named and never read, hardening on its
// own, a timer's schedule in words; { } < > kept as text; and hostile files cut by the import's one work meter under 1 s.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { HIDDEN, SKIPPED, calendarWords, fromSystemd, spanWords } from './systemd-import.js';
import { format } from './formats/systemd.js';

// A heading as `# text`, a table as its rows with code as `code` and links as [text](href), others as their words.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.value)).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'code' ? `code: ${b.value}` : words(b.content));
const read = (text, name) => {
  const { doc, notices } = fromSystemd(text, undefined, { name });
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  return { title: doc.title, blocks: doc.blocks.map(short), notices: notices.map((n) => [n.code, n.line]) };
};
const KV = 'Key | Value | Note';

test('a .service imports to its dependencies, facts, Exec lines, environment with the key hidden, and hardening', () => {
  // Text only: the reader imports nothing that could read a file, start a process or fetch.
  assert.doesNotMatch(fs.readFileSync(new URL('./systemd-import.js', import.meta.url), 'utf8'), /from 'node:|fetch\(|import\(/);
  const got = read(`[Unit]
Description=Harbour API
Documentation=https://docs.example.com/api man:harbour(8)
After=network-online.target \\
  postgresql.service
Requires=postgresql.service
Wants=network-online.target
Conflicts=harbour-old.service

[Service]
ExecStartPre=/usr/bin/harbour check --token=abc123
ExecStart=/usr/bin/harbour serve \\
  --port 8080
# Back after a crash.
Restart=on-failure
RestartSec=5s
Type=notify
User=harbour
WorkingDirectory=/srv/harbour
Environment="API_KEY=sk_live_1" LOG=info
Environment=DB=postgres://app:pw@db.example.com/app
EnvironmentFile=-/etc/harbour/env
ProtectSystem=strict
NoNewPrivileges=yes
ExecReload=
ExecReload=/bin/kill -HUP $MAINPID
stray line

[Install]
WantedBy=multi-user.target
`, 'harbour.service');
  assert.equal(got.title, 'harbour.service: Harbour API');
  assert.deepEqual(got.blocks, [
    '# Unit',
    [KV, '`Documentation` | [https://docs.example.com/api](https://docs.example.com/api) `man:harbour(8)` | ', '`After` | `network-online.target postgresql.service` | ', '`Requires` | `postgresql.service` | ', '`Wants` | `network-online.target` | ', '`Conflicts` | `harbour-old.service` | '],
    '# Service',
    [KV, '`Type` | `notify` | ', '`User` | `harbour` | ', '`WorkingDirectory` | `/srv/harbour` | ', '`Restart` | `on-failure` | Back after a crash.', '`RestartSec` | `5s` | '],
    '## Runs',
    'code: ExecStartPre=/usr/bin/harbour check --token=(hidden)\nExecStart=/usr/bin/harbour serve --port 8080\nExecReload=/bin/kill -HUP $MAINPID',
    '## Environment',
    ['Name | Value | Note', '`API_KEY` | (hidden) | ', '`LOG` | `info` | ', '`DB` | `postgres://(hidden)@db.example.com/app` | '],
    'Also reads its environment from `/etc/harbour/env` when it exists (not read by this import).',
    '## Hardening',
    [KV, '`ProtectSystem` | `strict` | ', '`NoNewPrivileges` | `yes` | '],
    '# Install',
    [KV, '`WantedBy` | `multi-user.target` | '],
  ]);
  assert.deepEqual(got.notices, [[HIDDEN, 1], [SKIPPED, 27]]);
  assert.equal(formatOf('harbour.service', format.sample), formatOf('x.socket', '[Socket]\nListenStream=80\n'));
  assert.equal(formatOf('x.path', format.sample).id, 'systemd');
  assert.ok(validate(format.read(format.sample, { name: 'backup.service' }).doc).ok);
});

test('Exec secret flags, JWTs and cookie or session values are hidden whatever their names, and counted', () => {
  const jwt = ['eyJ', 'hbGciOiJub25lIn0', '.', 'eyJ', 'zdWIiOiJ4In0', '.', 'c2ln'].join('');
  const { blocks, notices } = read(`[Service]
ExecStart=/bin/app --token abc --port 80
ExecStartPost=/bin/app --password="a b" --api-key=k1 -p s3cret --auth ${jwt}
ExecReload=/bin/app --secret --verbose -v 2 --passwd=x
ExecStop=/bin/kill -HUP $MAINPID
Environment=PREFS=session=xyz DATA=${jwt} "JAR=a=1; b=2" LOGIN_SID=q1 LOG=info OPTS=a=b
`, 'x.service');
  assert.deepEqual(blocks, [
    '# Service',
    '## Runs',
    'code: ExecStart=/bin/app --token (hidden) --port 80\nExecStartPost=/bin/app --password=(hidden) --api-key=(hidden) -p (hidden) --auth (hidden)\nExecReload=/bin/app --secret --verbose -v 2 --passwd=(hidden)\nExecStop=/bin/kill -HUP $MAINPID',
    '## Environment',
    ['Name | Value | Note', '`PREFS` | (hidden) | ', '`DATA` | (hidden) | ', '`JAR` | (hidden) | ', '`LOGIN_SID` | (hidden) | ', '`LOG` | `info` | ', '`OPTS` | `a=b` | '],
  ]);
  assert.deepEqual(notices, [[HIDDEN, 1]]);
  const { notices: counted } = fromSystemd(`[Service]\nExecStart=/bin/app --token abc --token=def ${jwt}\nEnvironment=DATA=${jwt}\n`);
  assert.match(counted[0].fix, /^4 values that look secret/);
});

test('prefixed secret flags, a joined -p, -u user:password, a Cookie header and an Exec line in [Socket] are hidden; mkdir -p and ssh -p stay', () => {
  const text = "[Service]\nExecStart=/usr/bin/app --api-token tok-s3cret --db-password=db-s3cret --client-secret 'cs s3cret' --pass ps-s3cret --no-password run\nExecStartPre=/usr/bin/mysql -pmy-s3cret -h db\nExecStartPost=/usr/bin/curl -u deploy:cu-s3cret -H 'Cookie: sid=ck-s3cret' https://example.com\nExecReload=/bin/mkdir -p /var/run/app && ssh -p 2222 host\n\n[Socket]\nListenStream=8080\nExecStartPre=/usr/bin/prep --access-token so-s3cret\n";
  const json = JSON.stringify(fromSystemd(text, undefined, { name: 'app.service' }).doc);
  for (const secret of ['tok-s3cret', 'db-s3cret', 'cs s3cret', 'ps-s3cret', 'my-s3cret', 'cu-s3cret', 'ck-s3cret', 'so-s3cret']) assert.ok(!json.includes(secret), secret);
  assert.match(json, /--no-password run/);
  assert.match(json, /mkdir -p \/var\/run\/app && ssh -p 2222 host/);
});

test('one long word on an Exec line (64 KB ending in token, or tokentoken...) reads in linear time', () => {
  for (const word of [`${'a'.repeat(65_536)}token=x`, 'token'.repeat(13_108), `--${'x-'.repeat(32_768)}token`, ` -p${'q'.repeat(65_536)}`, `${'a-'.repeat(32_768)}://`]) {
    underBudget(50, () => fromSystemd(`[Service]\nExecStart=/usr/bin/app ${word}\n`, undefined, { name: 'app.service' }));
  }
});

test('a .timer writes OnCalendar and the spans in words beside the raw value', () => {
  const { title, blocks } = read('[Unit]\nDescription=Nightly backup\n\n[Timer]\nOnCalendar=Mon..Fri 02:30\nOnCalendar=daily\nOnBootSec=5min\nPersistent=true\n', 'backup.timer');
  assert.equal(title, 'backup.timer: Nightly backup');
  assert.deepEqual(blocks, ['# Unit', '# Timer', ['Key | Value | In words | Note', '`OnCalendar` | `Mon..Fri 02:30` | Monday to Friday at 02:30 | ', '`OnCalendar` | `daily` | every day at 00:00 | ', '`OnBootSec` | `5min` | 5 minutes after boot | ', '`Persistent` | `true` |  | ']]);
  assert.equal(calendarWords('Sat,Sun *-*-01 04:00:30 UTC'), 'Saturday and Sunday on day 1 of every month at 04:00:30 (UTC time)');
  assert.equal(calendarWords('*:0/15'), 'every 15 minutes from minute 0');
  assert.equal(calendarWords('nonsense words'), '');
  assert.equal(spanWords('1h 30min'), '1 hour 30 minutes');
  assert.equal(spanWords('soon'), '');
});

test('{ } < > in sections, keys, values and comments stay text', () => {
  const { doc } = fromSystemd('[Unit]\nDescription=<b>{x}</b>\n[Service]\n# Use <script>alert(1)</script> {{ here }}\nUser=<i>{v}</i>\nExecStart=/bin/echo <b>{y}</b>\n', undefined, { name: 'x.service' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'x.service: <b>{x}</b>');
  assert.deepEqual(doc.blocks.map(short), ['# Unit', '# Service', [KV, '`User` | `<i>{v}</i>` | Use <script>alert(1)</script> {{ here }}'], '## Runs', 'code: ExecStart=/bin/echo <b>{y}</b>']);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g) ?? []) assert.ok(['"type":"text"', '"type":"code"', `"type":"${b.type}"`].includes(n), n);
});

test('100,000 keys, a 5 MB value continued 50,000 times and 20,000 sections end with the budget notice, each under 1 s', () => {
  const CASES = {
    keys: `[Service]\n${Array.from({ length: 100_000 }, (_, i) => `Key${i}=value${i}`).join('\n')}\n`,
    continued: `[Service]\nUser=a\nExecStart=${'x'.repeat(100).concat(' \\\n').repeat(50_000)}end\n`,
    sections: `[Service]\nUser=a\n${'[Path]\nPathChanged=/tmp/x\n'.repeat(20_000)}`,
  };
  assert.ok(CASES.continued.length > 5_000_000);
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromSystemd(text, { budget: 200_000 }, { name: 'x.service' }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  // Under the default budget each still ends, within the same second.
  for (const text of Object.values(CASES)) assert.ok(validate(underBudget(1000, () => fromSystemd(text)).doc).ok);
});
