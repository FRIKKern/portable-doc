// fromLatex and readLatex: a LaTeX article as a doc that passes validate, and toLatex's output read back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { goldenBlocks } from './golden-reads.mjs';
import { LATEX_COMMAND_KEPT_AS_TEXT, LATEX_INPUT_NOT_FOLLOWED, fromLatex, readLatex, toLatex } from './index.js';

const valid = (doc) => {
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
  return doc;
};
const t = (value) => ({ type: 'text', value });
const types = (doc) => doc.blocks.map((b) => b.type);

const ARTICLE = String.raw`\documentclass{article}
\usepackage{amsmath}
% the preamble's comment
\title{Tides and \emph{Currents}}
\author{A. Writer \and B. Reader}
\date{2026}
\begin{document}
\maketitle

\section{Introduction}\label{sec:intro}
Tides rise twice a day.% a comment
See \ref{sec:method} and \href{https://example.com/tides}{the \textbf{tables}}.\footnote{Measured at noon.}

\begin{enumerate}
\item First, the moon.
  \begin{itemize}
  \item its pull
  \item its phase
  \end{itemize}
\item Then the sun.
\end{enumerate}

\section*{Method}\label{sec:method}
The energy is $x^2$ per unit.\footnote{Roughly.}
\begin{align}
a &= b + c \label{eq:sum}\\
d &= e
\end{align}

\begin{tabular}{lr}
\hline
Port & Height \\
\hline
Bergen & 1.2 \\
Oslo & 0.3 \\
\hline
\end{tabular}

\begin{lstlisting}[language=Python]
print("50% high")
\end{lstlisting}

\begin{figure}[h]
\centering
\includegraphics[width=0.5\linewidth]{tides.png}
\caption{The tide at Bergen.}
\label{fig:tide}
\end{figure}

\input{appendix}
\end{document}
`;

test('an article imports as a valid doc: title and meta, labelled sections, a ref, nested lists, an align block, inline math, a table, listings code, a figure and two footnotes', () => {
  const { doc, notices } = readLatex(ARTICLE);
  valid(doc);
  assert.equal(doc.title, 'Tides and Currents');
  assert.deepEqual(doc.meta, { author: 'A. Writer, B. Reader', date: '2026' });
  assert.deepEqual(types(doc), ['heading', 'paragraph', 'list', 'heading', 'paragraph', 'equation', 'table', 'code', 'figure', 'footnote']);
  const [intro, para, list, method, energy, align, table, code, figure, notes] = doc.blocks;
  assert.deepEqual(intro, { type: 'heading', level: 1, content: [t('Introduction')], id: 'sec:intro' });
  assert.deepEqual(method, { type: 'heading', level: 1, content: [t('Method')], id: 'sec:method' });
  assert.deepEqual(para.content, [
    t('Tides rise twice a day. See '),
    { type: 'link', href: '#sec:method', children: [t('Method')] },
    t(' and '),
    { type: 'link', href: 'https://example.com/tides', children: [t('the '), { type: 'strong', children: [t('tables')] }] },
    t('.[1]'),
  ]);
  assert.deepEqual(list, {
    type: 'list',
    ordered: true,
    items: [{ content: [t('First, the moon.')], children: [{ type: 'list', ordered: false, items: [[t('its pull')], [t('its phase')]] }] }, [t('Then the sun.')]],
  });
  assert.deepEqual(energy.content, [t('The energy is '), { type: 'code', value: 'x^2' }, t(' per unit.[2]')]);
  assert.equal(align.display, true);
  assert.equal(align.id, 'eq:sum');
  assert.match(align.tex, /^\\begin\{aligned\}\na &= b \+ c\s*\\\\\nd &= e\n\\end\{aligned\}$/);
  assert.deepEqual(table, { type: 'table', head: [[t('Port')], [t('Height')]], rows: [[[t('Bergen')], [t('1.2')]], [[t('Oslo')], [t('0.3')]]] });
  assert.deepEqual(code, { type: 'code', value: 'print("50% high")', lang: 'python' });
  assert.deepEqual(figure, { type: 'figure', child: { type: 'image', src: './tides.png' }, caption: 'The tide at Bergen.', id: 'fig:tide' });
  assert.deepEqual(notes, { type: 'footnote', notes: [{ text: 'Measured at noon.' }, { text: 'Roughly.' }] });
  assert.deepEqual(notices, [{ code: LATEX_INPUT_NOT_FOLLOWED, path: '/blocks', line: 50, file: 'appendix', fix: 'paste the file’s text in its place' }]);
});

