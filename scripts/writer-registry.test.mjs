import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { NOT_A_WRITER } from './lib/not-a-writer.mjs';

// The registry imports React's build, so it is read only by the tests that need it: the NOT_A_WRITER
// pin below imports nothing built and runs in `npm run fences`.
const registry = () => import('./lib/writers.mjs');

const root = fileURLToPath(new URL('..', import.meta.url));

// Every file a package.json `exports` value names, under any condition (import, require, node,
// default, nested ones). Code is a .js, .mjs or .cjs file; a stylesheet, JSON or types file is not.
const filesOf = (value) => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(filesOf) : []);
const isCode = (file) => /\.[cm]?js$/.test(file);
// An `exports` pattern (`./formats/*.js`, a star in its last part) stands for each file it matches.
const expand = (dir, file) => {
  if (!file.includes('*')) return [file];
  const folder = path.posix.dirname(file);
  const [head, tail] = path.posix.basename(file).split('*');
  const at = path.join(root, 'packages', dir, folder);
  if (!fs.existsSync(at)) return [file];
  return fs.readdirSync(at).filter((name) => name.startsWith(head) && name.endsWith(tail) && name.length > head.length + tail.length).sort().map((name) => `${folder}/${name}`);
};

/** Every function each package exports, as `<package> <export>`, and the problems met on the way. */
async function exportedFunctions() {
  const { BUILT_ELSEWHERE } = await registry();
  const found = new Set();
  const problems = [];
  const elsewhere = new Set();
  for (const dir of fs.readdirSync(path.join(root, 'packages')).sort()) {
    const at = path.join(root, 'packages', dir, 'package.json');
    if (!fs.existsSync(at)) continue;
    const { name, exports = {} } = JSON.parse(fs.readFileSync(at, 'utf8'));
    for (const [entry, value] of Object.entries(exports)) {
      const files = [...new Set(filesOf(value).filter(isCode).flatMap((file) => expand(dir, file)))];
      if (!files.length) continue;
      const key = `${name} ${entry}`;
      let sources = files.map((file) => [file, path.join(root, 'packages', dir, file)]);
      if (key in BUILT_ELSEWHERE) {
        elsewhere.add(key);
        const { source } = BUILT_ELSEWHERE[key];
        sources = source ? [[source, path.join(root, source)]] : [];
      }
      for (const [file, at] of sources) {
        if (!fs.existsSync(at)) {
          problems.push(`${key}: ${file} is not here to read; name the entry in BUILT_ELSEWHERE with why`);
          continue;
        }
        try {
          for (const [k, v] of Object.entries(await import(pathToFileURL(at).href))) if (typeof v === 'function') found.add(`${name} ${k}`);
        } catch (error) {
          problems.push(`${key}: ${file} cannot be read: ${error.message.split('\n')[0]}`);
        }
      }
    }
  }
  for (const key of Object.keys(BUILT_ELSEWHERE)) if (!elsewhere.has(key)) problems.push(`${key}: in BUILT_ELSEWHERE, but no package exports it`);
  return { found, problems };
}

// An element method's key is `<package> <tag>.method`; an export's is `<package> <export>`.
const isMethodKey = (key) => / <[^>]+>\./.test(key);

test('every function a package exports is a writer in the registry, or named with why it is not one', async () => {
  const { found, problems } = await exportedFunctions();
  const { WRITERS } = await registry();
  assert.deepEqual(problems, []);
  const writers = new Set(WRITERS.map((w) => `${w.package} ${w.export}`));
  const unnamed = [...found].filter((k) => !writers.has(k) && !(k in NOT_A_WRITER));
  assert.deepEqual(unnamed, [], `Fix: register it as a writer in WRITERS (scripts/lib/writers.mjs), or name it in NOT_A_WRITER (scripts/lib/not-a-writer.mjs) and pin it in writer-registry.test.mjs NOT_A_WRITER_PINNED\nexported, but neither a writer nor named as not one:\n${unnamed.join('\n')}`);
  assert.deepEqual([...writers, ...Object.keys(NOT_A_WRITER).filter((k) => !isMethodKey(k))].filter((k) => !found.has(k)), [], 'named in scripts/lib/writers.mjs or scripts/lib/not-a-writer.mjs, but no package exports it');
  assert.deepEqual([...writers].filter((k) => k in NOT_A_WRITER), [], 'both a writer and not one');
});

