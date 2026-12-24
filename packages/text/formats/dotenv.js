// SPDX-License-Identifier: Apache-2.0
// A .env.example file (KEY=value lines and # comments) as a configuration reference. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromDotenv } from '../dotenv-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 265,
  id: 'dotenv',
  name: 'dotenv example file',
  ends: ['env'],
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromDotenv(text, limits, { name })),
  help: `A dotenv example file (.env.example, .env.sample or .env.template with convert --from dotenv, or a name.env)
imports as a configuration reference doc titled by the file name: KEY=value lines (export and quotes allowed), the
# lines right above a key as its description, a ### line as a section, each section a heading and a table of name,
example value, required (the word required in its comment, or an empty value) and description. Passwords, tokens
and keys, and most values of 20 or more characters of base64 or hex, show as (hidden), with one notice counting
the values. A real .env (.env, .env.local and the like) is refused with a notice, since it may hold secrets.
Nothing is expanded, exported or fetched.`,
  sample: '### Server\n# The port to listen on.\nexport PORT=8080\n# Where the database is (required).\nDATABASE_URL="postgres://localhost/app"\n\n### Payments\nSTRIPE_SECRET_KEY=sk_test_example\n',
};
