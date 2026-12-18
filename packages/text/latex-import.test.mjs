import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { goldenBlocks } from './golden-reads.mjs';
import { fromLatex, toLatex } from './index.js';

const t = (value) => ({ type: 'text', value });
const at = (notices) => notices.map(({ code, path, line }) => ({ code, path, line }));

const ARTICLE = String.raw`\documentclass{article}
\usepackage{listings}
% a comment line
\title{Field notes}
\author{A. Writer \and B. Writer}
\date{2026}
\begin{document}
\maketitle

\section{Intro}\label{sec:intro}
Soil is \textbf{alive}\footnote{Mostly microbes.} and $x^2$ grows. % a trailing comment

\section*{Method}
See \ref{sec:intro} and \href{https://example.com/a\_b}{the site}.
\begin{enumerate}
  \item Dig
  \begin{itemize}
    \item Deep
  \end{itemize}
  \item Plant\footnote{In spring.}
\end{enumerate}

\begin{align}
a &= b \\
c &= d
\end{align}

\begin{tabular}{lr}
\hline
Name & Rows \\
\hline
Bean & 4 \\
\hline
\end{tabular}

\begin{lstlisting}[language=Python]
print("hi")
\end{lstlisting}

\begin{figure}[h]
\centering
\includegraphics[width=0.5\linewidth]{beans.png}
\caption{Bean rows}
\label{fig:beans}
\end{figure}
\end{document}
`;


// `body` (a module's code, `T` this package's exports) run in a child node whose heap is capped at
// `mb` MB: it ends with an error, and the test fails, when the work needs more than that.
const withinHeap = (mb, body) => {
  // The code goes in on stdin, not as an argument: Linux refuses one argument over 128 kB (E2BIG), and the
  // attack pages are larger than that.
  const code = `const T = await import(${JSON.stringify(new URL('./index.js', import.meta.url).href)});\n${body}`;
  const run = spawnSync(process.execPath, [`--max-old-space-size=${mb}`, '--input-type=module'], {
    input: code,
    encoding: 'utf8',
    maxBuffer: 1 << 20,
    timeout: 120_000, // hang deadline: a child that never ends fails the test
  });
  assert.equal(run.error, undefined, `the child could not run: ${run.error?.message}`);
  assert.equal(run.status, 0, `the child needed more than ${mb} MB of heap or failed: ${String(run.stderr).slice(-400)}`);
};

test('a LaTeX article reads as a valid doc: title and meta, labelled sections, a ref, nested lists, align, inline math, a tabular, a listing, a figure and footnotes', () => {
  const { doc, notices } = fromLatex(ARTICLE);
  assert.equal(doc.title, 'Field notes');
  assert.deepEqual(doc.meta, { author: 'A. Writer, B. Writer', date: '2026' });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Intro')], id: 'sec:intro' },
    { type: 'paragraph', content: [t('Soil is '), { type: 'strong', children: [t('alive')] }, t('[1] and '), { type: 'code', value: 'x^2' }, t(' grows.')] },
    { type: 'heading', level: 1, content: [t('Method')] },
    {
      type: 'paragraph',
      content: [t('See '), { type: 'link', href: '#sec:intro', children: [t('Intro')] }, t(' and '), { type: 'link', href: 'https://example.com/a_b', children: [t('the site')] }, t('.')],
    },
    {
      type: 'list',
      ordered: true,
      items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: false, items: [[t('Deep')]] }] }, [t('Plant[2]')]],
    },
    { type: 'equation', tex: ['\\begin{aligned}', 'a &= b \\\\', 'c &= d', '\\end{aligned}'].join('\n'), display: true },
    { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]]] },
    { type: 'code', value: 'print("hi")', lang: 'python' },
    { type: 'figure', child: { type: 'image', src: 'beans.png', alt: 'Bean rows' }, caption: 'Bean rows', id: 'fig:beans' },
    { type: 'footnote', notes: [{ text: 'Mostly microbes.' }, { text: 'In spring.' }] },
  ]);
  assert.deepEqual(notices, []);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('a description list, \\[ \\] with a label, a paragraph of one \\( \\) and verbatim keeping its %', () => {
  const { doc } = fromLatex(String.raw`\begin{description}
\item[Loam] Rich soil.
\end{description}
\[ E = mc^2 \label{eq:e} \]

\(a+b\)

\begin{verbatim}
x % y
\end{verbatim}`);
  assert.deepEqual(doc.blocks, [
    { type: 'list', ordered: false, items: [[{ type: 'strong', children: [t('Loam')] }, t(' Rich soil.')]] },
    { type: 'equation', tex: 'E = mc^2', display: true, id: 'eq:e' },
    { type: 'equation', tex: 'a+b' },
    { type: 'code', value: 'x % y' },
  ]);
  assert.equal(validate(doc).ok, true);
});

