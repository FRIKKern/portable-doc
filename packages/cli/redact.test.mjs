// SPDX-License-Identifier: Apache-2.0
// portable-doc redact: each finding named by kind and path and never shown, -o writes the doc with
// [redacted ...] in place and the private section and links to it gone, --check exits 1, redact.allow
// keeps a string, and a 4 MB run is scanned in linear time. Synthetic docs and keys.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_VALUE_DEPTH, validate, walkDepth } from '@portable-doc/validate';
import { RedactRefused, redactDoc } from './commands/redact.js';
import { main } from './index.js';

const tooDeep = (e) => e instanceof RedactRefused && e.code === 'too_deep';
const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const EMAIL = 'ana@harbour.example';
const PHONE = '+47 912 34 567';
const KEY = ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join('');
const HEX = '0123456789abcdef'.repeat(2);
const DOC = {
  title: 'Harbour office',
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour office' },
    { type: 'paragraph', content: [t(`Mail ${EMAIL} or call `), t(PHONE, ['bold']), t('. See '), t('the staff notes', [{ type: 'link', href: '#staff' }]), t('.')] },
    { type: 'code', lang: 'sh', code: `export AWS_KEY=${KEY}\ncurl -H "token: ${HEX}" https://example.com/` },
    { type: 'paragraph', content: [t('Build status is on '), { type: 'link', href: 'http://build.internal/status', children: [t('the build board')] }, t('.')] },
    { id: 'staff', type: 'section', role: 'private', blocks: [{ type: 'paragraph', text: 'Staff only: the gate code.' }] },
  ],
};
const SECRETS = [EMAIL, PHONE, KEY, HEX, 'build.internal', 'gate code'];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-redact-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
fs.mkdirSync(path.join(tmp, '.git'));
const FILE = path.join(tmp, 'office.json');
fs.writeFileSync(FILE, JSON.stringify(DOC));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(['redact', ...args], io);
  return r;
}

test('redact names each finding by kind and path, never the text found', async () => {
  const r = await call([FILE, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout).map(({ path: at, kind }) => `${at} ${kind}`);
  assert.deepEqual(rows, [
    '/blocks/1/content/0/value email',
    '/blocks/1/content/1/value phone',
    '/blocks/2/code secret',
    '/blocks/2/code secret',
    '/blocks/3/content/1/href host',
    '/blocks/4 private',
  ]);
  const text = await call([FILE]);
  assert.match(text.stdout, /office\.json: \/blocks\/1\/content\/0\/value: email \(19 characters\)/);
  for (const secret of SECRETS) assert.ok(!r.stdout.includes(secret) && !text.stdout.includes(secret), `${secret} is printed`);
});

test('-o writes the doc with [redacted ...] in place, marks kept, the private section and links to it gone', async () => {
  const out = path.join(tmp, 'public', 'office.json');
  assert.equal((await call([FILE, '-o', out])).status, 0);
  const written = fs.readFileSync(out, 'utf8');
  for (const secret of SECRETS) assert.ok(!written.includes(secret), `${secret} is written`);
  const doc = JSON.parse(written);
  assert.deepEqual(doc.blocks[1].content.slice(0, 2), [t('Mail [redacted email] or call '), t('[redacted phone]', ['bold'])]);
  assert.deepEqual(doc.blocks[1].content[3], t('the staff notes', []), 'the link to the private section is plain words');
  assert.equal(doc.blocks[2].code, 'export AWS_KEY=[redacted secret]\ncurl -H "token: [redacted secret]" https://example.com/');
  assert.deepEqual(doc.blocks[3].content, [t('Build status is on '), t('the build board'), t('.')]);
  assert.equal(doc.blocks.length, 4);
  assert.deepEqual(JSON.parse(fs.readFileSync(FILE, 'utf8')), DOC, 'the input is left as it is');
});

test('--check exits 1 when anything would be redacted and writes nothing; --keep skips a kind', async () => {
  assert.equal((await call([FILE, '--check'])).status, 1);
  const clean = path.join(tmp, 'clean.json');
  fs.writeFileSync(clean, JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Tide tables at https://example.com/tides, call the office.' }] }));
  assert.equal((await call([clean, '--check'])).status, 0);
  const kept = JSON.parse((await call([FILE, '--json', '--keep', 'private,secret,host'])).stdout);
  assert.deepEqual(kept.map((f) => f.kind), ['email', 'phone']);
  assert.equal((await call([FILE, '--keep', 'names'])).status, 2);
});

test('portable-doc.json redact.allow keeps an address', async () => {
  const dir = path.join(tmp, 'allowed');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ redact: { allow: [EMAIL] } }));
  fs.writeFileSync(path.join(dir, 'office.json'), JSON.stringify(DOC));
  const rows = JSON.parse((await call([dir, '--json'])).stdout);
  assert.ok(!rows.some((f) => f.kind === 'email'));
  assert.equal(rows.length, 5);
});

