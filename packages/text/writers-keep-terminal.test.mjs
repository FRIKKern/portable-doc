// Every writer keeps a terminal block's commands apart from their output. A terminal holds a title,
// its commands and output (its code blocks: a line opening with a prompt, $ or #, is a command; a
// line after one ending in \ goes on with it; any other is output) and a footer. Each terminal in
// the shared cases (fixtures/), the goldens and the cases below is written alone by every writer in
// the registry (scripts/lib/writers.mjs) and read back: its lines must stand in a code form (a
// Markdown fence, a <pre>, a verbatim body, a [source] block), each command with its prompt and each
// output line byte for byte and in order, with the title before them and the footer after. The word
// test passes a writer that flattens a session into one paragraph or merges a command with its
// output, so a reader can no longer copy only the commands; this one does not.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, chunkText } from '../../scripts/lib/writers.mjs';
import { codeSource } from './blocks-prose.js';
import { fieldOf } from './read-aliases.js';
import { asList, isMap, str } from './util.js';

// What a writer may lose of a terminal, each with why: [writer, 'code' | 'command' | 'output' |
// 'extra' | 'language' | 'title' | 'footer', why]. 'code': no code form holds the lines. 'extra':
// the code holds lines the terminal does not. 'language': a console session's code is not marked as
// one. This list only shrinks: each row must excuse a case in this run.
const EXCUSED = [
  ['Slack messages', 'output', "Slack's mrkdwn has no fence longer than ```, so a ``` line in code is written ʼʼʼ (packages/text/chat.js), or it would end the fence"],
  ['Discord messages', 'output', "Discord's Markdown has no fence longer than ```, so a ``` line in code is written ʼʼʼ (packages/text/chat.js), or it would end the fence"],
];
// Writers this test does not read, each with why.
const UNREAD = {
  SSML: 'speech says a code block as its language and size, not its lines: packages/text/ssml.test.mjs pins it',
  OPML: "an outline is one line of words: a terminal is an outline of its plain text, its lines joined; the word test holds its words",
};
// A console session's languages: a Markdown fence of one shows prompts and output as a session.
const SESSION = ['console', 'shell-session'];
// The formats that write a code block's language where it can be read back.
const NAMES_LANGUAGE = ['markdown', 'typst', 'org', 'asciidoc', 'docbook', 'dita'];
const MARKUP = ['html', 'mjml', 'revealjs', 'xml', 'docbook', 'dita'];
// A prompt: $ or # or %, after a user@host:dir, or a > a shell writes before a line it reads on.
const PROMPT = /^(?:[\w.@:~/-]*[$#%]|>) /;

const trimEnds = (s) => s.replace(/\n+$/, '');
const words = (s) => (str(s).match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
const langOf = (info) => str(info).trim().split(/\s/)[0].toLowerCase();
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#13': '\r' };
const unescape = (s) => s.replace(/&(amp|lt|gt|quot|apos|#39|#13);/g, (_, e) => ENTITY[e]);
const dedent = (body, ind) => (ind ? body.split('\n').map((l) => (l.startsWith(ind) ? l.slice(ind.length) : l)).join('\n') : body);

/** Each code a pattern finds, in order: { index, end, source, info } (info: the fence's or tag's language). */
const pattern = (re, decode = (s) => s) => (output) =>
  [...output.matchAll(re)].map((m) => {
    const g = m.groups;
    return { index: m.index, end: m.index + m[0].length, source: decode(dedent(g.body ?? g.alt ?? '', g.ind ?? '')), info: g.lang ?? '' };
  });
const FENCE = /^(?<ind>[ \t]*)(?<f>`{3,}|~{3,})(?<lang>[^`\n]*)\n(?<body>[\s\S]*?)\n\k<ind>\k<f>[ \t]*$/gm;
const fences = pattern(FENCE);
const pres = pattern(/<pre\b[^>]*>(?<body>[\s\S]*?)<\/pre>/g, (s) => unescape(s.replace(/<[^>]*>/g, '')));
const roffText = (body) => body.split('\n').map((l) => l.replace(/^\\&/, '').replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\'))).join('\n');

/** Plain text marks no code: each source stands as whole lines, at one indent, after the one before. */
function plain(output, sources) {
  const lines = output.split('\n');
  const starts = [];
  lines.reduce((at, l) => (starts.push(at), at + l.length + 1), 0);
  const out = [];
  let at = 0;
  for (const source of sources) {
    const want = source.split('\n');
    for (let j = at; j < lines.length; j++) {
      const ind = lines[j].endsWith(want[0]) ? lines[j].slice(0, lines[j].length - want[0].length) : null;
      if (ind === null || ind.trim() !== '' || !want.every((w, k) => lines[j + k] === ind + w)) continue;
      out.push({ index: starts[j], end: starts[j + want.length - 1] + lines[j + want.length - 1].length, source, info: '' });
      at = j + want.length;
      break;
    }
  }
  return out;
}

/** Gemtext: each preformatted block between ``` toggle lines, its alt text the language; a block holding ``` has each line led by a space, taken off. */
function gemtext(output) {
  const out = [];
  let open = null;
  let at = 0;
  for (const line of output.split('\n')) {
    if (!line.startsWith('```')) {
      if (open) open.lines.push(line);
    } else if (!open) open = { index: at, info: line.slice(3).trim(), lines: [] };
    else {
      const held = open.lines.some((l) => l.includes('```'));
      out.push({ index: open.index, end: at + line.length, source: (held ? open.lines.map((l) => l.slice(1)) : open.lines).join('\n'), info: open.info });
      open = null;
    }
    at += line.length + 1;
  }
  return out;
}

const READERS = {
  gemtext,
  markdown: fences,
  typst: fences,
  discord: fences,
  // Slack shows &amp;, &lt; and &gt; in code as the characters.
  slack: pattern(FENCE, unescape),
  text: plain,
  jsonl: plain,
  html: pres,
  mjml: pres,
  revealjs: pres,
  latex: pattern(/\\begin\{(verbatim|lstlisting)\}(?:\[[^\]\n]*\])?\n(?<body>[\s\S]*?)\n\\end\{\1\}/g),
  xml: pattern(/<ac:plain-text-body>(?<body>[\s\S]*?)<\/ac:plain-text-body>/g, (s) => [...s.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)].map((m) => m[1]).join('')),
  roff: pattern(/^\.nf\n(?<body>[\s\S]*?)\n\.fi$/gm, roffText),
  docbook: pattern(/<programlisting(?: language="(?<lang>[^"]*)")?>(?<body>[\s\S]*?)<\/programlisting>/g, unescape),
  dita: pattern(/<codeblock(?: outputclass="language-(?<lang>[^"]*)")?>(?<body>[\s\S]*?)<\/codeblock>/g, unescape),
  org: pattern(/^(?<ind>[ \t]*)#\+BEGIN_(?:SRC (?<lang>\S+)|EXAMPLE)\n(?<body>[\s\S]*?)\n\k<ind>#\+END_(?:SRC|EXAMPLE)$/gm, (s) => s.replace(/^([ \t]*),(,*(?:\*|#\+))/gm, '$1$2')),
  asciidoc: pattern(/^(?:\[source,(?<lang>[^\]\n]*)\]\n)?(?<d>-{4,})\n(?<body>[\s\S]*?)\n\k<d>$/gm),
  wikitext: pattern(/<syntaxhighlight(?: lang="(?<lang>[^"]*)")?>\n(?<body>[\s\S]*?)\n<\/syntaxhighlight>/g),
  jira: pattern(/\{(?:code(?::[\w+#-]+)?|noformat)\}\n(?<body>[\s\S]*?)\n\{(?:code|noformat)\}/g),
  textile: pattern(/<pre>(?:<code class="(?<lang>[^"]*)">)?(?<body>[\s\S]*?)(?:<\/code>)?<\/pre>|^bc\. (?<alt>.*(?:\n.+)*)/gm),
  bbcode: pattern(/\[code\](?<body>[\s\S]*?)\[\/code\]/g, (s) => s.replace(/\[\u200b(?=\/code)/gi, '[')),
  rst: pattern(/^(?<ind>[ \t]*)\.\. code-block:: (?<lang>\S+)\n\n(?<body>(?:\k<ind> {3}.*(?:\n|$)|\n(?=\k<ind> {3}))*)/gm, (s) => trimEnds(s.replace(/^ {3}/gm, ''))),
};

/** Every terminal in `x`, at any depth, as [path, block]. */
function terminalsIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => terminalsIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (x.type === 'terminal') out.push([path, x]);
    for (const [key, value] of Object.entries(x)) terminalsIn(value, `${path}/${key}`, out);
  }
  return out;
}

/** A terminal's code: each code child's source, trailing line ends off, and language. */
const codesOf = (b) =>
  asList(fieldOf(b, 'children'))
    .filter((c) => isMap(c) && c.type === 'code' && codeSource(c).trim() !== '')
    .map((c) => ({ source: trimEnds(codeSource(c)), info: str(fieldOf(c, 'lang')) }));

/** Each line of a session's code, as a command (its prompt with it, or going on after a \) or as output. */
function linesOf(codes) {
  let goesOn = false;
  return codes.flatMap((c) => c.source.split('\n')).map((line) => {
    const kind = goesOn || PROMPT.test(line) ? 'command' : 'output';
    goesOn = kind === 'command' && line.endsWith('\\');
    return { line, kind };
  });
}

/** Whether `text`'s words hold `want`'s, in a row (true when `want` has none). */
const holds = (text, want, from = 0) => !words(want) || ` ${words(text)} `.indexOf(` ${words(want)} `, from) >= 0;

/** What a writer loses of a case's terminal: a Set of what the EXCUSED rows name. */
function losses(writer, c) {
  const { output, readBack } = writer.write([c.block]);
  const lost = new Set();
  // Read-back blocks stand for the output when they are the one terminal; else the output is read.
  const back = readBack?.length === 1 && readBack[0]?.type === 'terminal' ? readBack[0] : null;
  const view = writer.writes === 'jsonl' ? chunkText(output) : output;
  const got = back ? codesOf(back) : READERS[writer.writes](view, c.codes.map((x) => x.source));
  const text = (s) => unescape(MARKUP.includes(writer.writes) ? s.replace(/<[^>]*>/g, ' ') : s);
  if (back) {
    if (!holds(str(back.title), c.title)) lost.add('title');
    if (!holds(str(back.footer), c.footer)) lost.add('footer');
  } else if (!c.codes.length || !got.length) {
    // No code to stand between them: the title's words, then the footer's.
    const all = ` ${words(text(view))} `;
    const t = words(c.title) ? all.indexOf(` ${words(c.title)} `) : 0;
    if (t < 0) lost.add('title');
    else if (!holds(text(view), c.footer, t)) lost.add('footer');
  } else {
    if (!holds(`${text(view.slice(0, got[0].index))} ${got[0].info}`, c.title)) lost.add('title');
    if (!holds(text(view.slice(got.at(-1).end)), c.footer)) lost.add('footer');
  }
  if (!c.codes.length) return lost;
  if (!got.length) return lost.add('code');
  const gotLines = got.flatMap((g) => trimEnds(g.source).split('\n'));
  let at = 0;
  for (const { line, kind } of c.lines) {
    const k = gotLines.indexOf(line, at);
    if (k < 0) lost.add(kind);
    else at = k + 1;
  }
  if (!lost.has('command') && !lost.has('output') && gotLines.length !== c.lines.length) lost.add('extra');
  const session = c.codes.every((x) => SESSION.includes(langOf(x.info)));
  if (session && (back || NAMES_LANGUAGE.includes(writer.writes)) && !got.every((g) => SESSION.includes(langOf(g.info)))) lost.add('language');
  return lost;
}

const code = (value, lang = 'console') => ({ type: 'code', lang, value });
const terminal = (title, footer, ...children) => ({ type: 'terminal', title, ...(footer ? { footer } : {}), children });
const HAND = {
  'two commands, each with its output': terminal('Install', 'Ready to render', code('$ npm install portable-doc\nadded 1 package in 2s\n$ npx portable-doc --version\n1.4.0')),
  'a command going on after a trailing backslash': terminal('Render in a container', 'Done', code('$ docker run --rm \\\n    -v "$PWD":/work \\\n    pd render doc.json\nRendered doc.json (3 pages)', 'shell-session')),
  'output holding ```, < and </pre>': terminal('Notes', 'End of notes', code('$ cat note.md\n```\n<b>bold</b> </pre>\n```\n$ echo "done"\ndone')),
  // No footer, not live: Markdown writes it as one ```console fence, its title in the fence.
  'a # root prompt': terminal('As root', '', code('# apt-get install -y curl\nReading package lists... Done\n# whoami\nroot')),
  'a command with no output, live': { ...terminal('Build', 'idle', code('$ mkdir build'), code('$ cd build\n$ ls -A')), live: true },
};

/** Every terminal case: the shared cases' and goldens' terminals alone, then this test's, each once. */
async function cases() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, block] of Object.entries(HAND)) docs.push([`this test: ${name}`, [block]]);
  const seen = new Set();
  const out = [];
  for (const [doc, blocks] of docs) {
    for (const [path, b] of terminalsIn(blocks)) {
      const codes = codesOf(b);
      const live = b.live === true;
      const children = codes.length ? codes.map((x) => code(x.source, x.info)) : asList(fieldOf(b, 'children')).filter((k) => isMap(k) && k.type !== 'terminal');
      const block = { type: 'terminal', title: str(b.title), footer: str(b.footer), live, children };
      const key = JSON.stringify(block);
      if ((!codes.length && !words(b.title) && !words(b.footer)) || seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${path} of ${doc}`, block, title: str(b.title), footer: str(b.footer), codes, lines: linesOf(codes) });
    }
  }
  return out;
}

test("every writer keeps a terminal's prompts, commands and output byte for byte and in order in a code form, its title before and its footer after, or a listed row excuses it", async () => {
  const all = await cases();
  assert.ok(all.length > Object.keys(HAND).length, `${all.length} terminal cases: the shared cases hold none`);
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  for (const row of EXCUSED) assert.ok(row.length === 3 && str(row[2]).trim().length > 20, `EXCUSED ${row[0]} ${row[1]} needs a reason`);
  const used = new Set();
  const wrong = [];
  for (const writer of WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    assert.ok(writer.write([]).readBack || READERS[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    for (const c of all) {
      for (const what of losses(writer, c)) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses the ${what} of the terminal at ${c.where}`);
      }
    }
  }
  assert.deepEqual(wrong, [], `${wrong.length} terminals lost`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no case needs: take them out');
});

test('a ``` or </pre> in a terminal\'s output stays inside its code in Markdown, HTML and email, and Discord fences a terminal\'s code as console', () => {
  const by = (name) => WRITERS.find((w) => w.name === name);
  const block = HAND['output holding ```, < and </pre>'];
  const source = block.children[0].value;
  const md = by('readable Markdown').write([block]).output;
  assert.match(md, /^````console$/m);
  for (const name of ['readable Markdown', 'HTML', 'MJML']) {
    const w = by(name);
    assert.deepEqual(READERS[w.writes](w.write([block]).output).map((g) => g.source), [source], name);
  }
  const discord = by('Discord messages').write([HAND['two commands, each with its output']]).output;
  assert.match(discord, /^```console\n\$ npm install portable-doc\nadded 1 package in 2s\n\$ npx portable-doc --version\n1\.4\.0\n```$/m);
  // A command's prompt marks it; the line after a trailing \ goes on with it.
  assert.deepEqual(linesOf(codesOf(HAND['a command going on after a trailing backslash'])).map((l) => l.kind), ['command', 'command', 'command', 'output']);
});
