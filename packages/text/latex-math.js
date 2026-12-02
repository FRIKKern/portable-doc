// SPDX-License-Identifier: Apache-2.0
// Which equation TeX toLatex writes as math. The pdflatex that builds the .tex runs every command
// in it, and TeX can read and write files, define commands and build a command's name out of
// characters (\csname, \UseName, ^^5c, \ExplSyntaxOn ...), so a blocklist always misses one. An
// equation is written as math only when each command in it is a math command named here, each
// environment one of ENVIRONMENTS, and it holds no character that leaves math or hides TeX:
// $ (ends the math), % (a comment eats the closing $), # (a parameter), ^^ (a character by its
// code, such as ^^5c for \), or a backslash before anything but an ASCII letter or the spacing
// and escape characters in SYMBOLS. Anything else is written as text with a notice.

const words = (s) => s.trim().split(/\s+/);

// amsmath and amssymb math, as the preamble loads them, and the core math of LaTeX.
const COMMANDS = new Set(words(`
  alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa varkappa lambda mu nu xi pi varpi rho varrho
  sigma varsigma tau upsilon phi varphi chi psi omega digamma
  Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega varGamma varDelta varTheta varLambda varXi varPi varSigma varUpsilon varPhi varPsi varOmega
  aleph beth gimel daleth hbar hslash ell wp Re Im imath jmath partial nabla infty forall exists nexists emptyset varnothing neg lnot
  angle measuredangle sphericalangle prime backprime triangle triangledown vartriangle bigtriangleup bigtriangledown blacktriangle blacktriangledown
  top bot surd flat natural sharp clubsuit diamondsuit heartsuit spadesuit dagger ddagger S P checkmark circledR maltese
  square blacksquare Box Diamond diamond lozenge blacklozenge bigstar star ast circ bullet cdot cdotp ldotp centerdot
  cdots ldots dots dotsb dotsc dotsi dotsm dotso vdots ddots colon
  pm mp times div setminus smallsetminus cup cap sqcup sqcap uplus vee wedge lor land oplus ominus otimes oslash odot bigcirc
  dotplus divideontimes ltimes rtimes leftthreetimes rightthreetimes curlyvee curlywedge barwedge veebar doublebarwedge
  boxplus boxminus boxtimes boxdot circledast circledcirc circleddash intercal amalg wr Cap Cup doublecap doublecup
  triangleleft triangleright
  leq le geq ge neq ne equiv approx approxeq sim simeq cong propto ll gg lll ggg asymp doteq doteqdot bumpeq Bumpeq
  leqq geqq leqslant geqslant lesssim gtrsim lessapprox gtrapprox lessgtr gtrless lesseqgtr gtreqless eqslantless eqslantgtr
  nless ngtr nleq ngeq nleqq ngeqq nleqslant ngeqslant lneq gneq lneqq gneqq lnsim gnsim lnapprox gnapprox nsim ncong
  prec succ preceq succeq precsim succsim precapprox succapprox nprec nsucc npreceq nsucceq precneqq succneqq
  subset supset subseteq supseteq subseteqq supseteqq subsetneq supsetneq subsetneqq supsetneqq nsubseteq nsupseteq Subset Supset
  sqsubset sqsupset sqsubseteq sqsupseteq in notin ni owns mid nmid parallel nparallel perp models vdash dashv vDash Vdash Vvdash
  nvdash nvDash nVdash smile frown therefore because between pitchfork backsim backsimeq eqcirc circeq triangleq thicksim thickapprox
  risingdotseq fallingdotseq trianglelefteq trianglerighteq ntriangleleft ntriangleright ntrianglelefteq ntrianglerighteq
  vartriangleleft vartriangleright blacktriangleleft blacktriangleright shortmid shortparallel nshortmid nshortparallel
  to gets mapsto longmapsto rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow longrightarrow longleftarrow
  longleftrightarrow Longrightarrow Longleftarrow Longleftrightarrow uparrow downarrow updownarrow Uparrow Downarrow Updownarrow
  nearrow searrow swarrow nwarrow hookrightarrow hookleftarrow rightharpoonup rightharpoondown leftharpoonup leftharpoondown
  rightleftharpoons leftrightharpoons upharpoonleft upharpoonright downharpoonleft downharpoonright rightrightarrows leftleftarrows
  rightleftarrows leftrightarrows upuparrows downdownarrows twoheadrightarrow twoheadleftarrow rightarrowtail leftarrowtail
  looparrowright looparrowleft curvearrowright curvearrowleft circlearrowright circlearrowleft Lsh Rsh Lleftarrow Rrightarrow
  multimap rightsquigarrow leftrightsquigarrow nrightarrow nleftarrow nleftrightarrow nRightarrow nLeftarrow nLeftrightarrow
  implies impliedby iff xrightarrow xleftarrow
  sum prod coprod int iint iiint iiiint idotsint oint bigcup bigcap bigsqcup bigvee bigwedge bigoplus bigotimes bigodot biguplus
  lim limsup liminf sup inf max min arg det exp log ln lg gcd deg dim ker hom Pr injlim projlim varlimsup varliminf varinjlim varprojlim
  sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth mod bmod pmod pod
  frac dfrac tfrac cfrac binom dbinom tbinom genfrac sqrt root of overline underline overbrace underbrace overset underset stackrel
  overrightarrow overleftarrow overleftrightarrow underrightarrow underleftarrow underleftrightarrow
  hat widehat check tilde widetilde acute grave dot ddot dddot ddddot breve bar vec mathring
  left right middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr bigm Bigm biggm Biggm
  langle rangle lfloor rfloor lceil rceil lvert rvert lVert rVert vert Vert lbrace rbrace backslash ulcorner urcorner llcorner lrcorner
  mathrm mathbf mathit mathsf mathtt mathcal mathbb mathfrak mathnormal boldsymbol pmb text textrm textbf textit textsf texttt textnormal
  textup emph mbox operatorname displaystyle textstyle scriptstyle scriptscriptstyle limits nolimits substack
  quad qquad enspace thinspace medspace thickspace negthinspace negmedspace negthickspace hspace mspace hfill
  phantom hphantom vphantom smash mathstrut strut boxed not tag notag nonumber hline cline
  mathop mathbin mathrel mathord mathopen mathclose mathpunct sideset hdots intertext
  rm bf it sf tt cal
`));

