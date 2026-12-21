// SPDX-License-Identifier: Apache-2.0
// fromBibtex reads a .bib file into a References doc, one paragraph per entry with its key as id
// (bibtex-import.js); check resolves [@key] citations against it when portable-doc.json names it as
// references; and a hostile file is cut by the import's one work meter. Synthetic entries.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { main } from '../cli/index.js';
import { decodeLatex } from './bibtex-import.js';
import { fromBibtex } from './index.js';
import { workMeter } from './import-work.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-bibtex-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const t = (value) => ({ type: 'text', value });
const link = (href) => ({ type: 'link', href, children: [t(href)] });

const BIB = String.raw`@comment{ A note on the file, never an entry: @misc{ghost, title = {Ghost}} }
@string{tug = "TUG" # "boat"}

@article{lamport1986,
  author = {Lamport, Leslie},
  title = {{LaTeX}: A Document Preparation System},
  journal = tug,
  year = 1986,
  doi = {10.1000/xyz123}
}

@book{knuth1984,
  author = "Donald E. Knuth and Kurt G\"{o}del",
  title = {The {\TeX}book},
  publisher = {Addison--Wesley},
  year = {1984},
  url = {https://example.com/~knuth/texbook}
}
`;

test('an @article, a @book with an accented author and an @string macro, and an @comment read as a References doc of two entries in author order', () => {
  const { doc, notices } = fromBibtex(BIB);
  assert.deepEqual(doc, {
    title: 'References',
    blocks: [
      { type: 'paragraph', id: 'knuth1984', content: [t('Knuth and Gödel (1984). The TeXbook. Addison–Wesley.'), t(' '), link('https://example.com/~knuth/texbook')] },
      { type: 'paragraph', id: 'lamport1986', content: [t('Lamport (1986). LaTeX: A Document Preparation System. TUGboat.'), t(' '), link('https://doi.org/10.1000/xyz123')] },
    ],
  });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  // import refs.bib reads it the same way, the ending in any case.
  assert.deepEqual(importText('refs.BIB', BIB), { doc, notices: [] });
});

test('past three authors the line names the first and et al., a key met again keeps its line but not the id, and accents decode', () => {
  const { doc } = fromBibtex(String.raw`@misc(many, author = {A. Able and B. Baker and C. Cole and D. Dunn}, title = "Four", year = 2001)
@misc{many, author = {{World Health Organization}}, title = {Again}}
@misc{acc, author = {\'Ecole, \c{C}a and M\"uller, Hans and Stra\ss e, Q}, title = {Na\"{\i}ve --- f\'{e}e \& co}}`);
  assert.deepEqual(doc.blocks.map((b) => [b.id, b.content[0].value]), [
    ['many', 'Able et al. (2001). Four.'],
    ['acc', 'École, Müller and Straße. Naïve — fée & co.'],
    [undefined, 'World Health Organization. Again.'],
  ]);
  assert.ok(validate(doc).ok);
});

test('LaTeX control spaces and line breaks read as spaces and hyphen and italic hints as nothing: no backslash is left and no word is lost', () => {
  const bib = String.raw`@inproceedings{doe2020,
  author = {Doe, Jane},
  title = {Proc.\ of the {\LaTeX}\ Users\\Group: hyph\-ens, 10\,000\/ items\@.},
  booktitle = {Proc.\ ACM}, year = 2020}`;
  const { doc, notices } = fromBibtex(bib);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', id: 'doe2020', content: [t('Doe (2020). Proc. of the LaTeX Users Group: hyphens, 10 000 items. Proc. ACM.')] }]);
  assert.ok(validate(doc).ok);
});