// NOT_A_WRITER, pinned: each name with its reason, in the list's order. A line added to the list
// in scripts/lib/not-a-writer.mjs, such as a function that writes a document named there as not a
// writer, is red here by name until it is pinned with its reason in the same change, where a
// review reads it. A changed reason or a name taken out is red the same way.
const NOT_A_WRITER_PINNED = [
  ['@portable-doc/cli analyzeTuiSurface', 'reports reading order, terminal fit and translation hints'],
  ['@portable-doc/cli auditEmail', 'reports whether a document passes the email checkpoint'],
  ['@portable-doc/cli auditWebSurface', 'reports Web checkpoint findings, viewport risks and translation hints'],
  ['@portable-doc/cli bm25', "scores one word's BM25 share of a section for search; writes no text"],
  ['@portable-doc/cli closestCommand', 'names the command closest to a mistyped one'],
  ['@portable-doc/cli deck', "writes a slide deck page by running renderPortableDocument, the HTML writer above, on each slide's blocks"],
  ['@portable-doc/cli fold', 'folds a word for search matching; writes no document'],
  ['@portable-doc/cli main', 'runs the CLI; its render and preview call the writers above'],
  ['@portable-doc/cli mainUsage', "writes the CLI's usage text"],
  ['@portable-doc/cli matchOf', "picks a search hit's snippet and block paths from a section; writes no document"],
  ['@portable-doc/cli queryWords', 'lists the folded words of a search query'],
  ['@portable-doc/cli searchFile', 'ranks the sections of a search index file by a query, as search does; returns rows, writes no document'],
  ['@portable-doc/cli snippet', 'writes a one-line search snippet of one block with the matched words marked, not a document'],
  ['@portable-doc/cli wordsOf', 'lists the folded words of a text with where each sits'],
  ['@portable-doc/code escapeHtml', 'escapes a string for HTML, not a document'],
  ['@portable-doc/code highlightHtml', "writes one code block's source as highlighted HTML, not a document"],
  ['@portable-doc/code highlightPre', 'paints highlighting into a page element in place'],
  ['@portable-doc/code languages', 'lists the highlighted languages'],
  ['@portable-doc/code resolveLang', "resolves a code block's language name"],
  ['@portable-doc/code tokenSignature', "compares two highlightings' tokens"],
  ['@portable-doc/code wireAllTabs', "wires a page's tab strips"],
  ['@portable-doc/code wireTabs', 'wires one tab strip'],
  ['@portable-doc/editor changedSentinel', "says which block's source-mode sentinel an edit changed, as a block index"],
  ['@portable-doc/editor configControlHidden', 'says whether an editor control shows'],
  ['@portable-doc/editor firstLoss', 'names the first place two block lists part, or null'],
  ['@portable-doc/editor sourceLoss', 'names the first place source mode would lose of a Paper, or null'],
  ['@portable-doc/editor markdownToBlockSpans', 'reads Markdown into blocks'],
  ['@portable-doc/editor markdownToBlocks', 'reads Markdown into blocks'],
  ['@portable-doc/mcp applyOp', 'applies an edit to a document'],
  ['@portable-doc/mcp applyOps', 'applies edits to a document'],
  ['@portable-doc/mcp configFromEnv', "reads the server's settings"],
  ['@portable-doc/mcp createServer', 'starts the MCP server; its render tool calls the writers above'],
  ['@portable-doc/react PortableDoc', "a React element whose inner HTML is renderPortableDocument's"],
  ['@portable-doc/react embedBlocks', 'gives the embed block writers that renderPortableDocument takes as an option'],
  ['@portable-doc/react escapeAttr', 'escapes a string for an HTML attribute, not a document'],
  ['@portable-doc/react escapeHtml', 'escapes a string for HTML, not a document'],
  ['@portable-doc/react headingAnchors', 'lists the heading anchors a render writes; writes no HTML'],
  ['@portable-doc/text MaskingRefused', 'an error class for a masking refusal'],
  ['@portable-doc/text aliasTable', 'lists the old field names with their current names and reasons; writes no text'],
  ['@portable-doc/text asideTone', "tells a callout's tone by its first emoji, as the Notion import does; writes no text"],
  ['@portable-doc/text citeDoc', 'turns [@key] citations in a doc into references and a References section; returns a doc, writes no text'],
  ['@portable-doc/text currentNames', 'rewrites old field names in a doc to their current names; returns a doc, writes no text'],
  ['@portable-doc/text footnoteBlock', "finds a doc's footnote block and its place for lint; writes no text"],
  ['@portable-doc/text footnoteMarkers', "lists the [n] footnote markers in a doc's text for lint; writes no text"],
  ['@portable-doc/text fromAsciiDoc', 'reads an AsciiDoc file into blocks and notices'],
  ['@portable-doc/text fromBBCode', 'reads a BBCode forum post into a doc and notices'],
  ['@portable-doc/text fromBibtex', 'reads a BibTeX file into a References doc and notices'],
  ['@portable-doc/text fromDita', 'reads a DITA topic into a doc and notices'],
  ['@portable-doc/text fromConfluence', 'reads Confluence storage format into blocks and notices'],
  ['@portable-doc/text fromDocBook', 'reads a DocBook file into a doc and notices'],
  ['@portable-doc/text fromDokuWiki', 'reads a DokuWiki page into a doc and notices'],
  ['@portable-doc/text fromHtml', 'reads an HTML page into blocks'],
  ['@portable-doc/text fromLatex', 'reads a LaTeX article into blocks and notices'],
  ['@portable-doc/text fromMarkdown', 'reads Markdown into blocks'],
  ['@portable-doc/text fromOpml', 'reads an OPML outline into a doc and notices'],
  ['@portable-doc/text fromOrg', 'reads an Org file into blocks and notices'],
  ['@portable-doc/text fromOutliner', 'reads a Logseq or Roam page into blocks and notices'],
  ['@portable-doc/text fromPlainText', 'reads a plain text note into a doc and notices'],
  ['@portable-doc/text fromQuarto', 'reads a Quarto document into a doc and notices'],
  ['@portable-doc/text fromJira', 'reads Jira wiki markup into a doc and notices'],
  ['@portable-doc/text fromGemtext', 'reads a Gemini gemtext page into a doc and notices, fetching none of its links'],
  ['@portable-doc/text fromZim', 'reads a Zim wiki page into a doc and notices, reading none of its images'],
  ['@portable-doc/text fromRtf', 'reads an RTF file into a doc and notices'],
  ['@portable-doc/text fromCanvas', 'reads an Obsidian JSON Canvas into a doc and notices, reading none of its files'],
  ['@portable-doc/text fromTypst', 'reads a Typst document into a doc and notices, running none of its code'],
  ['@portable-doc/text fromRst', 'reads a reStructuredText file into blocks and notices'],
  ['@portable-doc/text fromWikitext', "reads a MediaWiki page's wikitext into blocks and notices"],
  ['@portable-doc/text htmlMeta', "reads an HTML page's head into meta fields for an importer"],
  ['@portable-doc/text hideUrlPassword', 'hides the password of each URL in a string as (hidden); writes no document'],
  ['@portable-doc/text importMeta', "puts an imported doc's title and meta in one shape; it writes no format"],
  ['@portable-doc/text isOutliner', 'says whether Markdown reads as a Logseq or Roam page; writes no text'],
  ['@portable-doc/text meterFor', 'makes the work meter one import draws from; writes no text'],
  ['@portable-doc/text keySpans', 'finds where the keys and tokens in a string stand; writes no text'],
  ['@portable-doc/text lastCheck', 'hides what a last look finds secret in what an import reads; writes no text'],
  ['@portable-doc/text redactUrlText', 'masks a string and reports its spans and whether the text changed'],
  ['@portable-doc/text renumberMarkers', "renumbers [n] footnote markers in a doc in place for lint --fix; writes no text"],
  ['@portable-doc/text readHtml', 'reads an HTML page into blocks and notices'],
  ['@portable-doc/text safeUrl', "cleans a link's address, or refuses it, as the renderer does; writes no document"],
  ['@portable-doc/text readMarkdown', 'reads Markdown into blocks and notices'],
  ['@portable-doc/text readMdx', 'reads MDX, Markdown with JSX, into blocks and notices'],
  ['@portable-doc/text toEmailHtml', "writes an email body's inline-styled HTML for the block kinds a mail app shows; a block it has no style for reads as its words or not at all"],
  ['@portable-doc/text toExcerpt', 'writes the first words of a document as a one-line preview; leaving the rest out is its job'],
  ['@portable-doc/text toSlackBlocks', "writes Slack Block Kit messages, a list of block objects under Slack's limits, not one document string; the word test (writers-keep-words.test.mjs) runs it, and the escape test cannot, as mrkdwn has no escape for * _ ~ or `"],
  ['@portable-doc/text urlPasswords', 'finds where the passwords of the URLs in a string sit, for redact; writes no text'],
  ['@portable-doc/validate compile', 'compiles a schema'],
  ['@portable-doc/validate validate', 'validates a document'],
  ['@portable-doc/validate walkDepth', "measures a document's depth"],
];