test('an unknown command keeps its words with one notice for its name; \\input is not followed and gets its notice', () => {
  const { doc, notices } = fromLatex(['Before \\cite{knuth} and \\cite{lamport}.', '\\input{chapter}', '', 'After.'].join('\n'));
  assert.deepEqual(doc, { blocks: [{ type: 'paragraph', content: [t('Before knuth and lamport.')] }, { type: 'paragraph', content: [t('After.')] }] });
  assert.deepEqual(at(notices), [
    { code: 'markup_kept_as_text', path: '/blocks/0', line: 1 },
    { code: 'include_not_followed', path: '/blocks/1', line: 2 },
  ]);
});

// The block types toLatex writes in a LaTeX form of their own (an image of a web address is a link, a lone footnote block a list).
const TYPES = new Set(['heading', 'paragraph', 'list', 'table', 'code', 'equation', 'figure', 'blockquote', 'callout', 'divider']);

test('every golden block toLatex writes in its own form reads back as the same block type, alone and all in one article', () => {
  const golden = goldenBlocks(TYPES);
  assert.equal(new Set(golden.map((g) => g.block.type)).size, TYPES.size);
  for (const { file, block } of golden) {
    const { doc } = fromLatex(toLatex([block], { body: true }));
    assert.deepEqual(doc.blocks.map((b) => b.type), [block.type], file);
    assert.ok(validate(doc).ok, file);
  }
  const blocks = golden.map((g) => g.block);
  const { doc, notices } = fromLatex(toLatex({ title: 'Round trip', blocks }));
  assert.equal(doc.title, 'Round trip');
  assert.deepEqual(doc.blocks.map((b) => b.type), blocks.map((b) => b.type));
  assert.deepEqual(notices, []);
});

test('a page full of unclosed { or \\( returns quickly: each group\'s end and each closer is found from one pass, 200 kB in under 1 s', () => {
  const page = (unit) => unit.repeat(Math.ceil(200_000 / unit.length));
  for (const unit of ['{', '\\(', '\\[', '\\foo{', '\\textbf{', '\\section{', "\\'{", '\\\\[', '\\begin{x}', '\\begin{verbatim}', '\\begin{x}[\\end{x}']) {
    const { doc } = underBudget(1000, () => fromLatex(page(unit)));
    assert.equal(validate(doc).ok, true, unit);
  }
  for (const body of ['\\item {', '{ & ']) {
    const env = body.startsWith('\\item') ? 'itemize' : 'tabular';
    underBudget(1000, () => fromLatex(`\\begin{${env}}${env === 'tabular' ? '{l}' : ''}${page(body)}\\end{${env}}`));
  }
  // Every environment name once, each \begin found by its name, not by a scan from each.
  underBudget(1000, () => fromLatex(Array.from({ length: 10_000 }, (_, k) => `\\begin{e${k}}a\\end{e${k}}`).join('')));
  underBudget(1000, () => fromLatex(`${'\\title{'.repeat(20_000)}${'\\usepackage['.repeat(10_000)}\\setdefaultlanguage[{x\\begin{document}a\\end{document}`));
  // Groups and closers still pair as before.
  const { doc } = fromLatex('\\textbf{a {b} c} \\(x\\) $y$ \\emph{\\{d\\}} \\href{https://e.example}{f}');
  assert.deepEqual(doc.blocks[0].content.map((n) => n.type), ['strong', 'text', 'code', 'text', 'code', 'text', 'em', 'text', 'link']);
});

test('balanced groups nested 100,000 deep, and \\textbf nested 22,000 deep, read with one index of the file: 200 kB in under 1 s and under 64 MB', () => {
  for (const page of [`${'{'.repeat(100_000)}${'}'.repeat(100_000)}`, `${'\\textbf{'.repeat(22_000)}x${'}'.repeat(22_000)}`, `\\begin{itemize}\\item[${'{'.repeat(60_000)}a${'}'.repeat(60_000)}] b\\end{itemize}`]) {
    const { doc } = underBudget(1000, () => fromLatex(page));
    assert.equal(validate(doc).ok, true);
    withinHeap(64, `T.fromLatex(${JSON.stringify(page)});`);
  }
  // Nested groups and marks still read as before, past MAX_DEPTH as their text.
  assert.deepEqual(fromLatex('{{a}} \\textbf{\\emph{b}}').doc.blocks[0].content, [{ type: 'text', value: 'a ' }, { type: 'strong', children: [{ type: 'em', children: [{ type: 'text', value: 'b' }] }] }]);
});

