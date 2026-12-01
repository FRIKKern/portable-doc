// The `pack` share form, before raw DEFLATE: the most common PortableDoc keys and type
// names become one-byte tokens, and a doc laid out as the editor lays it out (two-space
// indents) is sent minified behind LAID_OUT. Tokens are control bytes JSON text never
// holds raw, so a text with none of them swaps and swaps back to itself; packKeys refuses
// one that has any (null). The size rules are share.js's, passed in.

// Each phrase as JSON.stringify writes it, picked for the starter and the Block types
// examples; a longer phrase is swapped before any it holds. Never change or reorder
// one: a link's tokens are indexes into this list, and old links must still open.
const PHRASES = [
  '{"type":"text","value":"', '"type":"', '"blocks":[{', '","marks":[{"type":"', '"content":[', '"text":"',
  '"href":"', '"label":"', '"level":', '"ordered":', '"lang":"', '"value":', '"rows":[', '[{"type":"text","value":"',
  '"items":[', '"head":[', '"},{"type":"', '"},{"type":"text","value":"', '"title":"', '"tone":"', '"id":"',
  'code"', '\\n', '"status":"', '"},{', '"snapshot":[{', '"caption":"', '"priority":"',
];
// \t, \n and \r may stand raw in JSON text, so they are no token, and \x1f is LAID_OUT.
const TOKENS = [...'\x00\x01\x02\x03\x04\x05\x06\x07\x08\x0b\x0c\x0e\x0f\x10\x11\x12\x13\x14\x15\x16\x17\x18\x19\x1a\x1b\x1c\x1d\x1e'];
const PHRASE_OF = new Map(TOKENS.map((token, i) => [token, PHRASES[i]]));
const TOKEN_OF = new Map(PHRASES.map((phrase, i) => [phrase, TOKENS[i]]));
const PHRASE_RE = new RegExp([...PHRASES].sort((a, b) => b.length - a.length).map((p) => p.replace(/[[\]{}\\]/g, '\\$&')).join('|'), 'g');
const TOKEN_RE = /[\x00-\x08\x0b\x0c\x0e-\x1e]/g;
const RESERVED = /[\x00-\x08\x0b\x0c\x0e-\x1f]/;

const LAID_OUT = '\x1f';

export const packKeys = (text) => (RESERVED.test(text) ? null : text.replace(PHRASE_RE, (phrase) => TOKEN_OF.get(phrase)));
export const unpackKeys = (packed) => packed.replace(TOKEN_RE, (token) => PHRASE_OF.get(token));

// The bytes unpackKeys adds to `packed` (phrases are ASCII), counted without building it.
function tokenExtra(packed) {
  let extra = 0;
  for (const [token] of packed.matchAll(TOKEN_RE)) extra += PHRASE_OF.get(token).length - 1;
  return extra;
}

// The bytes JSON.stringify(JSON.parse(min), null, 2) adds to minified JSON `min`: newlines,
// indents and a space after each colon, counted without parsing or building it.
function layoutExtra(min) {
  let extra = 0;
  let depth = 0;
  for (const [piece] of min.matchAll(/"(?:[^"\\]|\\.)*"|\[\]|\{\}|[[\]{},:]/g)) {
    if (piece === '[' || piece === '{') extra += 1 + 2 * ++depth;
    else if (piece === ']' || piece === '}') extra += 1 + 2 * --depth;
    else if (piece === ',') extra += 1 + 2 * depth;
    else if (piece === ':') extra += 1;
  }
  return extra;
}

// The text to compress for a `pack` link, or null when the text holds a token byte.
// A text exactly as JSON.stringify(value, null, 2) writes it goes minified; its laid-out
// size is counted before it is built, so a deep doc is never laid out past its own size.
export function packDoc(text, { overCap, utf8Length }) {
  let min;
  try {
    min = JSON.stringify(JSON.parse(text));
    if (overCap(utf8Length(min) + layoutExtra(min), utf8Length(text)) || JSON.stringify(JSON.parse(min), null, 2) !== text) min = undefined;
  } catch {
    min = undefined; // not JSON, or nested too deep to lay out: sent as typed
  }
  if (min === undefined) return packKeys(text);
  return LAID_OUT + packKeys(min);
}

// The doc text of an inflated `pack` link. Each step is sized before it is built (the
// token swap, then the layout), so a small link cannot unpack past the cap.
export function unpackDoc(packed, { overCap, utf8Length, tooBig }) {
  if (overCap(utf8Length(packed) + tokenExtra(packed))) throw tooBig();
  const body = unpackKeys(packed);
  if (!body.startsWith(LAID_OUT)) return body;
  const min = body.slice(1);
  if (overCap(utf8Length(min) + layoutExtra(min))) throw tooBig();
  let text;
  try {
    text = JSON.stringify(JSON.parse(min), null, 2);
  } catch {
    throw new Error('This link is damaged: its packed doc does not unpack');
  }
  if (overCap(text)) throw tooBig(); // a number can lay out longer than it was sent (1e9)
  return text;
}