test('NOT_A_WRITER holds exactly the pinned names, each with its pinned reason', () => {
  const pinned = new Map(NOT_A_WRITER_PINNED);
  assert.equal(pinned.size, NOT_A_WRITER_PINNED.length, 'a name pinned twice');
  const listed = Object.entries(NOT_A_WRITER);
  const off = [
    ...listed.filter(([key]) => !pinned.has(key)).map(([key, why]) => `${key}: in NOT_A_WRITER as ${JSON.stringify(why)}, but not pinned here`),
    ...[...pinned.keys()].filter((key) => !(key in NOT_A_WRITER)).map((key) => `${key}: pinned here, but not in NOT_A_WRITER`),
    ...listed.filter(([key, why]) => pinned.has(key) && pinned.get(key) !== why).map(([key, why]) => `${key}: NOT_A_WRITER says ${JSON.stringify(why)}, the pin says ${JSON.stringify(pinned.get(key))}`),
  ];
  assert.deepEqual(off, [], `Fix: pin the new name in writer-registry.test.mjs NOT_A_WRITER_PINNED with the reason scripts/lib/not-a-writer.mjs gives it, or register it as a writer in WRITERS (scripts/lib/writers.mjs)\n${off.join('\n')}`);
  assert.deepEqual(NOT_A_WRITER_PINNED.filter(([, why]) => typeof why !== 'string' || why.trim().split(/\s+/).length < 3).map(([key]) => key), [], 'a pinned name without a reason of at least three words');
});

