import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODES } from '@portable-doc/validate';
import { TEMPLATES } from '../../packages/cli/templates.js';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read = (...parts) => JSON.parse(fs.readFileSync(path.join(root, ...parts), 'utf8'));

// The id of the Mistakes example for a reason code; codes.html links to it as #example=<id>.
export const mistakeExampleId = (code) => `code-${code}`;

// One broken fixture per reason code: the first fixtures/broken/<code>-*.json by name, for
// each code in CODES (mixed-three-codes.json names no code). [code, file name] pairs, by code.
export function mistakeFixtures(names = fs.readdirSync(path.join(root, 'fixtures', 'broken'))) {
  const first = new Map();
  for (const name of names.filter((file) => /^[a-z_]+-.*\.json$/.test(file)).sort()) {
    const code = name.slice(0, name.indexOf('-'));
    if (CODES.includes(code) && !first.has(code)) first.set(code, name);
  }
  return [...first].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

// One alias fixture per old field name stored alone: fixtures/aliases/old-alone-<name>.json, by
// name. [name, file name] pairs; the name labels the Old names example.
export function oldNameFixtures(names = fs.readdirSync(path.join(root, 'fixtures', 'aliases'))) {
  return names.filter((file) => /^old-alone-.+\.json$/.test(file)).sort().map((file) => [file.slice('old-alone-'.length, -'.json'.length), file]);
}

// The menu label of each `new --template` starter (packages/cli/templates.js).
const templateLabels = { guide: 'Guide', changelog: 'Changelog', meeting: 'Meeting notes' };

// The playground's example menu: the tour, both README examples and a broken doc, then the docs `new --template`
// writes, one doc per golden block type
// holding that golden's input, one broken doc per reason code that has a fixture,
// then one doc per field stored under its old name alone, to try Use current names
// on. The first entry is what the page opens on.
export function playgroundExamples() {
  const starters = [
    { id: 'starter', group: 'Start here', label: 'A tour of the format', doc: read('scripts', 'playground', 'starter.json') },
    { id: 'onboarding', group: 'Start here', label: 'Onboarding from the README', doc: read('goldens', 'ops', 'insert-after.json').after },
    { id: 'ten-lines', group: 'Start here', label: 'Hello, PortableDoc from the README', doc: read('examples', 'ten-lines', 'doc.json') },
    { id: 'three-mistakes', group: 'Start here', label: 'Three mistakes for the checker', doc: read('fixtures', 'broken', 'mixed-three-codes.json').doc },
    ...Object.keys(TEMPLATES).map((name) => {
      const label = templateLabels[name] ?? name;
      return { id: `template-${name}`, group: 'Start here', label, doc: TEMPLATES[name].make(label) };
    }),
  ];
  const goldens = fs.readdirSync(path.join(root, 'goldens', 'blocks')).filter((file) => file.endsWith('.golden.json')).sort().map((file) => {
    const golden = read('goldens', 'blocks', file);
    return { id: `block-${golden.type}`, group: 'Block types', label: golden.type, doc: { blocks: [golden.input] } };
  });
  const mistakes = mistakeFixtures().map(([code, name]) => ({ id: mistakeExampleId(code), group: 'Mistakes', label: code, doc: read('fixtures', 'broken', name).doc }));
  const oldNames = oldNameFixtures().map(([name, file]) => ({ id: `old-${name}`, group: 'Old names', label: name, doc: { blocks: [read('fixtures', 'aliases', file).block] } }));
  return [...starters, ...goldens, ...mistakes, ...oldNames];
}
