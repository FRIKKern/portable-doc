// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --junit`: check's problems as JUnit XML, which Jenkins, GitLab and Azure DevOps
// show in their test tabs: a testsuite per check that ran, a testcase per file, and a failure per
// problem naming its rule, block path and the line the block starts on (as --sarif places it).

import { placer, relativePath, spotOf } from './check-sarif.js';

const INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
/** Text safe in an XML attribute or element: the five specials escaped, characters XML 1.0 cannot hold as U+FFFD. */
export const xmlEscape = (text) => String(text).replace(INVALID, '�').replace(/[&<>"']/g, (c) => ENTITY[c]);

const attrs = (o) => Object.entries(o).map(([k, v]) => ` ${k}="${xmlEscape(v)}"`).join('');

/**
 * check's problems ({ file, check, rule, path, message, line?, column? }, `file` the name shown) as one JUnit XML
 * report. `checks` are the checks that ran; `sources` maps each shown name, in the order read, to its file; `texts`, as placer's.
 * A file check could not read or parse is a failing testcase in a `read` suite, and in no other.
 */
export function junitXml(problems, checks, sources, texts) {
  const place = placer(texts);
  const unread = new Set(problems.filter((p) => p.check === 'read').map((p) => p.file));
  const names = [...sources.keys()];
  const suites = [...checks.map((check) => ({ check, files: names.filter((n) => !unread.has(n)) })), ...(unread.size ? [{ check: 'read', files: [...unread] }] : [])];
  let tests = 0;
  let failures = 0;
  const body = suites.map(({ check, files }) => {
    const cases = files.map((name) => {
      const file = sources.get(name) ?? name;
      const shown = relativePath(file);
      const failed = problems.filter((p) => p.check === check && p.file === name).map((p) => {
        const spot = spotOf(p, file, place);
        const where = `${p.path || '(root)'}${spot ? `, line ${spot.line}` : ''}`;
        const text = `${shown}${spot ? `:${spot.line}:${spot.column}` : ''}: ${check} ${p.rule} at ${p.path || '(root)'}: ${p.message}`;
        return `      <failure${attrs({ type: p.rule, message: `${p.rule} at ${where}: ${p.message}` })}>${xmlEscape(text)}</failure>\n`;
      });
      const open = `    <testcase${attrs({ classname: check, name: shown, file: shown })}`;
      return failed.length ? `${open}>\n${failed.join('')}    </testcase>\n` : `${open}/>\n`;
    });
    const failing = cases.filter((c) => c.includes('<failure')).length;
    tests += files.length;
    failures += failing;
    return `  <testsuite${attrs({ name: check, tests: files.length, failures: failing, errors: 0, skipped: 0 })}>\n${cases.join('')}  </testsuite>\n`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites${attrs({ name: 'portable-doc check', tests, failures, errors: 0 })}>\n${body.join('')}</testsuites>\n`;
}
