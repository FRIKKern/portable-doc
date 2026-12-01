// The usual mistake behind a JSON parse error, read from the characters around the offset
// errorOffset finds: 'unexpected "}"' does not say the comma before it is the fault.
const WS = /[ \t\n\r]/;

// The last character before `offset` that is not white space, or ''.
const before = (text, offset) => {
  let i = offset - 1;
  while (i >= 0 && WS.test(text[i])) i -= 1;
  return i < 0 ? '' : text[i];
};

// Read up to `offset`: is a string open there, and did the last string opened sit in key place
// (an object's first item, or after a comma in an object)?
const scan = (text, offset) => {
  const stack = [];
  let open = false, last = '', lead = '', container = '';
  for (let i = 0; i < offset; i += 1) {
    const c = text[i];
    if (open) {
      if (c === '\\') i += 1;
      else open = c !== '"';
    } else if (c === '"') [open, lead, container] = [true, last, stack.at(-1)];
    else if (c === '{' || c === '[') stack.push(c);
    else if (c === '}' || c === ']') stack.pop();
    if (!open && !WS.test(c)) last = c;
  }
  return { open, key: container === '{' && (lead === '{' || lead === ',') };
};

// A phrase naming the likely mistake at `offset` in `text`, or null when none fits.
export function hintAt(text, offset) {
  const c = text[offset];
  if (c === undefined) return null;
  const prev = before(text, offset);
  if ((c === '}' || c === ']') && prev === ',') return 'JSON allows no comma after the last item';
  if (c === "'") return 'single quotes: JSON strings take double quotes';
  if ('\u201C\u201D\u2018\u2019'.includes(c)) return 'curly quotes: JSON strings take straight double quotes';
  if (c === '/' && (text[offset + 1] === '/' || text[offset + 1] === '*')) return 'JSON has no comments';
  if (c === '#') return 'JSON has no comments';
  if (/^[A-Za-z_$][\w$]*[ \t\n\r]*:/.test(text.slice(offset, offset + 200))) return 'a key needs double quotes';
  if (/^-?(?:undefined|NaN|Infinity)(?![\w$])/.test(text.slice(offset, offset + 10))) return 'undefined, NaN and Infinity are not JSON values; use null or a number';
  const { open, key } = scan(text, offset);
  if ((c === '\n' || c === '\r') && open) return 'a line break inside a string: write \\n';
  if (prev === '"' && key && !open) return 'a colon is missing after the key';
  // A value ends, and another starts with nothing between them.
  if (/["\]}\dle]/.test(prev) && /["{[\-\dtfn]/.test(c)) return 'a comma is missing between two items';
  return null;
}