test('an enumerate toLatex numbers from other than 1 reads back with its start: \\setcounter on its own level, or past four levels the first [n.] label', () => {
  const ol = (start, items) => ({ type: 'list', ordered: true, ...(start === 1 ? {} : { start }), items });
  const ul = (items) => ({ type: 'list', ordered: false, items });
  let deep = ol(7, [[t('e')]]);
  for (const start of [5, 1, 0, -2]) deep = ol(start, [{ content: [t('x')], children: [deep] }]);
  const docs = [
    [ol(3, [[t('a')], [t('b')]])],
    [ol(0, [[t('a')]]), ol(-4, [[t('b')]])],
    [ol(2, [{ content: [t('a')], children: [ol(10, [[t('b')]]), ul([{ content: [t('c')], children: [ol(4, [[t('d')]])] }])] }])],
    [deep],
  ];
  for (const blocks of docs) {
    const tex = toLatex({ title: 'T', blocks }, { body: true });
    assert.match(tex, /\\setcounter\{enumi\}/);
    const back = fromLatex(tex);
    assert.deepEqual(back.doc.blocks, blocks, tex);
    assert.deepEqual(back.notices, []);
    assert.equal(validate(back.doc).ok, true);
  }
  // Only the counter of the list's own level is its start, wherever it stands: a nested enumerate's \setcounter{enumi} is not.
  const nested = fromLatex('\\begin{enumerate}\n\\item a\n\\begin{enumerate}\n\\setcounter{enumii}{1}\n\\setcounter{enumi}{6}\n\\item b\n\\end{enumerate}\n\\end{enumerate}');
  assert.deepEqual(nested.doc.blocks, [ol(1, [{ content: [t('a')], children: [ol(2, [[t('b')]])] }])]);
  // An itemize has no start, and text before the first \item that is not a counter changes nothing.
  assert.deepEqual(fromLatex('\\begin{itemize}\\setcounter{enumi}{4}\\item a\\end{itemize}').doc.blocks, [ul([[t('a')]])]);
  assert.deepEqual(fromLatex('\\begin{enumerate}\\setcounter{page}{4}\\setcounter{enumi}{x}\\item a\\end{enumerate}').doc.blocks, [ol(1, [[t('a')]])]);
  // \\ is a line break, so \\setcounter is words, not a counter; \\\setcounter is a break and then one. A \\% comment hides one.
  const lead = (text) => fromLatex(`\\begin{enumerate}\n${text}\n\\item a\n\\end{enumerate}`).doc.blocks[0].start ?? 1;
  assert.equal(lead('\\\\setcounter{enumi}{5}'), 1);
  assert.equal(lead('\\\\\\setcounter{enumi}{5}'), 6);
  assert.equal(lead('\\\\% \\setcounter{enumi}{5}'), 1);
  assert.equal(lead('\\% \\setcounter{enumi}{5}'), 6);
  // Any start the doc holds exactly reads back, at every level; past a safe integer the counter is not a start.
  for (const start of [1_000_000_001, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER + 1]) {
    let chain = ol(start, [[t('e')]]);
    for (let k = 0; k < 4; k++) chain = ol(start, [{ content: [t('x')], children: [chain] }]);
    const tex = toLatex({ title: 'T', blocks: [chain] }, { body: true });
    assert.deepEqual(fromLatex(tex).doc.blocks, [chain], tex);
  }
  assert.equal(lead(`\\setcounter{enumi}{${Number.MAX_SAFE_INTEGER}}`), 1);
  assert.equal(lead('\\setcounter{enumi}{99999999999999999999}'), 1);
  // 200 kB of counters, backslashes or spaces before the first \item is read once, the last counter still its start.
  const page = (unit) => unit.repeat(Math.ceil(200_000 / unit.length));
  const runs = ['\\setcounter{enumi}{x}', '\\setcounter { enumi } {}', '\\\\setcounter{enumi}{1}', '\\\\', ' '].map(page);
  for (const run of [...runs, `\\setcounter{enumi}{${page(' ')}}`, `\\setcounter{enumi}{${page('1')}}`]) {
    const { doc } = underBudget(1000, () => fromLatex(`\\begin{enumerate}${run}\\setcounter{enumi}{4}\\item a\\end{enumerate}`));
    assert.deepEqual(doc.blocks, [ol(5, [[t('a')]])], run.slice(0, 40));
  }
});

