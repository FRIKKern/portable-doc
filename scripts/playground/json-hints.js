// The usual mistake behind a JSON parse error, read from the characters around the offset
// errorOffset finds: 'unexpected "}"' does not say the comma before it is the fault.
const WS = /[ \t\n\r]/;

// The last character before `offset` that is not white space, or ''.
const before = (text, offset) => {
  let i = offset - 1;
  while (i >= 0 && WS.test(text[i])) i -= 1;
  return i < 0 ? '' : text[i];
};

// A phrase naming the likely mistake at `offset` in `text`, or null when none fits.
export function hintAt(text, offset) {
  const c = text[offset];
  if (c === undefined) return null;
  const prev = before(text, offset);
  if ((c === '}' || c === ']') && prev === ',') return 'JSON allows no comma after the last item';
  if (c === "'") return 'single quotes: JSON strings take double quotes';
  if (c === '/' && (text[offset + 1] === '/' || text[offset + 1] === '*')) return 'JSON has no comments';
  if (c === '#') return 'JSON has no comments';
  if (/^[A-Za-z_$][\w$]*[ \t\n\r]*:/.test(text.slice(offset, offset + 200))) return 'a key needs double quotes';
  // A value ends, and another starts with nothing between them.
  if (/["\]}\dle]/.test(prev) && /["{[\-\dtfn]/.test(c)) return 'a comma is missing between two items';
  return null;
}