test("source mode's checks in the editor answer a place or nothing, never a document", async () => {
  const { changedSentinel, firstLoss, sourceLoss } = await import('../packages/editor/src/markdown.js');
  const paragraph = [{ type: 'paragraph', text: 'Hello' }];
  const calloutWithBody = [{ type: 'callout', content: [{ type: 'text', value: 'Lead' }], slots: { body: [{ type: 'paragraph', text: 'Body' }] } }];
  // A block source mode still cannot hold: a list nested in a list item.
  const nestedList = [{ type: 'list', items: [{ content: [{ type: 'text', value: 'a' }], children: [{ type: 'list', items: [{ content: [{ type: 'text', value: 'b' }] }] }] }] }];
  assert.equal(changedSentinel('Hello', 'Hello'), -1);
  assert.equal(firstLoss(paragraph, paragraph), null);
  assert.deepEqual(firstLoss(paragraph, []), { index: 0, type: 'paragraph', path: '', part: 'content' });
  assert.equal(sourceLoss(paragraph), null);
  // Source mode holds a callout's body now: nothing to answer.
  assert.equal(sourceLoss(calloutWithBody), null);
  assert.deepEqual(sourceLoss(nestedList), { index: 0, type: 'list', path: 'items[0]', part: 'items' });
});

test('the registry holds the writers it held, in their order, and each writer writes a string of its kind', async () => {
  const { WRITERS } = await registry();
  // The registry when it was a hand-kept list; a writer added since (its own file) may sit anywhere among them.
  const was = [
    'readable Markdown',
    'plain text',
    'LaTeX',
    'Confluence',
    'man page',
    'wikitext',
    'reStructuredText',
    'Org',
    'AsciiDoc',
    'DocBook',
    'OPML',
    'Jira',
    'Typst',
    'DITA',
    'Textile',
    'BBCode',
    'RTF',
    'SSML',
    'MJML',
    'reveal.js',
    'Slack messages',
    'Discord messages',
    'search chunks',
    'round-trip Markdown',
    'HTML',
    'HTML page',
    'HTML with field and embed blocks',
    'editor export',
    'editor source',
  ];
  assert.deepEqual(WRITERS.map((w) => w.name).filter((name) => was.includes(name)), was);
  assert.equal(new Set(WRITERS.map((w) => w.name)).size, WRITERS.length, 'each writer is named once');
  const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: 'one word' }] }];
  for (const w of WRITERS) {
    assert.match(w.writes, /^[a-z][a-z0-9-]*$/, `${w.name}: writes names its kind`);
    const { output } = w.write(blocks);
    assert.equal(typeof output, 'string', w.name);
    assert.match(output, /one word/, w.name);
  }
});

