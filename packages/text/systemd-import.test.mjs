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

test('every secret shape an Exec line can carry is hidden, whole values only, and plain flags stay', () => {
  const text = [
    '[Service]',
    "ExecStart=/usr/bin/app --api-token t1-s3c --db-password=t2-s3c --client-secret 't3 s3c' --pass t4-s3c --no-password run --api_key t5-s3c --secret-key t6-s3c --aws-secret-access-key t7-s3c --access-key t8-s3c --passphrase t9-s3c",
    'ExecStartPre=/usr/bin/app --password -t10-s3c "--password" "t11-s3c" --token "ab\\"t12-s3c rest" --password-file /etc/pw --pass-through x --bypass /y',
    "ExecStartPost=/usr/bin/curl -udeploy:t13-s3c -u 'deploy:t14-s3c' -b 'sid=t15-s3c' --cookie sid=t16-s3c -H \"Authorization: Bearer t17-s3c\" -H 'Authorization: Basic t18-s3c' -H cookie:t19-s3c keep https://h",
    "ExecReload=/usr/bin/env DB_PASS=t20-s3c AUTH=t21-s3c MYSQL_PWD=t22-s3c /bin/sh -c '/usr/bin/app --token t23-s3c'",
    "ExecStop=/usr/bin/mysql -pt24-s3c -p'my t25-s3c' -h db",
    'ExecStopPost=/bin/mkdir -pv /run/app && cp -pr a b && ssh -p2222 h && ssh -p 2222 h && docker run -p8080:80 -u 1000:1000 img',
    'SetCredential=db-password:t26-s3c',
    '',
    '[Mount]',
    'Options=rw,password=t27-s3c,uid=0',
    '',
    '[Socket]',
    'ExecStartPre=/usr/bin/prep --access-token t28-s3c',
  ].join('\n');
  const json = JSON.stringify(fromSystemd(text, undefined, { name: 'app.service' }).doc);
  for (let i = 1; i <= 28; i++) assert.ok(!json.includes(`t${i}-s3c`), `t${i}-s3c`);
  for (const kept of ['--no-password run', '--password-file /etc/pw', '--pass-through x', '--bypass /y', 'keep https://h', 'mkdir -pv /run/app && cp -pr a b && ssh -p2222 h && ssh -p 2222 h && docker run -p8080:80 -u 1000:1000 img', 'rw,password=(hidden),uid=0', 'db-password:(hidden)', 'Authorization: Bearer (hidden)'])
    assert.ok(json.includes(kept), kept);
});

test('single-dash flags with =, login and env flags, npm, git, redis, openssl, ssh-keygen, htpasswd and smbclient secrets, connection strings and a --dsn are hidden', () => {
  const lines = [
    '/usr/bin/vault -token=Q1x -address=https://v', '/usr/bin/consul agent -token=Q2x -encrypt=Q3x', '/usr/bin/app -api-key=Q4x -secret=Q5x -password=Q6x',
    '/usr/bin/docker login -p Q7x -u me', "/bin/sh -c 'mkdir -p /x; app -p Q9x'", '/usr/bin/docker run --env=API_KEY=Q10x -eDB_PASSWORD=Q11x -e TOKEN=Q12x img',
    '/usr/bin/npm config set //registry.npmjs.org/:_authToken Q13x', '/usr/bin/npm --//registry.npmjs.org/:_authToken=Q14x i', '/usr/bin/git -c http.extraheader="AUTHORIZATION: bearer Q15x" clone x',
    '/usr/bin/redis-server --requirepass Q16x --masterauth Q17x', '/usr/bin/openssl enc -k Q18x -pass pass:Q19x', '/usr/bin/ssh-keygen -N Q20x -f k', '/usr/bin/htpasswd -b /etc/pw user Q21x',
    '/usr/bin/smbclient -U user%Q22x //h/s', '/usr/bin/app --github-pat Q23x', '/usr/bin/psql "host=h user=u password=Q24x dbname=d"', '/usr/bin/app "Server=h;User Id=u;Password=Q25x;"', '/usr/bin/app --dsn u:Q26x@tcp(h:3306)/db',
  ];
  const json = JSON.stringify(fromSystemd(`[Service]\n${lines.map((l) => `ExecStart=${l}`).join('\n')}\n`, undefined, { name: 'app.service' }).doc);
  for (let i = 1; i <= 26; i++) if (i !== 8) assert.ok(!json.includes(`Q${i}x`), `Q${i}x`);
  assert.match(json, /-p (\(hidden\)) -u me/);
});

