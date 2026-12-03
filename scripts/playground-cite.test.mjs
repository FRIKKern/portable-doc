// The playground's Citations setting: [@key] citations as numbered or author–year references with a
// References section, as render --cite writes them, from a references doc in the open folder or pasted;
// unknown keys in the Check tab with their closest key; the style carried in share links and kept.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { citeDoc } from '@portable-doc/text';
import { checkTabOf, newRowsOf, openedOf } from './playground/check.js';
import { CITE_KEY, citedOf, knownCite, readReferences, referencesSource, splitCite, storeCite, storedCite, withCite } from './playground/cite.js';
import { outputsOf, splitFlavor, withFlavor } from './playground/outputs.js';
import { splitSettings, withSettings } from './playground/settings.js';

const text = (value) => ({ type: 'text', value });
const entry = (id, value) => ({ type: 'paragraph', id, content: [text(value)] });
const references = { blocks: [entry('a', 'Knuth (1984). Literate programming. The Computer Journal.'), entry('b', 'Lamport (1994). LaTeX: a document preparation system.')] };
const cites = (key) => ({ type: 'paragraph', content: [text('As shown in '), { type: 'code', value: `[@${key}]` }, text('.')] });
const doc = { title: 'Notes', blocks: [{ type: 'heading', level: 1, content: [text('Notes')] }, cites('a'), cites('b')] };
const linkText = (block) => block.content.filter((n) => n.type === 'link').map((n) => n.children.map((c) => c.value).join(''));

test('numeric turns [@a] into [1] in what the preview draws and in the Markdown tab, and appends References', () => {
  const { doc: out, rows } = citedOf(doc, 'numeric', references);
  assert.deepEqual(rows, []);
  // The preview draws the cited doc's blocks: the citation is a link labelled 1 to its entry.
  assert.deepEqual(linkText(out.blocks[1]), ['1']);
  assert.deepEqual(linkText(out.blocks[2]), ['2']);
  assert.equal(out.blocks[1].content.find((n) => n.type === 'link').href, '#ref-a');
  assert.deepEqual(out.blocks.slice(-3).map((b) => b.type), ['heading', 'paragraph', 'paragraph']);
  assert.equal(out.blocks.at(-2).id, 'ref-a');
  // The same pass render --cite runs, not a copy of it.
  assert.deepEqual(out, citeDoc(doc, references, { style: 'numeric' }).doc);
  const { markdown, text: plain } = outputsOf(out);
  // toMarkdown escapes the brackets around the link, as render --cite --format markdown writes them.
  assert.match(markdown, /As shown in \\\[\[1\]\(#ref-a\)\\\]\./);
  assert.match(markdown, /^## References$/m);
  assert.match(plain, /As shown in \[1\]\./);
  assert.match(plain, /\[1\] Knuth \(1984\)\. Literate programming/);
  assert.doesNotMatch(markdown, /@a/);
});

test('author–year gives (Knuth 1984) and lists the entries under References', () => {
  const { doc: out } = citedOf(doc, 'author-year', references);
  const plain = outputsOf(out).text;
  assert.match(plain, /As shown in \(Knuth 1984\)\./);
  assert.match(plain, /As shown in \(Lamport 1994\)\./);
  assert.match(plain, /References/);
});

test('an unknown key is a Check tab row naming its closest key, under its section, and is kept as written', () => {
  const withUnknown = { blocks: [...doc.blocks, cites('bb')] };
  const { doc: out, rows } = citedOf(withUnknown, 'numeric', references);
  assert.equal(rows.length, 1);
  assert.deepEqual({ check: rows[0].check, rule: rows[0].rule, closest: rows[0].closest }, { check: 'links', rule: 'citation-missing', closest: 'b' });
  assert.match(rows[0].message, /\[@bb\] names no entry of the references doc.*closest is @b$/);
  assert.equal(out.blocks[3].content[1].value, '[@bb]');
  const found = checkTabOf(withUnknown, undefined, {}, rows);
  const row = found.rows.find((r) => r.rule === 'citation-missing');
  assert.equal(row.path, '/blocks/3/content');
  assert.equal(row.section, 'Notes');
  // Not new when the doc was opened with it.
  const opened = openedOf(JSON.stringify(withUnknown), {}, (d) => citedOf(d, 'numeric', references).rows);
  assert.equal(newRowsOf(opened, withUnknown, found.rows).has(row), false);
  // A key with no entry near it names none.
  assert.doesNotMatch(citedOf({ blocks: [cites('zzzzz')] }, 'numeric', references).rows[0].message, /closest/);
});

test('off, or no references doc, leaves the doc as it is', () => {
  assert.equal(citedOf(doc, '', references).doc, doc);
  assert.equal(citedOf(doc, 'numeric', null).doc, doc);
  assert.equal(citedOf(doc, 'chicago', references).doc, doc);
  assert.deepEqual(citedOf(doc, '', references).rows, []);
  assert.equal(citedOf(undefined, 'numeric', references).doc, undefined);
});

test('the references doc comes from the folder doc the settings name, else references.json, else the pasted one', () => {
  const folder = { docs: [{ path: 'refs/library.json', text: JSON.stringify(references) }, { path: 'references.json', text: '{"blocks": []}' }] };
  assert.equal(referencesSource({ folder, name: './refs/library.json' }).from, 'refs/library.json');
  assert.equal(referencesSource({ folder }).from, 'references.json');
  assert.equal(referencesSource({ folder: null, pasted: '  ' }), null);
  assert.equal(referencesSource({ folder: { docs: [] }, pasted: '{"blocks":[]}' }).from, 'the pasted references doc');
  assert.deepEqual(readReferences(referencesSource({ folder, name: 'refs/library.json' })).doc, references);
  assert.equal(readReferences({ text: '{ nope', from: 'x.json' }).from, 'x.json');
  assert.ok(readReferences({ text: '{ nope', from: 'x.json' }).error);
  assert.equal(readReferences(null), null);
});

test('the style rides in a share link between the settings and the flavour, and is kept for the next visit', () => {
  const hash = withFlavor(withCite(withSettings('#doc=abc', '{"references": "refs.json"}'), 'author-year'), 'mkdocs');
  const { hash: rest, flavor } = splitFlavor(hash);
  const { hash: inner, cite } = splitCite(rest);
  assert.equal(flavor, 'mkdocs');
  assert.equal(cite, 'author-year');
  assert.notEqual(splitSettings(inner).field, null);
  assert.equal(splitSettings(inner).hash, '#doc=abc');
  assert.equal(withCite('#doc=abc', ''), '#doc=abc');
  assert.deepEqual(splitCite('#doc=abc'), { hash: '#doc=abc', cite: null });
  assert.equal(splitCite('#doc=abc&cite=chicago').cite, '');
  assert.equal(knownCite('numeric'), 'numeric');
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  storeCite(storage, 'numeric');
  assert.equal(storedCite(storage), 'numeric');
  storeCite(storage, '');
  assert.equal(kept.has(CITE_KEY), false);
  assert.equal(storedCite({ getItem: () => { throw new Error('blocked'); } }), '');
});
