// Each golden block type with a LaTeX form of its own (README, "LaTeX") writes that form: steps an
// enumerate, a tab a \paragraph, columns minipages, a card a frame, a stat or a chart a tabular.
// And every golden, alone, all together and side by side in columns, writes an article whose
// braces and environments are balanced, as pdflatex needs them. The word test
// (writers-keep-words.test.mjs) holds each form to the plain text's words.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { toLatex } from './index.js';
import { MIN_BLOCK_GOLDENS } from '../../scripts/lib/pack.mjs';

const GOLDENS = new URL('../../goldens/blocks/', import.meta.url);
const goldens = fs
  .readdirSync(GOLDENS)
  .filter((f) => f.endsWith('.golden.json'))
  .sort()
  .map((f) => [f.slice(0, -'.golden.json'.length), JSON.parse(fs.readFileSync(new URL(f, GOLDENS), 'utf8')).input]);
const golden = (type) => {
  const found = goldens.find(([name]) => name === type);
  assert.ok(found, `no golden for ${type}`);
  return found[1];
};
const latex = (type) => toLatex([golden(type)], { body: true });

/** What is unbalanced in a LaTeX source, or '': its braces and its \begin and \end pairs, a verbatim or listing body and a % comment skipped. */
function unbalanced(tex) {
  const EDGE = /\\(begin|end)[ \t]*\{([^{}]*)\}/y;
  const open = [];
  let depth = 0;
  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i];
    if (ch === '%') {
      const end = tex.indexOf('\n', i);
      i = end < 0 ? tex.length : end;
    } else if (ch === '{') depth++;
    else if (ch === '}' && --depth < 0) return `a } at ${i} closes no brace`;
    if (ch !== '\\') continue;
    EDGE.lastIndex = i;
    const m = EDGE.exec(tex);
    // Any other command or escape: the character after the backslash is no brace of the source.
    if (!m) {
      i++;
      continue;
    }
    const [whole, edge, name] = m;
    if (edge === 'begin' && (name === 'verbatim' || name === 'lstlisting')) {
      const end = tex.indexOf(`\\end{${name}}`, i + whole.length);
      if (end < 0) return `\\begin{${name}} never ends`;
      i = end + `\\end{${name}}`.length - 1;
      continue;
    }
    if (edge === 'begin') open.push(name);
    else if (open.pop() !== name) return `\\end{${name}} at ${i} closes no \\begin{${name}}`;
    i += whole.length - 1;
  }
  if (depth !== 0) return `${depth} brace(s) left open`;
  return open.length ? `\\begin{${open.at(-1)}} left open` : '';
}

test('the structural check finds an open brace, a stray end and an unclosed environment, and reads past verbatim and comments', () => {
  assert.equal(unbalanced('\\begin{quote}\n\\textbf{a}\n\\end{quote}'), '');
  assert.equal(unbalanced('\\begin{verbatim}\n{ \\end{quote}\n\\end{verbatim}\n% a } in a comment\n\\{'), '');
  assert.match(unbalanced('\\textbf{a'), /left open/);
  assert.match(unbalanced('a}'), /closes no brace/);
  assert.match(unbalanced('\\begin{framed}\n\\end{quote}'), /closes no/);
  assert.match(unbalanced('\\begin{minipage}{x}'), /left open/);
});

test('steps write an enumerate, each step its title in bold and its blocks', () => {
  assert.equal(latex('steps'), '\\begin{enumerate}\n\\item \\textbf{Claim the task}\n\nRun bp task next.\n\\item \\textbf{Stamp evidence}\n\\end{enumerate}\n');
});

test('each tab and code tab is a \\paragraph with its body, in order', () => {
  assert.equal(latex('tabs'), '\\paragraph{macOS}\n\nbrew install barkpark\n\n\\paragraph{Linux}\n\ncurl -fsSL install.sh | sh\n');
  const code = latex('code-tabs');
  assert.match(code, /^\\paragraph\{JS\}\n\n\\begin\{verbatim\}\nconsole\.log\(1\)\n\\end\{verbatim\}\n\n\\paragraph\{Go\}\n\n\\begin\{lstlisting\}\[language=Go\]\nfmt\.Println\(1\)\n\\end\{lstlisting\}\n$/);
});