// A type that is a string: `string`, a string or template literal, a union holding one, a local
// alias of one, or a promise of one. A string[] is not.
function isString(node, aliases) {
  if (!node) return false;
  if (node.kind === ts.SyntaxKind.StringKeyword || ts.isTemplateLiteralTypeNode(node)) return true;
  if (ts.isLiteralTypeNode(node)) return ts.isStringLiteral(node.literal) || ts.isNoSubstitutionTemplateLiteral(node.literal);
  if (ts.isUnionTypeNode(node)) return node.types.some((t) => isString(t, aliases));
  if (ts.isParenthesizedTypeNode(node)) return isString(node.type, aliases);
  if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
    const name = node.typeName.text;
    if (/^(Promise|PromiseLike|MaybePromise)$/.test(name)) return (node.typeArguments ?? []).some((t) => isString(t, aliases));
    if (aliases.has(name)) {
      const alias = aliases.get(name);
      aliases.delete(name); // an alias that names itself ends here
      const is = isString(alias, aliases);
      aliases.set(name, alias);
      return is;
    }
  }
  return false;
}

/**
 * The elements a declaration file names in `HTMLElementTagNameMap`, each as its tag and the names of
 * its methods that return a string: method signatures, and properties whose type is a function (a
 * property that may be null is a callback the host sets). Interfaces it extends in the file count.
 */
export function declaredElements(text) {
  const file = ts.createSourceFile('index.d.ts', text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  const interfaces = new Map();
  const aliases = new Map();
  const tags = [];
  const nameOf = (n) => (n && (ts.isIdentifier(n) || ts.isStringLiteral(n)) ? n.text : null);
  const visit = (node) => {
    if (ts.isInterfaceDeclaration(node)) {
      if (node.name.text === 'HTMLElementTagNameMap') {
        for (const m of node.members) if (ts.isPropertySignature(m) && m.type && ts.isTypeReferenceNode(m.type)) tags.push([nameOf(m.name), m.type.typeName.getText(file)]);
      } else interfaces.set(node.name.text, [...(interfaces.get(node.name.text) ?? []), node]);
    } else if (ts.isTypeAliasDeclaration(node)) aliases.set(node.name.text, node.type);
    ts.forEachChild(node, visit);
  };
  visit(file);
  const methods = (name, seen = new Set()) => {
    if (seen.has(name) || !interfaces.has(name)) return [];
    seen.add(name);
    return interfaces.get(name).flatMap((decl) => [
      ...decl.members.flatMap((m) => {
        let type = null;
        if (ts.isMethodSignature(m)) type = m.type;
        else if (ts.isPropertySignature(m) && m.type) {
          let t = m.type;
          while (ts.isParenthesizedTypeNode(t)) t = t.type;
          if (ts.isFunctionTypeNode(t)) type = t.type;
        }
        return type && isString(type, aliases) && nameOf(m.name) ? [nameOf(m.name)] : [];
      }),
      ...(decl.heritageClauses ?? []).flatMap((h) => h.types.flatMap((t) => methods(t.expression.getText(file), seen))),
    ]);
  };
  const problems = tags.filter(([, name]) => !interfaces.has(name)).map(([tag, name]) => `<${tag}> is ${name}, which the file does not declare`);
  const elements = tags.filter(([, name]) => interfaces.has(name)).map(([tag, name]) => [tag, [...new Set(methods(name))].sort()]);
  return { elements, problems };
}

// Every types file a package.json names: `types`, `typings`, and each `types` condition in `exports`.
const typesIn = (value) => (value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => (k === 'types' && typeof v === 'string' ? [v] : typesIn(v))) : []);

