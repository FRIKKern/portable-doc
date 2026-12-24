// SPDX-License-Identifier: Apache-2.0
// A Netlify or Cloudflare Pages _redirects file, read as text: no address is requested and nothing is deployed. No other format ends in .redirects, so it needs no root rule. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { hidesKeys } from '../hides-keys.js';
import { fromRedirects } from '../redirects-import.js';

export const format = {
  order: 486,
  id: 'redirects',
  name: '_redirects file',
  ends: ['redirects'],
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromRedirects(text, limits, { title: (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined })),
  help: `A Netlify or Cloudflare Pages _redirects file (.redirects, or a file named _redirects with --from redirects)
imports as a redirects doc titled by its file name: a line saying rules apply top to bottom and the first match
wins, then a table in file order of each rule's source (* splats, :placeholders and query matches such as id=:id),
destination (an external address as a link), status in words ("301 permanent redirect", "200 rewrite (URL stays)";
301 when none is given), forced (!), conditions (Country, Language, Role, Cookie) and a note: the # lines right
above it and how the splat and placeholders are used. A rule shadowed by an earlier one with the same source and
no conditions, and a status Netlify does not accept, get a notice. A cookie's value and an address's user show as
(hidden). Passwords, tokens and keys show as (hidden) where a name, an address or their shape tells them. No
address is requested.`,
  sample: '# Old blog posts moved.\n/blog/*  /news/:splat  301\n/store id=:id  /products/:id  302!\n/app/*  /index.html  200\n/docs  https://docs.example.com/  301\n',
};
