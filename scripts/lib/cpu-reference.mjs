// The fixed work every CPU budget is scaled by (scripts/lib/cpu-budget.mjs): a small markdown-like parse and
// render, written here once and frozen. Lines are scanned by char code, emphasis and links read into objects,
// the tree walked to escaped HTML, and the words counted in a Map: the kind of work this repository's code
// does (short strings, small objects, a sticky regular expression, recursion), in plain JavaScript.
// It reads none of the code under test, so a slower parser here cannot slow the yardstick that judges it.
// The JSON round trip it replaced ran mostly in V8's C++ (JSON.parse, JSON.stringify, split), and read GitHub's
// ubuntu runners as 1.6 times slower than the Studio while the repository's own code ran 2.5 times slower there.
// scripts/cpu-budget.test.mjs pins this file's bytes: a change here changes every budget, so it lands with a new
// REFERENCE_MS measured on the Studio.

const LINK = /\[([^\]\n]*)\]\(([^)\s]*)\)/y;
const ESCAPE = /[&<>"]/g;
const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const TAG = { heading: 'h2', item: 'li', paragraph: 'p', em: 'em', strong: 'strong' };
const LINES = 3000;

/** LINES lines of headings, list items and paragraphs with emphasis, links, a tag and characters to escape. */
function sourceText() {
  const out = [];
  for (let i = 0; i < LINES; i++) {
    if (i % 5 === 0) out.push(`# Part ${i} of the guide`);
    else if (i % 5 === 1) out.push(`- item ${i} with *some* [link ${i}](/p/${i}) and <b>${i}</b>`);
    else out.push(`Line ${i} by the quay, *mark ${i}* and **strong ${i}** with [a](/x${i}) & "quotes".`);
  }
  return out.join('\n');
}
const SOURCE = sourceText();

function inline(text) {
  const out = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push({ type: 'text', value: plain });
    plain = '';
  };
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 42 /* * */) {
      const strong = text.charCodeAt(i + 1) === 42;
      const width = strong ? 2 : 1;
      const end = text.indexOf(strong ? '**' : '*', i + width);
      if (end > 0) {
        flush();
        out.push({ type: strong ? 'strong' : 'em', children: inline(text.slice(i + width, end)) });
        i = end + width - 1;
        continue;
      }
    } else if (code === 91 /* [ */) {
      LINK.lastIndex = i;
      const m = LINK.exec(text);
      if (m) {
        flush();
        out.push({ type: 'link', href: m[2], children: inline(m[1]) });
        i += m[0].length - 1;
        continue;
      }
    }
    plain += text[i];
  }
  flush();
  return out;
}

const block = (line) =>
  line.startsWith('# ') ? { type: 'heading', children: inline(line.slice(2)) }
  : line.startsWith('- ') ? { type: 'item', children: inline(line.slice(2)) }
  : { type: 'paragraph', children: inline(line) };

const escape = (text) => text.replace(ESCAPE, (ch) => ENTITY[ch]);

function render(nodes, words) {
  let html = '';
  for (const node of nodes) {
    if (node.type === 'text') {
      for (const word of node.value.split(/\s+/)) if (word) words.set(word, (words.get(word) ?? 0) + 1);
      html += escape(node.value);
    } else if (node.type === 'link') html += `<a href="${escape(node.href)}">${render(node.children, words)}</a>`;
    else html += `<${TAG[node.type]}>${render(node.children, words)}</${TAG[node.type]}>`;
  }
  return html;
}

/** The fixed work: parse SOURCE, render it to HTML, count its words. Returns the HTML length plus the distinct words. */
export function reference() {
  const words = new Map();
  return render(SOURCE.split('\n').map(block), words).length + words.size;
}
