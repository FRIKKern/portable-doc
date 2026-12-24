// SPDX-License-Identifier: Apache-2.0
// A security.txt (RFC 9116) as a vulnerability disclosure doc, read as text: no link is fetched and an OpenPGP signature is noted, never verified. Its own ending, securitytxt (a security.txt through convert --from securitytxt; .txt is plain text's). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromSecurityTxt, looksLikeSecurityTxt } from '../securitytxt-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 268,
  id: 'securitytxt',
  name: 'security.txt (RFC 9116)',
  ends: ['securitytxt'],
  root: (text) => looksLikeSecurityTxt(text),
  browser: true,
  read: hidesKeys((text, { limits, now } = {}) => fromSecurityTxt(text, limits, typeof now === 'number' ? { now } : {})),
  help: `A security.txt (RFC 9116; a .securitytxt, or a security.txt with convert --from securitytxt) imports as a
vulnerability disclosure doc titled "Security contact" and its Canonical host, read as text: no link is fetched
and an OpenPGP cleartext signature is stripped and noted, never verified. Contacts as a list of mailto:, tel: and
https: links; a facts table of Expires as written with "expired" or "valid until" against the import's clock,
Preferred-Languages, Canonical and signed yes or no; Encryption, Policy, Acknowledgments, Hiring and CSAF as link
lists; unknown fields as a table with a notice per name. A missing Contact or Expires, or an Expires over a year
ahead, gives a notice. Passwords, tokens and keys show as (hidden) where a name, an address or their shape tells
them.`,
  sample: 'Contact: mailto:security@example.com\nContact: https://example.com/report\nExpires: 2030-01-01T00:00:00Z\nPreferred-Languages: en, nb\nCanonical: https://example.com/.well-known/security.txt\nPolicy: https://example.com/disclosure\n',
};
