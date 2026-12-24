// SPDX-License-Identifier: Apache-2.0
// A CODEOWNERS file (GitHub or GitLab) as an ownership doc. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCodeowners } from '../codeowners-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 266,
  id: 'codeowners',
  name: 'CODEOWNERS file',
  ends: ['codeowners'],
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromCodeowners(text, limits, { title: (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined })),
  help: `A CODEOWNERS file (GitHub or GitLab; .codeowners, or a file named CODEOWNERS with --from codeowners) imports as an
ownership doc titled by its file name: one line saying the last matching pattern wins, then a table of each path
pattern (escaped spaces kept), its owners (@user, @org/team or an email) and its note (the # lines right above it)
in file order; a pattern with no owners is shown as "no owner (unowned)". Each GitLab [Section] is a heading,
marked optional (^) and with its approvals ([N]); its default owners stand for rules with none. An Owners table
lists each owner with the patterns they own. Passwords, tokens and keys show as (hidden) where a name, an address
or their shape tells them. No host is contacted and no owner is looked up.`,
  sample: '# Everything else.\n* @acme/core\n\n# Docs belong to the writers.\ndocs/ @acme/writers docs@example.com\n/build/generated\\ files/\n\n^[Design][2] @acme/design\n*.svg\n',
};