// The environments an equation may open: amsmath's inner ones, never one that ends the math.
const ENVIRONMENTS = new Set(words('aligned alignedat gathered split cases matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix smallmatrix array subarray'));

// What may follow a backslash besides a letter: spacing, a line break, and escaped specials.
const SYMBOLS = new Set([',', ';', ':', '!', '>', '/', ' ', '\\', '{', '}', '|', '#', '%', '&', '_', '$']);

/** Why `tex` is not written as math, or null when every command in it is a math command named here. */
export function unsafeMath(tex) {
  if (/[$%#]/.test(tex.replace(/\\./gs, ''))) return 'it holds $, % or #, which end the math, hide TeX or define';
  // TeX ends a line at CR, LF or CRLF; two line ends with only spaces between are a blank line.
  if (/(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n|\r|\n)|\f/.test(tex)) return 'it holds a blank line, which TeX reads as a paragraph break';
  if (tex.includes('^^')) return 'it holds ^^, which writes a character by its code';
  // Braces and environments must close inside the equation, or what follows it in the doc
  // (a code block's text, say) would be read as an argument of a command opened here.
  let depth = 0;
  const open = [];
  let lefts = 0;
  for (let i = 0; i < tex.length; i++) {
    if (tex[i] === '{') depth += 1;
    if (tex[i] === '}' && --depth < 0) return 'it closes a brace it did not open';
    if (tex[i] !== '\\') continue;
    const next = tex[i + 1];
    if (next === undefined) return 'it ends with a backslash';
    if (!/[A-Za-z]/.test(next)) {
      if (!SYMBOLS.has(next)) return `\\${next} is not a math command`;
      i += 1;
      continue;
    }
    const name = /^[A-Za-z]+/.exec(tex.slice(i + 1))[0];
    // In XeTeX and LuaTeX a letter that is not ASCII joins the name, which is then not the one read here.
    if (/^[^\x00-\x7f]/.test(tex.slice(i + 1 + name.length))) return `\\${name} runs into a character that is not ASCII`;
    if (name === 'begin' || name === 'end') {
      const env = /^[ \t]*\{([A-Za-z]+\*?)\}/.exec(tex.slice(i + 1 + name.length));
      if (!env || !ENVIRONMENTS.has(env[1])) return `\\${name}${env ? `{${env[1]}}` : ''} is not a math environment`;
      if (name === 'begin') open.push(env[1]);
      else if (open.pop() !== env[1]) return `\\end{${env[1]}} does not close the environment open there`;
      i += env[0].length; // the braces of the name are balanced; skip them
    } else if (!COMMANDS.has(name)) return `\\${name} is not a math command`;
    if (name === 'left') lefts += 1;
    if (name === 'right' && --lefts < 0) return 'it has a \\right with no \\left';
    i += name.length;
  }
  if (depth !== 0) return 'it leaves a brace open';
  if (open.length) return `it leaves \\begin{${open.at(-1)}} open`;
  if (lefts !== 0) return 'it has a \\left with no \\right';
  return null;
}
