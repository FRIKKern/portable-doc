import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toLatex } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });

const DOC = {
  title: 'Notes_1',
  blocks: [
    { type: 'heading', level: 2, content: [t('Costs & #1 plan')] },
    { type: 'paragraph', content: [t('Read '), t('50% & co', [{ type: 'link', href: 'https://example.com/a_b?x=1#top' }]), t(' first~[1]')] },
    { type: 'list', items: [{ content: [t('one_a')], children: [{ type: 'list', ordered: true, start: 3, items: [[t('two {b}')]] }] }] },
    { type: 'table', head: [[t('Item')], { content: [t('Cost $')], align: 'right' }], rows: [[[t('pen')], { content: [t('2^3')], align: 'right' }]] },
    { type: 'code', lang: 'python', value: 'print("50% & co")\n' },
    { type: 'equation', display: true, tex: 'E = mc^2 \\quad x_1' },
    { type: 'footnote', notes: [{ text: 'See {ref} \\ here' }] },
  ],
};

const BODY = String.raw`\subsection{Costs \& \#1 plan}

Read \href{https://example.com/a_b?x=1\#top}{50\% \& co} first\textasciitilde{}\protect\footnote{See \{ref\} \textbackslash{} here}

\begin{itemize}
\item one\_a

\begin{enumerate}
\setcounter{enumi}{2}
\item two \{b\}
\end{enumerate}
\end{itemize}

\noindent
\begin{tabular}{lr}
\toprule
Item & Cost \$ \\
\midrule
pen & 2\textasciicircum{}3 \\
\bottomrule
\end{tabular}

\begin{lstlisting}[language=Python]
print("50% & co")
\end{lstlisting}

\begin{equation*}
E = mc^2 \quad x_1
\end{equation*}
`;

test('a doc writes as LaTeX: sections, nested lists, a booktabs table, listings code, an equation, a link and a footnote at its marker, every special character escaped', () => {
  assert.equal(toLatex(DOC, { body: true }), BODY);
});

test('the article holds a preamble, the title and the body, in one document', () => {
  const out = toLatex(DOC);
  assert.ok(out.startsWith('\\documentclass{article}\n'), out);
  for (const pkg of ['[utf8]{inputenc}', '{hyperref}', '{graphicx}', '{booktabs}', '{listings}']) assert.ok(out.includes(`\\usepackage${pkg}`), pkg);
  assert.ok(out.includes('\\title{Notes\\_1}\n'));
  assert.ok(out.endsWith(`\\begin{document}\n\\maketitle\n${BODY}\\end{document}\n`), out);
  assert.equal(toLatex([], { body: true }), '');
  assert.throws(() => toLatex(DOC, { body: 'yes' }), TypeError);
});

test('every special character is escaped outside math and verbatim; an unknown language is verbatim, in a form the code cannot end', () => {
  const out = toLatex([{ type: 'paragraph', text: '# $ % & _ { } ~ ^ \\' }, { type: 'code', lang: 'nolang', value: 'a & b \\end{verbatim}' }], { body: true });
  assert.equal(out, String.raw`\# \$ \% \& \_ \{ \} \textasciitilde{} \textasciicircum{} \textbackslash{}

\begin{Verbatim}
a & b \end{verbatim}
\end{Verbatim}
`);
});

test('a checklist writes boxes, a callout its label in bold in a frame, an image its alt as a comment, a figure its caption', () => {
  const out = toLatex(
    [
      { type: 'list', task: true, items: [{ content: [t('done')], checked: true }, { content: [t('[draft] next')] }] },
      { type: 'callout', tone: 'warning', content: [t('Mind the gap')] },
      { type: 'figure', caption: 'The map', child: { type: 'image', src: 'map.png', alt: 'A map' } },
    ],
    { body: true },
  );
  assert.equal(out, String.raw`\begin{itemize}
\item[$\boxtimes$] done
\item[$\square$] {}[draft] next
\end{itemize}

\begin{framed}
\textbf{Warning:} Mind the gap
\end{framed}

\begin{figure}[h]
\centering

% A map
\includegraphics[width=\linewidth]{map.png}

\caption{The map}
\end{figure}
`);
});

test('a block with no LaTeX form is its plain text, escaped, with an equation in it kept as math', () => {
  const out = toLatex([{ type: 'columns', columns: [[{ type: 'paragraph', text: '100% sure' }, { type: 'equation', tex: 'a^2 + b_1' }]] }], { body: true });
  assert.equal(out, '100\\% sure\n\n$a^2 + b_1$\n');
});

test('an equation whose TeX reads files or defines commands is written as escaped text, not run by pdflatex', () => {
  const out = toLatex([{ type: 'equation', tex: '\\input{x}' }], { body: true });
  assert.doesNotMatch(out, /\\input/);
  assert.match(out, /^\\texttt\{\\textbackslash\{\}input\\\{x\\\}\} \(equation not written as math/);
  for (const tex of ['\\openin1=/etc/hosts \\read1 to\\x', '\\immediate\\write18{ls}', '\\catcode`\\@=11', '\\csname input\\endcsname{x}', '\\def\\x{y}', '\\^^69nput{x}']) {
    const held = toLatex([{ type: 'columns', columns: [[{ type: 'equation', display: true, tex }]] }], { body: true });
    assert.doesNotMatch(held, /\\(input|include|openin|read|write|immediate|catcode|csname|def)(?![a-zA-Z])|\\\[/, tex);
  }
  assert.equal(toLatex([{ type: 'equation', tex: '\\left( x \\right) \\leq y' }], { body: true }), '$\\left( x \\right) \\leq y$\n');
});
