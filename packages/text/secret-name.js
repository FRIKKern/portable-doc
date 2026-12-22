// SPDX-License-Identifier: Apache-2.0
// The short names of a password in a settings file: DB_PWD, db.pass, dbPwd.

// Where a name written in one piece starts a new word: dbPwd, DBPwd.
const HUMP = /(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/gu;
// PWD and OLDPWD are folders.
const FOLDER = /^\W*(?:old)?pwd$/i;
// A value that only names another one: $(DB_PASSWORD), ${db.password}.
const REFERENCE = /^\$(?:\([\w.-]+\)|\{[\w.-]+\})$/;
// A value that is no password, whole: a yes or no, a number of one or two digits, and a folder.
const ANSWER = /^(?:true|false|ok|yes|no|\d{1,2})$/i;
// A folder is a path of plain words (/workspace, ./build, C:\work), or one that begins with a reference or a function
// that gives a folder ($(CURDIR)/build, $(shell pwd), $(abspath ..)). A word with a digit or a capital inside is no
// plain one: /S3cr3t may be a password.
const PART = String.raw`(?:\.{1,2}|\.?(?:[A-Z][a-z]+|[a-z]+)(?:[-_.][a-z]+)*)`;
const REST = String.raw`(?:[\\/]${PART})*`;
const NAMED = String.raw`(?:\$\([\w.-]+\)|\$\{[\w.-]+\}|\$(?:PWD|HOME))`;
const FUNCTION = String.raw`\$\((?:shell (?:pwd|cd)|(?:abspath|realpath|dir) (?:${NAMED}|${PART})?${REST}[\\/]?)\)`;
const PATH = new RegExp(String.raw`^(?:(?:~|\.{1,2}|[A-Za-z]:|${NAMED}|${FUNCTION})${REST}|(?:[\\/]${PART})+)?[\\/]?$`);
const noPassword = (value) => value !== '' && (ANSWER.test(value) || PATH.test(value));

/**
 * True when the last word of `name` is PWD or PASS (COMPASS is one word), a number after it or not, so its `value` is a
 * password. Not after TO or BY (FLAGS_TO_PASS, by-pass), and not for an empty value, a reference, or a value that is no
 * password by its look (PASS := ok, WORK_PWD := $(shell pwd)), in quotes or not.
 */
export function shortSecret(name, value) {
  if (value === '' || !/pwd|pass/i.test(name) || FOLDER.test(name) || REFERENCE.test(value) || noPassword(value) || noPassword(/^(["'])(.*)\1$/s.exec(value)?.[2] ?? '')) return false;
  const words = name.replace(HUMP, ' ').toLowerCase().split(/[^\p{L}\p{M}\d]+/u).filter((word) => /\D/.test(word));
  return /^(?:pwd|pass)\d*$/.test(words.at(-1)) && !(/^pass/.test(words.at(-1)) && /^(?:to|by)$/.test(words.at(-2)));
}