test('a quote\'s last paragraph "--- name", which toLatex writes for its cite, reads back as that cite', () => {
  const quote = (b) => fromLatex(toLatex({ blocks: [b] })).doc.blocks;
  const cases = [
    { type: 'blockquote', content: [t('Be kind.')], cite: 'Ann' },
    { type: 'blockquote', content: [t('Be kind.\nTwice.')], cite: 'Ann & Bo_b {x} -- 50%' },
    { type: 'blockquote', content: [{ type: 'strong', children: [t('Bold')] }, t(' words')], cite: 'Ann' },
    { type: 'blockquote', content: [], cite: 'Ann' },
  ];
  for (const b of cases) {
    const blocks = quote(b);
    assert.deepEqual(blocks, [b]);
    assert.equal(validate({ version: 1, blocks }).ok, true);
  }
  assert.deepEqual(fromLatex('\\begin{quotation}\nSo it goes.\n\n---   K. V.\n\\end{quotation}').doc.blocks, [{ type: 'blockquote', content: [t('So it goes.')], cite: 'K. V.' }]);
  // A dash the quote's text holds is no cite: toLatex never writes a bare --- for text.
  assert.deepEqual(quote({ type: 'blockquote', content: [t('x\n\n— y')] }), [{ type: 'blockquote', content: [t('x — y')] }]);
  assert.deepEqual(quote({ type: 'blockquote', content: [t('x\n\n--- y')] }), [{ type: 'blockquote', content: [t('x --- y')] }]);
  for (const tex of ['x\n\n---', 'x\n\n---y', 'x --- y', '--- x\n\ny']) {
    assert.equal(fromLatex(`\\begin{quote}\n${tex}\n\\end{quote}`).doc.blocks[0].cite, undefined, tex);
  }
});

test('a quote holding a long run of lines or blank lines finds its last paragraph in linear time', () => {
  for (const run of ['a\n'.repeat(100_000), ' \n'.repeat(100_000), '\n'.repeat(200_000), `${' '.repeat(100_000)}\n`]) {
    const { doc } = underBudget(1000, () => fromLatex(`\\begin{quote}\n${run}x\n\n--- Ann\n\\end{quote}`));
    assert.equal(doc.blocks[0].cite, 'Ann');
    underBudget(1000, () => fromLatex(`\\begin{quote}\nx\n${run}\\end{quote}`));
  }
});

test('a space at the edge of a mark stays a space between words, so toLatex marks read back with their words apart', () => {
  const content = (tex) => fromLatex(tex).doc.blocks[0].content;
  const mk = (type, value) => ({ type, children: [t(value)] });
  // TeX sets \textbf{bold }word as "bold word": the space stands outside the mark.
  assert.deepEqual(content('\\textbf{bold }word'), [mk('strong', 'bold'), t(' word')]);
  assert.deepEqual(content('a\\emph{ lean}'), [t('a '), mk('em', 'lean')]);
  assert.deepEqual(content('x\\sout{ y }z'), [t('x '), mk('strikethrough', 'y'), t(' z')]);
  assert.deepEqual(content('\\textbf{\\emph{ b }} c'), [{ type: 'strong', children: [mk('em', 'b')] }, t(' c')]);
  // Space alone in a mark is one space; runs of space are still one, and a paragraph's edges are trimmed.
  assert.deepEqual(content('a\\textbf{ }b'), [t('a b')]);
  assert.deepEqual(content('\\textbf{a }  b \\emph{c }'), [mk('strong', 'a'), t(' b '), mk('em', 'c')]);
  // Only a mark moves its edge space out: a group, an unknown command and \\texttt still trim theirs, as they always have.
  assert.deepEqual(content('a { b } c'), [t('a b c')]);
  assert.deepEqual(content('\\textbf{a { b } c}'), [mk('strong', 'a b c')]);
  assert.deepEqual(content('a \\foo{ b } c'), [t('a b c')]);
  assert.deepEqual(content('\\texttt{ a }'), [{ type: 'code', value: 'a' }]);
  assert.deepEqual(content('a \\texttt{ a } b'), [t('a '), { type: 'code', value: 'a' }, t(' b')]);
  // A group trims its own edge, but the mark beside it keeps its edge space, once: "x a", not "xa".
  assert.deepEqual(content('{x }\\textbf{ a}'), [t('x '), mk('strong', 'a')]);
  assert.deepEqual(content('x {y }\\emph{ z} w'), [t('x y '), mk('em', 'z'), t(' w')]);
  // A doc whose marked run ends or starts with a space, as toLatex writes it, reads back with the same words.
  const words = (nodes) => nodes.map((n) => n.value ?? words(n.children)).join('');
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'bold ', marks: ['strong'] }, t('word and'), { type: 'text', value: ' lean', marks: ['em'] }] }] };
  assert.equal(words(content(toLatex(doc))), 'bold word and lean');
});

test('marks whose edges hold space read in linear time', () => {
  for (const unit of ['\\textbf{a }', '\\emph{ a}', 'x\\sout{ }', '\\textbf{\\emph{ a }}']) {
    const { doc } = underBudget(1000, () => fromLatex(unit.repeat(40_000)));
    assert.equal(doc.blocks.length, 1);
  }
});
