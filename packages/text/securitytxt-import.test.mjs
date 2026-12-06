// SPDX-License-Identifier: Apache-2.0
// fromSecurityTxt reads a security.txt (RFC 9116, securitytxt-import.js): contacts, facts with Expires checked
// against a fixed clock and the signature noted, link lists, unknown fields with a notice per name, the
// required-field notices, { } < > kept as text, and hostile files cut by the one work meter in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { ARMOUR, EXPIRES, MISSING, UNKNOWN, fromSecurityTxt } from './securitytxt-import.js';
import { format } from './formats/securitytxt.js';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const short = (b) => (b.type === 'heading' ? `# ${words(b.content)}` : b.type === 'table' ? b.rows.map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => i.content.map((n) => (n.type === 'link' ? `<${n.href}>` : n.value)).join('')) : words(b.content));
const CUT = "The rest of this file was not read: the import's work budget ran out.";

const SIGNED = `-----BEGIN PGP SIGNED MESSAGE-----
Hash: SHA256

# Our disclosure policy
Contact: mailto:security@example.com
contact: tel:+1-201-555-0123
Contact: https://example.com/security/report
Contact: javascript:alert(1)
Expires: 2027-06-30T23:59:59Z
Encryption: https://example.com/pgp-key.txt
Encryption: openpgp4fpr:5f2de5521c63a801ab59ccb603d49de44b29100f
Policy: https://example.com/disclosure
Acknowledgments: https://example.com/hall-of-fame
Hiring: https://example.com/jobs
CSAF: https://example.com/.well-known/csaf/provider-metadata.json
Preferred-Languages: en, nb
Canonical: https://example.com/.well-known/security.txt
- -----not a real armour line
-----BEGIN PGP SIGNATURE-----

iQIzBAEBCAAdFiEE
-----END PGP SIGNATURE-----
`;

test('a signed security.txt imports to its contacts, facts with signed yes and its link lists', () => {
  const { doc, notices } = fromSecurityTxt(SIGNED, undefined, { now: NOW });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Security contact for example.com');
  assert.deepEqual(notices.map((n) => n.code), ['securitytxt_syntax']);
  assert.deepEqual(doc.blocks.map(short), [
    '# Contacts', ['<mailto:security@example.com>', '<tel:+1-201-555-0123>', '<https://example.com/security/report>', 'javascript:alert(1)'],
    '# Facts', ['Expires | 2027-06-30T23:59:59Z', 'Status | valid until 2027-06-30', 'Preferred languages | en, nb', 'Canonical | https://example.com/.well-known/security.txt', 'Signed | yes (not verified)'],
    '# Encryption', ['<https://example.com/pgp-key.txt>', 'openpgp4fpr:5f2de5521c63a801ab59ccb603d49de44b29100f'],
    '# Policy', ['<https://example.com/disclosure>'],
    '# Acknowledgments', ['<https://example.com/hall-of-fame>'],
    '# Hiring', ['<https://example.com/jobs>'],
    '# CSAF', ['<https://example.com/.well-known/csaf/provider-metadata.json>'],
  ]);
  assert.ok(!JSON.stringify(doc).includes('iQIzBAEBCAAdFiEE'));
});

test('an unsigned file with no Expires, an expired one, a far one, unknown fields and an open armour each give their notice', () => {
  const bare = fromSecurityTxt('Contact: mailto:a@example.com\nX-Team: red\nx-team: blue\nBug-Bounty: yes\n', undefined, { now: NOW });
  assert.ok(validate(bare.doc).ok);
  assert.equal(bare.doc.title, 'Security contact');
  assert.deepEqual(bare.notices.map((n) => [n.code, n.line]), [[MISSING, 1], [UNKNOWN, 2], [UNKNOWN, 4]]);
  assert.match(bare.notices[0].fix, /Expires/);
  assert.deepEqual(bare.doc.blocks.map(short).slice(2), ['# Facts', ['Signed | no'], '# Other fields', ['X-Team | red', 'x-team | blue', 'Bug-Bounty | yes']]);
  const old = fromSecurityTxt('Contact: mailto:a@example.com\nExpires: 2026-01-01T00:00:00+01:00\n', undefined, { now: NOW });
  assert.deepEqual(old.notices, []);
  assert.deepEqual(short(old.doc.blocks[3]).slice(0, 2), ['Expires | 2026-01-01T00:00:00+01:00', 'Status | expired']);
  const far = fromSecurityTxt('Expires: 2030-01-01T00:00:00Z\n', undefined, { now: NOW });
  assert.deepEqual(far.notices.map((n) => n.code), [EXPIRES, MISSING]);
  assert.match(far.notices[1].fix, /Contact/);
  const open = fromSecurityTxt('-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA256\n\nContact: mailto:a@example.com\nExpires: 2027-01-01T00:00:00Z\n-----BEGIN PGP SIGNATURE-----\nabc\n', undefined, { now: NOW });
  assert.deepEqual(open.notices.map((n) => [n.code, n.line]), [[ARMOUR, 6]]);
});

test('{ } < > in the text stay text, and a .securitytxt is read by its own row', () => {
  const { doc } = fromSecurityTxt('Contact: <b>{x}</b>\nExpires: 2027-01-01T00:00:00Z\nPreferred-Languages: {{ lang }} <i>\nX-Note: <script>{z}</script>\n', undefined, { now: NOW });
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), ['# Contacts', ['<b>{x}</b>'], '# Facts', ['Expires | 2027-01-01T00:00:00Z', 'Status | valid until 2027-01-01', 'Preferred languages | {{ lang }} <i>', 'Signed | no'], '# Other fields', ['X-Note | <script>{z}</script>']]);
  assert.equal(formatOf('site.securitytxt', format.sample)?.id, 'securitytxt');
  const read = format.read(format.sample, { name: 'site.securitytxt', now: NOW });
  assert.deepEqual(read.notices.map((n) => n.code), [EXPIRES]);
  assert.ok(validate(read.doc).ok);
});

test('100,000 fields, a 5 MB value and a 1 MB unclosed signature armour end with the budget notice, each under 1 s', () => {
  const CASES = {
    fields: Array.from({ length: 100_000 }, (_, i) => `Contact: https://example.com/${i}\n`).join(''),
    value: `Contact: mailto:a@example.com\nX-Long: ${'y'.repeat(5_000_000)}\n`,
    armour: `-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA256\n\nContact: mailto:a@example.com\n-----BEGIN PGP SIGNATURE-----\n${'QUJD\n'.repeat(200_000)}`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromSecurityTxt(text, { budget: 500_000 }, { now: NOW }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), CUT, name);
  }
  for (const [name, text] of Object.entries(CASES)) assert.ok(validate(underBudget(1000, () => fromSecurityTxt(text, undefined, { now: NOW })).doc).ok, name);
});