test('a doc nested past the depth limit is refused, not passed or written with its deep text kept', async () => {
  let deep = { note: `write to ${EMAIL}` };
  for (let i = 0; i < 1001; i++) deep = { inner: deep };
  const file = path.join(tmp, 'deep.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hello.', meta: deep }] }));
  const checked = await call([file, '--check']);
  assert.equal(checked.status, 2);
  assert.match(checked.stderr, /deep\.json: nested deeper than 1000 levels/);
  const out = path.join(tmp, 'deep-out.json');
  assert.equal((await call([file, '-o', out])).status, 2);
  assert.ok(!fs.existsSync(out), 'nothing is written');
});

// A doc whose root object holds `wrap` around the email `levels` times, nested in `shape` (object, array or marks).
function nested(shape, levels) {
  let v = shape === 'array' ? [`write to ${EMAIL}`] : { note: `write to ${EMAIL}` };
  for (let i = 0; i < levels; i++) v = shape === 'array' ? [v] : shape === 'marks' ? { type: 'note', marks: [v] } : { inner: v };
  return { blocks: [{ type: 'paragraph', text: 'Hello.', meta: v }] };
}

test('redactDoc fails closed past MAX_VALUE_DEPTH in every container, and walks a doc at exactly the limit', () => {
  for (const shape of ['object', 'array', 'marks']) {
    let levels = 0;
    while (walkDepth(nested(shape, levels + 1)) <= MAX_VALUE_DEPTH) levels++;
    const at = redactDoc(nested(shape, levels));
    assert.ok(!JSON.stringify(at.doc).includes(EMAIL), `${shape}: the email at the limit is redacted`);
    assert.equal(at.findings.length, 1, shape);
    assert.throws(() => redactDoc(nested(shape, levels + 1)), tooDeep, shape);
  }
  let deep = { type: 'paragraph', role: 'private', text: 'gate code' };
  for (let i = 0; i < 1001; i++) deep = [deep];
  assert.throws(() => redactDoc({ blocks: [deep] }), tooDeep, 'a private block past the limit');
  const cycle = { blocks: [] };
  cycle.blocks.push(cycle);
  assert.throws(() => redactDoc(cycle), tooDeep, 'a cycle');
  const notJson = (e) => e instanceof RedactRefused && e.code === 'bad_argument';
  assert.throws(() => redactDoc({ blocks: [{ type: 'paragraph', meta: new Map([['to', EMAIL]]) }] }), notJson, 'a Map');
});

// Depth is a reason of its own, too_deep as validate, Barkpark and the MCP argument check give it; too_large is for size.
test("redact refuses Barkpark's value-depth case past the limit with validate's too_deep, and redacts the one at it", () => {
  const golden = JSON.parse(fs.readFileSync(new URL('../../goldens/limits/value-too-deep.json', import.meta.url), 'utf8'));
  assert.equal(golden.maxValueDepth, MAX_VALUE_DEPTH);
  const past = golden.cases.filter((c) => c.expect.length);
  const at = golden.cases.filter((c) => !c.expect.length);
  assert.ok(past.length > 0 && at.length > 0, 'the golden holds a case past the limit and one at it');
  for (const c of past) {
    assert.deepEqual([...new Set(validate(c.doc).errors.map((e) => e.code))], ['too_deep'], c.name);
    assert.throws(() => redactDoc(c.doc), (e) => tooDeep(e) && e.code !== 'too_large', c.name);
  }
  for (const c of at) {
    assert.deepEqual(validate(c.doc), { ok: true }, c.name);
    assert.deepEqual(redactDoc(c.doc), { doc: c.doc, findings: [] }, c.name);
  }
});

test("the CLI refuses the golden past the limit by exit 2 and writes nothing, and redacts the one at it", async () => {
  const golden = JSON.parse(fs.readFileSync(new URL('../../goldens/limits/value-too-deep.json', import.meta.url), 'utf8'));
  for (const c of golden.cases) {
    const file = path.join(tmp, 'golden-depth.json');
    const out = path.join(tmp, 'golden-depth-out.json');
    fs.rmSync(out, { force: true });
    fs.writeFileSync(file, JSON.stringify(c.doc));
    const r = await call([file, '-o', out]);
    if (c.expect.length) {
      assert.equal(r.status, 2, c.name);
      assert.match(r.stderr, /golden-depth\.json: nested deeper than 1000 levels/, c.name);
      assert.ok(!fs.existsSync(out), `${c.name}: nothing is written`);
    } else {
      assert.equal(r.status, 0, `${c.name}: ${r.stderr}`);
      assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), c.doc, c.name);
    }
  }
});