test('two or three columns sit side by side in minipages; more follow one another under a rule', () => {
  assert.equal(
    latex('columns'),
    '\\noindent\n\\begin{minipage}[t]{0.48\\linewidth}\nLeft column body.\n\nLeft column, after the scaffold.\n\\end{minipage}\\hfill\n\\begin{minipage}[t]{0.48\\linewidth}\nRight column body.\n\\end{minipage}\n',
  );
  const p = (text) => [{ type: 'paragraph', text }];
  const four = toLatex([{ type: 'columns', columns: [p('a'), p('b'), p('c'), p('d')] }], { body: true });
  assert.equal(four, 'a\n\n\\par\\medskip\\hrule\\medskip\n\nb\n\n\\par\\medskip\\hrule\\medskip\n\nc\n\n\\par\\medskip\\hrule\\medskip\n\nd\n');
  // A float cannot sit in a minipage: a figure there is centred where it stands.
  const figure = { type: 'figure', caption: 'The map', child: { type: 'image', src: 'map.png', alt: 'A map' } };
  const side = toLatex([{ type: 'columns', columns: [[figure], p('b')] }], { body: true });
  assert.doesNotMatch(side, /\\begin\{figure\}|\\caption/);
  assert.match(side, /\\begin\{center\}\n% A map\n\\includegraphics\[width=\\linewidth\]\{map\.png\}\n\nThe map\n\\end\{center\}/);
});

test('cards and a card are framed, each with its title in bold and its body; a callout framed with its label', () => {
  assert.equal(latex('cards'), '\\begin{framed}\n\\textbf{Rule one}\n\nThe first rule body.\n\\end{framed}\n\n\\begin{framed}\n\\textbf{Rule two}\n\nThe second rule body.\n\\end{framed}\n');
  const card = latex('card');
  assert.match(card, /^\\begin\{framed\}\n\\textbf\{Card title\}\n\nCard body text\.\n\n[^\n]*Open the board[^\n]*\n\\end\{framed\}\n$/);
  assert.equal(latex('callout'), '\\begin{framed}\n\\textbf{Warning — Heads up:} This is a warning callout body.\n\\end{framed}\n');
});

test('an expandable is its summary in bold, then its body', () => {
  assert.equal(latex('expandable'), '\\textbf{Show the full trace}\n\nHidden detail.\n');
});

test('a stat, stats and a stat grid are a small tabular of label and value', () => {
  const stat = latex('stat');
  assert.match(stat, /^\\noindent\n\\begin\{tabular\}\{ll\}\n\\toprule\nBlocks covered & \\textbf\{71\}\/118 blokker \(2 of 10\) \\\\\n\\bottomrule\n\\end\{tabular\}\n\nHver blokk består sine egne mekaniske porter\.\n\nTrend: 3, 5, 8, 13, 21\n\nSource: commit:591fdcd\n$/);
  assert.match(latex('stats'), /\nIn-scope types & \\textbf\{42\} \\\\\nRenderers & \\textbf\{3\} \(3 of 5\) \\\\\n[\s\S]*\nSources: paper:scaffy-benchmark, task:jdf-bl-historiene\n$/);
  assert.equal(latex('stat-grid'), '\\noindent\n\\begin{tabular}{ll}\n\\toprule\nRenderers today & \\textbf{5} \\\\\nRenderers target & \\textbf{3} \\\\\n\\bottomrule\n\\end{tabular}\n');
  // No value: the stat's plain text, as before.
  assert.match(toLatex([{ type: 'stat', label: 'Blocks' }], { body: true }), /^stat — no data\n$/);
});