test('a secret pair inside a longer word, a flag value or a query, and aws or git config settings are hidden; a long Key= line parses in linear time', () => {
  const lines = [
    '/bin/mount -o username=u,password=R1x //h/s /mnt', '/usr/bin/sshfs -o allow_other,password=R2x h:/ /m', '/usr/bin/curl "https://h/v1?api_key=R3x&x=1" "https://h/?token=R4x"',
    '/usr/bin/kubectl create secret generic s --from-literal=password=R5x', '/usr/bin/helm upgrade x --set=db.password=R6x --set db.token=R7x', '/usr/bin/app --config=a,token=R8x -opassword=R9x',
    '/usr/bin/aws configure set aws_secret_access_key R10x', '/usr/bin/git config user.password R11x',
  ];
  const json = JSON.stringify(fromSystemd(`[Service]\n${lines.map((l) => `ExecStart=${l}`).join('\n')}\n`, undefined, { name: 'app.service' }).doc);
  for (let i = 1; i <= 11; i++) assert.ok(!json.includes(`R${i}x`), `R${i}x`);
  assert.match(json, /username=u,password=\(hidden\)/);
  underBudget(100, () => fromSystemd(`[Service]\nExecStart=${' '.repeat(1 << 20)}\rx\n`, { budget: 64 << 20 }, { name: 'app.service' }));
});

test('every word is scrubbed last: a URL password or JWT after any flag or -D, auth and session names, a plain -P and a glued && command', () => {
  const jwt = (s) => `eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.${s}`;
  const lines = [
    '/usr/bin/app --proxy=http://u:S1x@h --db=postgres://u:S2x@h --registry=https://u:S3x@r', '/usr/bin/docker run --env=DATABASE_URL=postgres://u:S4x@h -eDATABASE_URL=postgres://u:S5x@h img',
    '/usr/bin/curl -xhttp://u:S6x@h https://x', `/usr/bin/java -Dspring.datasource.url=jdbc:postgresql://u:S7x@h -Dhttp.proxy=http://u:S8x@h -Dapp.jwt=${jwt('S9xsig')} -jar a`,
    `/usr/bin/app --assertion=${jwt('S10xsig')}`, '/usr/bin/app -P S14x', '/bin/mkdir -p /x &&/usr/bin/app -p S15x',
  ];
  const text = `[Service]\n${lines.map((l) => `ExecStart=${l}`).join('\n')}\nEnvironment="PROXY_AUTHORIZATION=Basic S11x" PHPSESSID=S12x BASICAUTH=u:S13x AUTHOR=ada\nExecReload=/usr/bin/grep -P x f && xargs -P 4 cmd && wget -P /dir u\n`;
  const json = JSON.stringify(fromSystemd(text, undefined, { name: 'app.service' }).doc);
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]) assert.ok(!json.includes(`S${n}x`), `S${n}x`);
  for (const kept of ['grep -P x f && xargs -P 4 cmd && wget -P /dir u', '`ada`']) assert.ok(json.includes(kept.replace(/`/g, '')), kept);
});

test('a URL password holding # ? , or /, a token as the URL user with a later @ in the path, a JWT after -, and SID names are hidden', () => {
  const jwt = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.T7xsig';
  const text = `[Unit]\nDocumentation=https://u:T4x#x@h/d\n\n[Service]\nExecStart=/usr/bin/app --db https://u:T1x#x@h/db --db=redis://:T2x?x@h -${jwt} https://u:pa/T10x@h\nExecStartPre=/usr/bin/go get https://ghp_T9x@github.com/org/mod@main https://h/x@y\nEnvironment=REDIS_URL=redis://:T3x#x@h GSID=T8x\n\n[Socket]\nListenStream=https://u:T5x,y@h\n`;
  const json = JSON.stringify(fromSystemd(text, undefined, { name: 'app.service' }).doc);
  for (const n of [1, 2, 3, 4, 5, 7, 8, 9, 10]) assert.ok(!json.includes(`T${n}x`), `T${n}x`);
  assert.ok(json.includes('github.com/org/mod@main') && json.includes('https://h/x@y'));
});

test('a -p after an interpreter or program belongs to that program, a quoted Environment value is one value, and camelCase secret flags are hidden', () => {
  const text = `[Service]\nExecStart=/usr/bin/java -jar /opt/a.jar -p U1x\nExecStartPre=/usr/bin/python3 /opt/bot.py -p U2x\nExecStartPost=/usr/bin/docker run img app -p U3x\nEnvironment=DB_PASSWORD="U4x U5x" OPTS="--token U6x" TOKEN='a U7x'\nExecReload=/usr/bin/app --accessToken U10x --apiToken U11x --clientSecret U12x\nExecStop=/bin/mkdir -pv /run/app && ssh -p 2222 h && docker run -p 8080:80 img && nginx -p /etc/nginx\n\n[Socket]\nEnvironment=DB_PASSWORD="U8x U9x"\n`;
  const json = JSON.stringify(fromSystemd(text, undefined, { name: 'app.service' }).doc);
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) assert.ok(!json.includes(`U${n}x`), `U${n}x`);
  assert.ok(json.includes('mkdir -pv /run/app && ssh -p 2222 h && docker run -p 8080:80 img && nginx -p /etc/nginx'));
});

