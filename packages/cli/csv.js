// SPDX-License-Identifier: Apache-2.0
// One CSV row as RFC 4180 writes it: a field holding a comma, a quote or a line break
// goes in quotes, each quote in it doubled; rows end in CRLF. A text cell starting with
// =, +, -, @, a tab or a carriage return gets a leading ' so a spreadsheet shows it, not runs it.

const special = /[",\r\n]/;
const formulaLead = /^[=+\-@\t\r]/;

/** `field` as one CSV field: a formula-leading text prefixed with ', then quoted when it holds a comma, quote or line break. Numbers stay bare. */
export const csvField = (field) => {
  const text = typeof field === 'string' && formulaLead.test(field) ? `'${field}` : String(field);
  return special.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** `fields` as one CSV row, ended with CRLF. */
export const csvRow = (fields) => `${fields.map(csvField).join(',')}\r\n`;
