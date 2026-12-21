// SPDX-License-Identifier: Apache-2.0
// The badge MCP tool: the SVG badge portable-doc badge writes for the same docs written as files, so an agent
// editing a README can add a docs-health badge. tools.js lists this file as the tool badge, at its order; the
// bin's --help and the README's tool table are built from help, flow and readme. See tools.js.

import { accessibilityOf } from '../../cli/commands/accessibility.js';
import { METRICS, badgeOf, gradesOf } from '../../cli/commands/badge.js';
import { UsageError } from '../../cli/shared.js';
import { shown } from '../../cli/words.js';
import { DOC, LOCAL, argumentText, bad, result } from '../tool-kit.js';
import { MAX_REPORT_DOCS, reportOf } from './report.js';

const MAX_LIMIT = 1000000;
const MAX_LABEL = 100;

export const order = 387;
export const help = "make the flat SVG badge portable-doc badge writes of a set of docs' docs, words, problems, dead links or accessibility";
export const flow = 'tools/report.js reportOf + packages/cli/commands/badge.js badgeOf ─► { svg }';
export const readme =
  `| \`badge\` | \`docs\` (1 to ${MAX_REPORT_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path such as \`guide/setup.json\`), \`metric\` (${METRICS.map((m) => `\`${m}\``).join(', ')}), optional \`label\` (the left text), optional \`ok\` and \`warn\` (the last green and the last amber value of \`problems\`, \`links\` or \`a11y\`) | ` +
  '`{ svg }`, the same bytes `portable-doc badge --metric <metric>` writes for the same docs written as files named `name`: problems as `report` counts them, dead links, or the docs\' average accessibility score; ' +
  'nothing is read from disk and nothing is fetched; an unknown metric, `ok` or `warn` with `docs` or `words`, or a bad entry is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    `Make the small flat SVG badge portable-doc badge --metric writes for 1 to ${MAX_REPORT_DOCS} PortableDocs written as files named name, to put in a README: ` +
    'docs and words are counts (blue); problems (as the report tool counts them; green at 0, amber up to 10, red past), links (the dead links; green at 0, amber up to 2) and a11y (the average accessibility score; green from 90, amber from 70) are graded, and ok and warn move those limits. ' +
    'label replaces the left text. Gives { svg }, byte for byte what the command writes. Nothing is read from disk and nothing is fetched. An unknown metric is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_REPORT_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as guide/setup.json; links resolve against it" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The docs to count, as a folder would hold them',
      },
      metric: { type: 'string', enum: METRICS, description: 'What the badge shows' },
      label: { type: 'string', minLength: 1, maxLength: MAX_LABEL, description: "The left text, in place of the metric's name" },
      ok: { type: 'integer', minimum: 0, maximum: MAX_LIMIT, description: 'The last value that is green: the most for problems and links, the least for a11y (at most 100)' },
      warn: { type: 'integer', minimum: 0, maximum: MAX_LIMIT, description: 'The last value that is amber, the same way' },
    },
    required: ['docs', 'metric'],
    additionalProperties: false,
  },
};

const limit = (name, n) => {
  if (n === undefined) return undefined;
  if (!Number.isInteger(n) || n < 0 || n > MAX_LIMIT) throw bad(`${name} must be a whole number from 0 to ${MAX_LIMIT}`);
  return String(n);
};

export function handler(args, size) {
  const { docs, metric, label, ok, warn } = args;
  if (!METRICS.includes(metric)) throw bad(`metric must be one of ${METRICS.join(', ')}, not ${shown(argumentText(metric))}`);
  if (label !== undefined && (typeof label !== 'string' || label === '' || label.length > MAX_LABEL)) throw bad(`label must be text of 1 to ${MAX_LABEL} characters`);
  let grades;
  try {
    grades = gradesOf([metric], { ok: limit('ok', ok), warn: limit('warn', warn) });
  } catch (error) {
    // The command's words name its flags; the tool's arguments go without the dashes.
    if (error instanceof UsageError) throw bad(error.message.replaceAll('--', ''));
    throw error;
  }
  const report = reportOf(docs, size);
  const rows = report.docs.map((r, i) => ({ words: r.words, problems: r.problems, accessibility: metric === 'a11y' ? accessibilityOf(docs[i].doc).score : null }));
  const { svg } = badgeOf(metric, { docs: rows, deadLinks: report.dead_links }, label, grades[metric]);
  return result({ svg }, false, 'badge');
}