test('the article written by toLatex reads back to the same block types', () => {
  const doc = fromLatex(ARTICLE);
  assert.deepEqual(types(valid(fromLatex(toLatex(doc)))), types(doc));
});

// A web image is written as a link (pdflatex cannot fetch it), so its golden reads back as a paragraph; a file image is checked above.
const ROUND_TRIP = new Set(['heading', 'paragraph', 'list', 'code', 'equation', 'table', 'figure', 'blockquote', 'divider', 'footnote']);

test('every golden block toLatex writes in a LaTeX form reads back as a block of the same type', () => {
  const found = goldenBlocks(ROUND_TRIP);
  assert.deepEqual(new Set(found.map(({ block }) => block.type)), ROUND_TRIP);
  for (const { file, block } of found) {
    const back = valid(fromLatex(toLatex({ blocks: [block] })));
    assert.deepEqual(types(back), [block.type], `${file}: ${toLatex({ blocks: [block] }, { body: true })}`);
  }
});

test('\\input and \\include are not followed: each is a notice naming its file', () => {
  const { doc, notices } = readLatex('Before.\n\n\\input{x}\n\\include{chapters/two}\n\nAfter.');
  assert.deepEqual(types(doc), ['paragraph', 'paragraph']);
  assert.deepEqual(notices.map((n) => [n.code, n.file, n.line]), [[LATEX_INPUT_NOT_FOLLOWED, 'x', 3], [LATEX_INPUT_NOT_FOLLOWED, 'chapters/two', 4]]);
});

test('an unknown command keeps its argument with one notice per command; \\[ \\], a lone $…$, description lists, verbatim and quotes read too', () => {
  const tex = String.raw`As \cite{knuth} and \cite{lamport} show, \sout{old} \underline{new} \texttt{a--b}.

\[ E = mc^2 \]

$a+b$

\begin{description}
\item[Tide] the sea rising
\end{description}

\begin{verbatim}
50% of \x
\end{verbatim}

\begin{quote}
Time and tide.

--- Proverb
\end{quote}`;
  const { doc, notices } = readLatex(tex);
  valid(doc);
  assert.deepEqual(doc.blocks[0].content, [t('As knuth and lamport show, '), { type: 'strikethrough', children: [t('old')] }, t(' '), { type: 'underline', children: [t('new')] }, t(' '), { type: 'code', value: 'a--b' }, t('.')]);
  assert.deepEqual(notices.map((n) => [n.code, n.command, n.line]), [[LATEX_COMMAND_KEPT_AS_TEXT, '\\cite', 1]]);
  assert.deepEqual(doc.blocks.slice(1), [
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'equation', tex: 'a+b', display: false },
    { type: 'list', ordered: false, items: [[{ type: 'strong', children: [t('Tide')] }, t(' the sea rising')]] },
    { type: 'code', value: '50% of \\x' },
    { type: 'blockquote', content: [t('Time and tide.')], cite: 'Proverb' },
  ]);
});

test('a file with no \\begin{document} is read whole, and what is not a string is an empty doc', () => {
  assert.deepEqual(fromLatex('\\subsection{Notes}\nOne \\emph{two}.'), { blocks: [{ type: 'heading', level: 2, content: [t('Notes')] }, { type: 'paragraph', content: [t('One '), { type: 'em', children: [t('two')] }, t('.')] }] });
  assert.deepEqual(fromLatex(null), { blocks: [] });
});
