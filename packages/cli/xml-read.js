// SPDX-License-Identifier: Apache-2.0
// A small XML reader for `book --check`: is the text well-formed, and its elements as a tree.
// Not validating: no DTD, no named entities past the five XML has, namespace prefixes kept as written.

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const BARE_AMP = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
const TAG = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const ATTR = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const point = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd');
const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_, e) => ENTITY[e] ?? point(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));

/** `name` without its namespace prefix: `dc:title` is `title`. */
export const localName = (name) => name.slice(name.indexOf(':') + 1);

/** `node` and every element under it, in document order. Without recursion, so deep nesting costs no stack and each element is yielded in one step. */
export function* elements(node) {
  const stack = [node];
  while (stack.length) {
    const n = stack.pop();
    yield n;
    for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
  }
}

/**
 * The root element of XML `text` as { name, attrs, children, text }, `text` an element's own text and
 * CDATA. Throws an Error, "line N: what is wrong", when the text is not well-formed XML. With `names` it
 * names the tags it means too, as epub-check does.
 */
export function parseXml(text, { names = false } = {}) {
  let i = 0;
  const fail = (why, at = i) => {
    throw new Error(`line ${text.slice(0, at).split('\n').length}: ${why}`);
  };
  const doc = { name: '', attrs: {}, children: [], text: '' };
  const stack = [doc];
  const addText = (chunk, at) => {
    const amp = BARE_AMP.exec(chunk);
    if (amp) fail('a bare & (write &amp;)', at + amp.index);
    if (stack.length === 1 && chunk.trim()) fail('text outside the root element', at);
    stack.at(-1).text += chunk;
  };
  const skipTo = (end, what) => {
    const at = text.indexOf(end, i);
    if (at < 0) fail(`${what} is not closed`);
    i = at + end.length;
  };
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    addText(text.slice(i, lt < 0 ? text.length : lt), i);
    if (lt < 0) break;
    i = lt;
    if (text.startsWith('<!--', i)) skipTo('-->', 'a comment');
    else if (text.startsWith('<?', i)) skipTo('?>', 'a processing instruction');
    else if (text.startsWith('<![CDATA[', i)) {
      if (stack.length === 1) fail('CDATA outside the root element');
      const end = text.indexOf(']]>', i);
      if (end < 0) fail('a CDATA section is not closed');
      stack.at(-1).text += text.slice(i + 9, end);
      i = end + 3;
    } else if (text.startsWith('<!DOCTYPE', i)) {
      if (doc.children.length) fail('a DOCTYPE after the root element');
      skipTo(/^<!DOCTYPE[^>[]*\[/.test(text.slice(i)) ? ']>' : '>', 'the DOCTYPE');
    } else {
      TAG.lastIndex = i;
      const m = TAG.exec(text);
      if (!m) fail('a tag that is not well-formed');
      const [whole, close, name, attrText, selfClosing] = m;
      if (close) {
        if (attrText || selfClosing) fail(names ? `</${name}> has attributes` : 'a closing tag has attributes');
        const open = stack.length > 1 ? stack.pop() : null;
        if (open?.name !== name) fail(!names ? `a closing tag closes ${open ? 'another tag than the open one' : 'no open tag'}` : open ? `</${name}> closes <${open.name}>` : `</${name}> closes no open tag`);
      } else {
        const attrs = {};
        for (const [, key, double, single] of attrText.matchAll(ATTR)) {
          const value = double ?? single;
          if (Object.hasOwn(attrs, key)) fail(names ? `<${name}> has ${key} twice` : 'a tag has the same attribute twice');
          if (BARE_AMP.test(value)) fail(names ? `<${name}> ${key}: a bare & (write &amp;)` : 'a bare & in an attribute (write &amp;)');
          attrs[key] = decode(value);
        }
        if (stack.length === 1 && doc.children.length) fail(names ? `a second root element <${name}>` : 'a second root element');
        const node = { name, attrs, children: [], text: '' };
        stack.at(-1).children.push(node);
        if (!selfClosing) stack.push(node);
      }
      i += whole.length;
    }
  }
  if (stack.length > 1) fail(names ? `<${stack.at(-1).name}> is not closed` : 'a tag is not closed');
  if (!doc.children.length) fail('no root element');
  return doc.children[0];
}
