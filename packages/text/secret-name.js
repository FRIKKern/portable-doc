// SPDX-License-Identifier: Apache-2.0
// The short names of a password in a settings file: DB_PWD, db.pass, dbPwd.

// Where a name written in one piece starts a new word: dbPwd, DBPwd.
const HUMP = /(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/gu;
// PWD and OLDPWD are folders.
const FOLDER = /^\W*(?:old)?pwd$/i;
// A value that only names another one: $(DB_PASSWORD), ${db.password}.
const REFERENCE = /^\$(?:\([\w.-]+\)|\{[\w.-]+\})$/;

/**
 * True when the last word of `name` is PWD or PASS (COMPASS is one word), a number after it or not, so its `value` is a
 * password. Not after TO or BY (FLAGS_TO_PASS, by-pass), and not for an empty value or a reference.
 */
export function shortSecret(name, value) {
  if (value === '' || !/pwd|pass/i.test(name) || FOLDER.test(name) || REFERENCE.test(value)) return false;
  const words = name.replace(HUMP, ' ').toLowerCase().split(/[^\p{L}\p{M}\d]+/u).filter((word) => /\D/.test(word));
  return /^(?:pwd|pass)\d*$/.test(words.at(-1)) && !(/^pass/.test(words.at(-1)) && /^(?:to|by)$/.test(words.at(-2)));
}
