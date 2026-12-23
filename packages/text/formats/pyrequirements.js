// SPDX-License-Identifier: Apache-2.0
// A pip requirements or constraints file, read as text: pip is never run, no index is contacted and no -r or -c file is read. Its own ending, .in (a requirements.txt through convert --from pyrequirements); its root rule leaves other .in files (Makefile.in, MANIFEST.in) alone. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromPyRequirements, looksLikeRequirements } from '../pyrequirements-import.js';
import { hides } from '../hides-keys.js';

export const format = {
  order: 267,
  id: 'pyrequirements',
  name: 'pip requirements file',
  ends: ['in'],
  root: (text) => looksLikeRequirements(text),
  browser: true,
  read: hides((text, { name, limits } = {}) => fromPyRequirements(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined })),
  help: `A pip requirements or constraints file (requirements.in, or a requirements.txt with convert --from pyrequirements)
imports as a dependency doc titled by its file name, read as text: pip is never run, no index is contacted and no
-r or -c file is read. A run of whole-line # comments starts a section (its first line the heading); each section
a table of package, version spec, extras, marker, needed by (pip-tools "# via" comments) and note (a trailing
comment), in file order. -e and URL requirements keep their URL as text, with any user or password in it shown as
(hidden). Options as a list: -r and -c files named, --index-url and --extra-index-url by host only, other options
as written and --hash values counted, not listed. Passwords, tokens and keys show as (hidden) where a name, an
address or their shape tells them.`,
  sample: '# Web\ndjango[argon2]>=4.2,<5 # the site\n    # via -r base.in\nrequests==2.31.0 ; python_version >= "3.8"\n\n-r base.in\n--index-url https://pypi.org/simple\n',
};