test('check with portable-doc.json references resolves [@knuth1984] and names an unknown key', async () => {
  fs.mkdirSync(path.join(tmp, '.git'));
  fs.writeFileSync(path.join(tmp, 'refs.bib'), BIB);
  fs.writeFileSync(path.join(tmp, 'paper.md'), 'As Knuth shows [@knuth1984, p. 4], and [@nobody2000] too.\n');
  const call = async (args) => {
    const r = { stdout: '', stderr: '' };
    const io = { stdout: (s) => void (r.stdout += s), stderr: (s) => void (r.stderr += s), readStdin: async () => '', stdinIsTTY: false };
    const back = process.cwd();
    process.chdir(tmp);
    try {
      r.status = await main(args, io);
    } finally {
      process.chdir(back);
    }
    return r;
  };
  for (const args of [['import', 'refs.bib', '-o', 'references.json'], ['import', 'paper.md', '-o', 'paper.json']]) assert.equal((await call(args)).status, 0, args.join(' '));
  const links = async () => {
    const r = await call(['check', 'paper.json', '--json']);
    return JSON.parse(r.stdout).filter((p) => p.check === 'links');
  };
  // With no references named, citations are not judged.
  assert.deepEqual(await links(), []);
  fs.writeFileSync(path.join(tmp, 'portable-doc.json'), JSON.stringify({ references: 'references.json' }));
  assert.deepEqual(await links(), [{ file: 'paper.json', check: 'links', rule: 'missing', path: '/blocks/0', message: '[@nobody2000] is not in the references' }]);
  assert.equal((await call(['check', 'paper.json', '--skip', 'lint'])).status, 1);
  // A references doc that is not there is a usage error naming it.
  fs.writeFileSync(path.join(tmp, 'portable-doc.json'), JSON.stringify({ references: 'gone.json' }));
  const gone = await call(['check', 'paper.json']);
  assert.equal(gone.status, 2);
  assert.match(gone.stderr, /references .*gone\.json/);
});

test('a text symbol reads as its character, so a title exported as Don{\\textquoteright}t keeps its apostrophe and no dash or ellipsis is lost', () => {
  const { doc } = fromBibtex(String.raw`@misc{roe2020,
  author = {Roe, Rita},
  title = {Don{\textquoteright}t Stop {\textendash} the {\textquotedblleft}Last{\textquotedblright} Mile\ldots{} \S 3},
  publisher = {Acme{\texttrademark} {\textemdash} \copyright{} 2020},
  year = 2020
}`);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', id: 'roe2020', content: [t('Roe (2020). Don’t Stop – the “Last” Mile… §3. Acme™ — © 2020.')] }]);
  // A letter's control word still ends at its {} or eats its spaces, and an unknown one still goes.
  assert.equal(decodeLatex(String.raw`Stra\ss e, \o{}x, \LaTeX\ is \emph{here}`), 'Straße, øx, LaTeX is here');
  assert.ok(validate(doc).ok);
});

test('every character draws on the meter it is handed; 100,000 entries finish under 2 s of CPU, unbalanced braces and doubling @string macros under 1 s', () => {
  const meter = workMeter();
  fromBibtex(BIB, meter);
  assert.ok(meter.spent >= BIB.length, `spent ${meter.spent}`);
  const entries = Array.from({ length: 100_000 }, (_, n) => `@misc{k${n}, title = {T${n}}}\n`).join('');
  // 2 s, not 1: the 100,000 entries spend the whole meter in a straight line, and CI's CPU took 1031 ms of it once.
  const many = underBudget(2000, () => fromBibtex(entries));
  assert.equal(many.notices.length, 1);
  assert.equal(many.notices[0].code, 'import_work_spent');
  assert.ok(many.doc.blocks.length < 100_000, `${many.doc.blocks.length} blocks`);
  assert.match(many.doc.blocks.at(-1).content[0].value, /^@misc\{k\d+, title = \{T\d+\}\} @misc/);
  const unbalanced = `@article{open, title = {${'{'.repeat(200_000)}x`;
  const open = underBudget(1000, () => fromBibtex(unbalanced));
  assert.deepEqual(open.doc.blocks, [{ type: 'paragraph', id: 'open', content: [t('x.')] }]);
  const macros = ['@string{m0 = "ab"}', ...Array.from({ length: 40 }, (_, n) => `@string{m${n + 1} = m${n} # m${n}}`), '@misc{big, title = m40}'].join('\n');
  const doubled = underBudget(1000, () => fromBibtex(macros));
  assert.equal(doubled.notices[0].code, 'import_work_spent');
  assert.ok(!doubled.doc.blocks.some((b) => b.id === 'big'));
  for (const out of [open, doubled]) assert.ok(validate(out.doc).ok);
});

test('anything that is not a .bib gives a References doc and never throws', () => {
  for (const input of [undefined, null, 42, '', '@', '@misc', '@misc{', '@string{x = }', '@misc{k, = 1, title = "unclosed', '}}}{{{', '@comment(']) {
    const { doc } = fromBibtex(input);
    assert.equal(doc.title, 'References');
    assert.ok(validate(doc).ok, String(input));
  }
});