test('every URL of a list joined by , or | has its user and password hidden', () => {
  const text = '[Unit]\nDocumentation=https://u:V1x@h1,https://u:V2x@h2\n\n[Service]\nExecStart=/usr/bin/app http://u:V3x@h1,http://u:V4x@h2 --peers=https://h/x,https://u:V5x@h|https://u:V6x@h\nEnvironment=GOPROXY=https://u:V7x@p1,https://u:V8x@p2,direct\n\n[Socket]\nListenStream=https://u:V9x@h1,https://u:V10x@h2\n';
  const json = JSON.stringify(fromSystemd(text, undefined, { name: 'app.service' }).doc);
  for (let n = 1; n <= 10; n++) assert.ok(!json.includes(`V${n}x`), `V${n}x`);
  underBudget(100, () => fromSystemd(`[Service]\nExecStart=/usr/bin/app ${'https://u:p/x,'.repeat(70_000)}\n`, { budget: 64 << 20 }, { name: 'app.service' }));
});

test('a 1 MB Exec line or Environment value of each hostile shape reads in linear time, under 100 ms', () => {
  const MB = 1 << 20;
  const fill = (unit) => unit.repeat(Math.ceil(MB / unit.length)).slice(0, MB);
  // The shapes the adversarial reviews timed: JWT starts, secret words, URL and quote runs, and long runs after a flag.
  const values = ['eyJ-', 'eyJa.', '.eyJ', 'token', '--x-', 'a-', '=', '"', "'", '\\', 'key=', 'a=1;', 'a.a.', '//', 'u:p@', '-p', 'a://'].map(fill);
  values.push(`-u ${' '.repeat(MB)}x`, `--token ${' '.repeat(MB)}x`, `-H Authorization:${' '.repeat(MB)}x`, `; sh -${'c'.repeat(MB)}1`, `-${'a'.repeat(MB)}=x`, `--dsn ${':@'.repeat(MB / 2)}`);
  for (const value of values) {
    underBudget(100, () => fromSystemd(`[Service]\nExecStart=/usr/bin/app ${value}x\n`, { budget: 64 * MB }, { name: 'app.service' }));
    underBudget(100, () => fromSystemd(`[Service]\nEnvironment="X=${value.replace(/"/g, "'")}x"\n`, { budget: 64 * MB }, { name: 'app.service' }));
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

test('a command over the URL budget keeps its old masks without disabling the next command', () => {
  const prefix = 'ExecStart=curl https://h?sig=x --token ';
  const tail = ' ' + 'x'.repeat(2_000_001);
  const next = 'ExecStop=curl https://h?sig=';
  const { doc, notices } = fromSystemd('[Service]\n' + prefix + 'abc' + tail + '\n' + next + 'y');
  assert.ok(doc?.blocks.at(-1).value === prefix.replace('sig=x', 'sig=(hidden)') + '(hidden)' + tail + '\n' + next + '(hidden)');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].code, HIDDEN);
  assert.match(notices[0].fix, /^2 values /);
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
  for (const [name, text] of Object.entries(CASES)) {
    const result = underBudget(1000, () => fromSystemd(text));
    assert.ok(validate(result.doc).ok, name);
    if (name === 'continued') {
      const expected = 'ExecStart=' + ('x'.repeat(100) + ' ').repeat(50_000) + 'end';
      assert.ok(result.doc.blocks.at(-1).value === expected, 'keep the full joined command');
      assert.deepEqual(result.notices, []);
    }
  }
});
