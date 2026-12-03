// SPDX-License-Identifier: Apache-2.0
// anchors --since --redirects: a map from each removed #anchor to its one clear new anchor, as JSON or as a
// small script a docs site loads so old #links keep landing (no network, no eval).

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isEntry = (e) => isMap(e) && ['doc', 'from', 'to'].every((k) => typeof e[k] === 'string');

// The script: finds this page's entries by its path (without .html, index.html or a trailing /), the longest
// doc path that ends it winning, and swaps an old #hash for its new one without a reload.
const SCRIPT = `(function (m) {
  var p, h;
  try { p = decodeURI(location.pathname).replace(/(\\/index)?(\\.html?)?\\/?$/, ''); h = decodeURIComponent(location.hash.slice(1)); } catch (e) { return; }
  if (!h) return;
  var to, best = 0;
  for (var i = 0; i < m.length; i++) {
    if (m[i].from !== h) continue;
    var d = m[i].doc.replace(/\\.(json|md|markdown)$/i, '').split('/');
    for (var k = 0; k < d.length && d.length - k > best; k++) {
      var s = '/' + d.slice(k).join('/');
      if (p === s.slice(1) || p.slice(-s.length) === s) { best = d.length - k; to = m[i].to; }
    }
  }
  if (to !== undefined) history.replaceState(history.state, '', '#' + encodeURIComponent(to));
})(
`;

/** The redirects file's text: the map as JSON, or (format js) the script, the map on its own last-but-one line. */
export function redirectsText(map, format) {
  if (format !== 'js') return `${JSON.stringify(map, null, 2)}\n`;
  const json = JSON.stringify(map).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `// portable-doc anchor redirects: an old #anchor becomes its new one on page load.\n${SCRIPT}${json}\n);\n`;
}

/** The map in an earlier redirects file's text (JSON, or the script's map line): { entries }, or { error }. */
export function readRedirects(text) {
  const line = /\n\}\)\(\n(.*)\n\);\n?$/.exec(text);
  let map;
  try {
    map = JSON.parse(line ? line[1] : text);
  } catch {
    return { error: 'not a redirects map' };
  }
  return Array.isArray(map) && map.every(isEntry) ? { entries: map } : { error: 'not a redirects map' };
}

/**
 * Earlier entries with the new ones added: an earlier chain to a new `from` now goes on to its `to`, an earlier
 * entry for the same doc and anchor is replaced, one whose old anchor is back is dropped, and none points to itself.
 */
export function mergeRedirects(earlier, added) {
  let out = earlier.map((e) => ({ doc: e.doc, from: e.from, to: e.to }));
  for (const n of added) {
    out = out.filter((e) => e.doc !== n.doc || (e.from !== n.from && e.from !== n.to));
    for (const e of out) if (e.doc === n.doc && e.to === n.from) e.to = n.to;
    out = out.filter((e) => e.from !== e.to);
    out.push({ doc: n.doc, from: n.from, to: n.to });
  }
  return out;
}