test('keys, mark attributes, a link outside an array, a private block held by a key and long tokens are all redacted', () => {
  const GHP = `ghp_${'a1B2'.repeat(80)}`;
  const JWT = `eyJ${'a'.repeat(2000)}.eyJ${'b'.repeat(10)}.${'c'.repeat(10)}`;
  const doc = {
    blocks: [
      { type: 'paragraph', meta: { [EMAIL]: 'owner', [`${EMAIL} `]: 'other' } },
      { type: 'paragraph', content: [t('notes', [{ type: 'comment', attrs: { by: EMAIL } }, { type: 'link', href: 'https://example.com/', title: PHONE }])] },
      { type: 'paragraph', content: { type: 'link', href: 'http://build.internal/', children: [t('board')] } },
      { type: 'figure', caption: { type: 'paragraph', role: 'private', text: 'gate code' } },
      { type: 'paragraph', text: `token ${GHP} and ${JWT}.` },
    ],
  };
  const out = JSON.stringify(redactDoc(doc).doc);
  for (const secret of [EMAIL, PHONE, 'build.internal', 'gate code', 'a1B2', 'aaaaaaaa', 'eyJ']) assert.ok(!out.includes(secret), `${secret.slice(0, 20)} is kept`);
});

test('a token that overlaps an email, values under shape keys and a private mark are taken out too', () => {
  const GHP = `ghp_${'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'}`;
  const RAND = 'Zq8xW3vB7nM2kL9pR4tY6uI1oP5aS0dF3gH8jK2lQ7wE4rT9yU6iO1pA5sD0fGh';
  const doc = {
    blocks: [
      { type: 'paragraph', text: `mail ops@corp.io.${GHP}` },
      { type: 'code', code: `a@b.cc/${RAND}` },
      { type: 'paragraph', meta: { lang: { note: EMAIL }, type: [GHP] } },
      { type: 'paragraph', content: [t('hi', [{ type: 'note', role: 'private', text: 'gate code' }])] },
    ],
  };
  const { doc: out, findings } = redactDoc(doc);
  const text = JSON.stringify(out);
  for (const secret of ['A1b2C3d4', RAND.slice(10, 30), EMAIL, 'gate code']) assert.ok(!text.includes(secret), `${secret} is kept`);
  assert.ok(findings.some((f) => f.kind === 'private' && f.path === '/blocks/3/content/0/marks/0'));
});

test('the MCP depth limit and redact agree: the CLI refuses what checkDoc refuses', async () => {
  const file = path.join(tmp, 'deep-array.json');
  fs.writeFileSync(file, JSON.stringify(nested('array', 1001)));
  assert.equal((await call([file, '--check'])).status, 2);
  assert.equal((await call([file, '-o', path.join(tmp, 'deep-array-out.json')])).status, 2);
  assert.ok(!fs.existsSync(path.join(tmp, 'deep-array-out.json')));
});

test('shape keys are read too: an email or token in id, lang or type is taken out and found by --check', async () => {
  const GHP = `ghp_${'A1b2C3d4E5f6G7h8I9j0'.repeat(2)}`;
  const doc = { blocks: [{ type: 'heading', level: 2, id: EMAIL, text: 'x' }, { type: 'code', lang: GHP, code: 'x' }, { type: GHP, content: [t('hi')] }] };
  const { doc: out, findings } = redactDoc(doc);
  const text = JSON.stringify(out);
  assert.ok(!text.includes(EMAIL) && !text.includes('A1b2C3d4'), text);
  assert.deepEqual(findings.map((f) => f.path), ['/blocks/0/id', '/blocks/1/lang', '/blocks/2/type']);
  const file = path.join(tmp, 'shape.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  assert.equal((await call([file, '--check'])).status, 1);
});

test('a private key block is taken out whole: PGP blocks, and a key with no END line to the end of its string', () => {
  const pgp = '-----BEGIN PGP PRIVATE KEY BLOCK-----\nlQOYBGXyz0123456789\n-----END PGP PRIVATE KEY BLOCK-----';
  const open = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA0123456789abcdef';
  const out = JSON.stringify(redactDoc({ blocks: [{ type: 'paragraph', text: `key ${pgp} end` }, { type: 'paragraph', text: open }] }).doc);
  for (const kept of ['lQOYBGXyz', 'MIIEowIBAAKCAQEA', 'PRIVATE KEY']) assert.ok(!out.includes(kept), `${kept} is kept`);
  assert.ok(out.includes(' end'), 'the text after the END line stays');
});

test('a doc that is itself private is refused, unless private is kept', () => {
  const doc = { type: 'doc', role: 'private', blocks: [{ type: 'paragraph', text: 'gate code' }] };
  assert.throws(() => redactDoc(doc), (e) => e instanceof RedactRefused && e.code === 'bad_argument');
  assert.ok(JSON.stringify(redactDoc(doc, { keep: ['private'] }).doc).includes('gate code'));
});

test('a folder with one doc refused writes none of its docs', async () => {
  const dir = path.join(tmp, 'mixed');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ blocks: [{ type: 'paragraph', text: `mail ${EMAIL}` }] }));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(nested('object', 1001)));
  const out = path.join(tmp, 'mixed-out');
  const r = await call([dir, '-o', out]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /nothing written/);
  assert.ok(!fs.existsSync(path.join(out, 'a.json')) && !fs.existsSync(path.join(out, 'b.json')), 'nothing is written');
});

