// SPDX-License-Identifier: Apache-2.0
// One CSV row as RFC 4180 writes it: a field holding a comma, a quote or a line break
// goes in quotes, each quote in it doubled; rows end in CRLF.

const special = /[",\r\n]/;

/** `field` as one CSV field: as is, or quoted when it holds a comma, quote or line break. */
export const csvField = (field) => {
  const text = String(field);
  return special.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** `fields` as one CSV row, ended with CRLF. */
export const csvRow = (fields) => `${fields.map(csvField).join(',')}\r\n`;