test('a chart and a bar chart are a tabular of their data', () => {
  assert.equal(
    latex('chart'),
    '\\textbf{Coverage over time} (line chart)\n\n\\noindent\n\\begin{tabular}{lr}\n\\toprule\n & Covered \\\\\n\\midrule\nW1 & 10 \\\\\nW2 & 20 \\\\\nW3 & 35 \\\\\nW4 & 42 \\\\\n\\bottomrule\n\\end{tabular}\n',
  );
  assert.equal(latex('bar-chart'), '\\noindent\n\\begin{tabular}{lr}\n\\toprule\nparagraph & 40 \\\\\nheading & 25 \\\\\nlist & 10 \\\\\n\\bottomrule\n\\end{tabular}\n');
  // A row whose first cell opens with [ is not read as the option of the \\ before it.
  assert.match(toLatex([{ type: 'bar-chart', bars: [{ label: '[x]', value: 1 }] }], { body: true }), /\n\{\}\[x\] & 1 \\\\\n/);
});

test('a quote and a pullquote are quotes, a terminal and a diff verbatim with + and - kept, a file tree verbatim', () => {
  assert.equal(latex('pullquote'), '\\begin{quote}\nThe best interface is no interface.\n\\end{quote}\n');
  assert.equal(toLatex([{ type: 'quote', text: 'Less is more.', cite: 'Mies' }], { body: true }), '\\begin{quote}\nLess is more.\n\n--- Mies\n\\end{quote}\n');
  assert.equal(latex('terminal'), '\\textbf{bp tasks}\n\nInside the frame.\n\nq to quit\n');
  assert.match(latex('diff'), /\\begin\{verbatim\}\n[\s\S]*\n-  def compose\(block\), do: starter\(block\)\n\+  def compose\(block\), do: grown\(block\)\n[\s\S]*\\end\{verbatim\}\n$/);
  assert.match(latex('filetree'), /^\\begin\{verbatim\}\napi\/lib\/barkpark\/portable_doc\/render\/\n├── components\.ex[\s\S]*\n\\end\{verbatim\}\n\n● created/);
});

test('every golden, alone, all together and side by side in columns, writes balanced braces and environments', () => {
  assert.ok(goldens.length >= MIN_BLOCK_GOLDENS, `${goldens.length} goldens`);
  const problems = [];
  const check = (name, doc) => {
    const why = unbalanced(toLatex(doc));
    if (why) problems.push(`${name}: ${why}`);
  };
  for (const [name, input] of goldens) check(name, { title: name, blocks: [input] });
  const all = goldens.map(([, input]) => input);
  check('all goldens', { title: 'All', blocks: all });
  check('all goldens in two columns', { blocks: [{ type: 'columns', columns: [all, all] }] });
  check('all goldens in steps, tabs and a card', {
    blocks: [{ type: 'steps', steps: [{ title: 'One', blocks: all }] }, { type: 'tabs', tabs: [{ label: 'One', blocks: all }] }, { type: 'card', slots: { body: all } }],
  });
  assert.deepEqual(problems, []);
});

test('the README lists each LaTeX form', () => {
  const readme = fs.readFileSync(new URL('README.md', import.meta.url), 'utf8');
  const section = readme.slice(readme.indexOf('\n## LaTeX\n'), readme.indexOf('\n## ', readme.indexOf('\n## LaTeX\n') + 1));
  const rows = section.split('\n').filter((l) => l.startsWith('| `'));
  const listed = rows.flatMap((l) => [...l.split('|')[1].matchAll(/`([a-z-]+)`/g)].map((m) => m[1]));
  for (const type of ['steps', 'tabs', 'code-tabs', 'columns', 'cards', 'card', 'callout', 'expandable', 'stat', 'stats', 'stat-grid', 'chart', 'bar-chart', 'quote', 'pullquote', 'terminal', 'diff', 'filetree']) {
    assert.ok(listed.includes(type), `README's LaTeX table lists ${type}`);
  }
});