test("a URL's password is a secret, found by the importers' masker; one shown hidden already is left", () => {
  const pass = ['s3c', 'ret!', 'x'].join('');
  const doc = { blocks: [{ type: 'paragraph', text: `DSN postgres://app:${pass}@localhost:5432/db, then redis://app:(hidden)@localhost/0` }] };
  const { doc: out, findings } = redactDoc(doc);
  assert.equal(out.blocks[0].text, 'DSN postgres://app:[redacted secret]@localhost:5432/db, then redis://app:(hidden)@localhost/0');
  assert.deepEqual(findings, [{ path: '/blocks/0/text', kind: 'secret', length: pass.length }]);
});

test('a 4 MB run is scanned in linear time', () => {
  const MB = 1024 * 1024;
  const runs = ['a'.repeat(MB), `${'a.'.repeat(MB / 4)}@${'b-'.repeat(MB / 4)}`, '+1 '.repeat(MB / 3), `eyJ${'a'.repeat(MB)}`, 'http://'.repeat(MB / 7)];
  const text = runs.join(' ');
  assert.ok(text.length >= 4 * MB);
  assert.throws(() => redactDoc({ blocks: [{ text }] }), e => e instanceof RedactRefused && e.code === 'bad_argument');
  const doc = { blocks: runs.flatMap(value => [{ type: 'paragraph', text: value }, { type: 'code', code: value }]) };
  const { findings } = underBudget(3000, () => redactDoc(doc));
  assert.ok(Array.isArray(findings));
});

test('URL masking exhaustion refuses before any output file is created', async () => {
  const file = path.join(tmp, 'nested-url.json');
  const out = path.join(tmp, 'nested-url-out.json');
  for (const text of ['https://h?next='.repeat(33) + 'x']) {
    fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'paragraph', text }] }));
    const result = await call([file, '-o', out]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /URL masking could not finish/);
    assert.ok(!result.stderr.includes('https:') && !fs.existsSync(out));
  }
});

test('ambiguous or unfinished Markdown writes the legacy document', async () => {
  const rows = [
    ['<https://h/[x](?token=a>', '<https://h/[x](?token=[redacted secret]>'],
    ['a \\[x\\](https://h?token=abc b <!-- [x]( -->', 'a \\[x\\](https://h?token=[redacted secret] b <!-- [x]( -->'],
    ['[x](https://h?token=x%29', '[x](https://h?token=[redacted secret]'],
    ...[
      '[x](https://h#token=x',
      '[x]: https://h/' + '('.repeat(33) + 'x' + ')'.repeat(33) + '#token=x',
      '[x](https://h/' + '('.repeat(33) + 'x' + ')'.repeat(33) + '#token=x)',
      '{"ok":1} [x](https://h?%74oken=x',
      '[x](https://h?%74oken=x [docs](/guide)',
      '[x](https://h?%74oken=x\n',
      '[x](https://h#token=x\n',
      'intro\n\n[x](https://h#token=x',
      '[x](https://h#token=x <template>',
      '[docs](/guide) `[x](https://h?%74oken=x`',
      '[docs](https://h/a(bd#token=x) tail',
      '[docs](https://h "https://h#token=x) tail',
      '[x](https://h/' + '('.repeat(33) + 'x' + ')'.repeat(33) + '#token=x)\n',
    ].map(text => [text, text]),
  ];
  assert.equal(rows.length, 16);
  for (const [i, [text, expected]] of rows.entries()) {
    const file = path.join(tmp, 'legacy-in.json');
    const out = path.join(tmp, 'legacy-' + i + '.json');
    fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'paragraph', text }] }));
    const result = await call([file, '-o', out]);
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).blocks[0].text, expected);
  }
});