/** Every element method returning a string that a package declares, as `<package> <tag>.method`. */
function declaredMethods() {
  const found = new Set();
  const elements = new Set();
  const problems = [];
  for (const dir of fs.readdirSync(path.join(root, 'packages')).sort()) {
    const at = path.join(root, 'packages', dir, 'package.json');
    if (!fs.existsSync(at)) continue;
    const pkg = JSON.parse(fs.readFileSync(at, 'utf8'));
    for (const file of new Set([pkg.types, pkg.typings, ...typesIn(pkg.exports)].filter(Boolean).map((f) => path.posix.normalize(f)))) {
      const where = path.join(root, 'packages', dir, file);
      if (!fs.existsSync(where)) {
        problems.push(`${pkg.name}: ${file} is named as types, but is not here to read`);
        continue;
      }
      const got = declaredElements(fs.readFileSync(where, 'utf8'));
      problems.push(...got.problems.map((p) => `${pkg.name} ${file}: ${p}`));
      for (const [tag, names] of got.elements) {
        elements.add(`${pkg.name} <${tag}>`);
        for (const name of names) found.add(`${pkg.name} <${tag}>.${name}`);
      }
    }
  }
  return { found, elements, problems };
}

test('every method returning a string on an element a package declares is a writer\'s method, or named with why it is not one', async () => {
  const { WRITERS } = await registry();
  const { found, elements, problems } = declaredMethods();
  assert.deepEqual(problems, []);
  assert.deepEqual([...elements].sort(), ['@portable-doc/editor <bp-paper-canvas>', '@portable-doc/editor <bp-paper-editor>'], 'the elements the declarations name');
  const methods = WRITERS.filter((w) => w.method).map((w) => `${w.package} ${w.method}`);
  assert.deepEqual([...found].filter((k) => !methods.includes(k) && !(k in NOT_A_WRITER)), [], 'declared on an element and returns a string, but neither a writer\'s method in scripts/lib/writers.mjs nor in its NOT_A_WRITER');
  assert.deepEqual([...methods, ...Object.keys(NOT_A_WRITER).filter(isMethodKey)].filter((k) => !found.has(k)), [], 'named in scripts/lib/writers.mjs, but no element declares it returning a string');
});

test('the declaration reader sees each way a method can return a string', () => {
  const text = `
    type Markdown = string;
    interface Base { inherited(): \`x\${string}\`; }
    interface El extends Base {
      plain(): string;
      notOne(): boolean;
      list(): string[];
      later(x: number): Promise<string>;
      maybe(): string | null;
      aliased(): Markdown;
      asProperty: () => string;
      callback: ((query: string) => string) | null;
      readonly value: string;
    }
    declare global { interface HTMLElementTagNameMap { "x-el": El; "x-gone": Gone } }`;
  assert.deepEqual(declaredElements(text), {
    elements: [['x-el', ['aliased', 'asProperty', 'inherited', 'later', 'maybe', 'plain']]],
    problems: ['<x-gone> is Gone, which the file does not declare'],
  });
});
