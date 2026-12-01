// The reason codes page's Find a code box: it narrows the codes to those whose name or 'Refused when'
// sentence holds the letters typed. Hidden until its script runs, so with scripts off the full page shows.

// The pure match: the indexes of the entries ({ name, words }) whose name holds the letters, then those
// whose rule words hold them. Case-insensitive; an empty query keeps every entry in its order.
export function filterCodes(entries, query) {
  const letters = String(query).trim().toLowerCase();
  const byName = [];
  const byWords = [];
  entries.forEach((entry, index) => {
    if (entry.name.toLowerCase().includes(letters)) byName.push(index);
    else if (entry.words.toLowerCase().includes(letters)) byWords.push(index);
  });
  return [...byName, ...byWords];
}

const script = `<script>(() => {
  const filterCodes = ${filterCodes};
  const box = document.getElementById('find-code');
  const list = document.getElementById('code-list');
  const sections = [...list.querySelectorAll('section[data-words]')];
  const entries = sections.map((section) => ({ name: section.querySelector('h2 code').textContent, words: section.dataset.words }));
  const count = document.getElementById('find-code-count');
  const none = document.getElementById('find-code-none');
  const run = () => {
    const query = box.value.trim();
    const kept = filterCodes(entries, query);
    const rank = new Map(kept.map((index, order) => [index, order]));
    sections.forEach((section, index) => { section.hidden = !rank.has(index); });
    const order = (index) => rank.get(index) ?? sections.length + index;
    sections.map((section, index) => [section, order(index)]).sort((a, b) => a[1] - b[1]).forEach(([section]) => list.appendChild(section));
    count.textContent = query ? \`\${kept.length} of \${sections.length} match\` : \`\${sections.length} codes\`;
    none.hidden = kept.length > 0;
  };
  box.addEventListener('input', run);
  box.closest('.find').hidden = false;
  run();
})();</script>`;

// The box, the code sections in a list it narrows, and the script that runs it, in that order.
export function codesFinder(sections) {
  return `<div class="find" hidden><label for="find-code">Find a code</label> <input id="find-code" type="search" autocomplete="off" spellcheck="false"> <span id="find-code-count" role="status"></span></div><p id="find-code-none" hidden>No code name or rule holds those letters.</p><div id="code-list">${sections}</div>${script}`;
}
