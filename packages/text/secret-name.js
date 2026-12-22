// SPDX-License-Identifier: Apache-2.0
// The short names of a password in a settings file: DB_PWD, db.pass, dbPwd.

// PWD or PASS as the last part of a name, a number after it or not; not a part of a word, as in COMPASS.
const SHORT = /(?:^|[^a-z])(?:pwd|pass)[\d_.-]*$/i;
const CAMEL = /[a-z\d]P(?:wd|WD|ass|ASS)\d*$/;
// PWD and OLDPWD are folders; FLAGS_TO_PASS holds what is passed on.
const NOT_SECRET = /^\W*(?:old)?pwd$|(?:to|by)[_.-]?pass$/i;
// A value that only names another one: $(DB_PASSWORD), ${db.password}.
const REFERENCE = /^\$(?:\([\w.-]+\)|\{[\w.-]+\})$/;

/** True when `name` ends in PWD or PASS as a part of its own, so its `value` is a password; false for an empty value and for a reference. */
export const shortSecret = (name, value) => value !== '' && (SHORT.test(name) || CAMEL.test(name)) && !NOT_SECRET.test(name) && !REFERENCE.test(value);
