// The reason codes page's Find a code box: a labelled input that narrows the codes to those whose name
// or 'Refused when' sentence holds the letters typed. Hidden until its script runs, so with scripts off
// the full page shows as before, as the index's Find a block type box does.

// The finder's pure match over entries { name, words }: codes whose name holds the letters come first, then
// codes whose rule text holds them, each in page order. Case-insensitive; an empty query keeps every code.
export function filterCodes(entries, query) {
  const letters = String(query).trim().toLowerCase();
  const byName = [];
  const byRule = [];
  entries.forEach((entry, index) => {
    if (entry.name.toLowerCase().includes(letters)) byName.push({ index, by: 'name' });
    else if (entry.words.toLowerCase().includes(letters)) byRule.push({ index, by: 'rule' });
  });
  return [...byName, ...byRule];
}

// The box, its count, the none line and the script that drives them over each section.code[data-words]:
// a kept code shows, name matches first; the rest hide; cleared, every code shows in page order.
export function codesFinder() {
  return `<div class="find" hidden><label for="find-code">Find a code</label> <input id="find-code" type="search" autocomplete="off" spellcheck="false"> <span id="find-code-count" role="status"></span></div><p id="find-code-none" hidden>No code name or rule holds those letters.</p><script>(() => {
  const filterCodes = ${filterCodes};
  const box = document.getElementById('find-code');
  const sections = [...document.querySelectorAll('section.code[data-words]')];
  const entries = sections.map((section) => ({ name: section.querySelector('h2').textContent, words: section.dataset.words }));
  const count = document.getElementById('find-code-count');
  const none = document.getElementById('find-code-none');
  const run = () => {
    const query = box.value.trim();
    const kept = filterCodes(entries, query);
    const rank = new Map(kept.map((match, order) => [match.index, order]));
    sections.forEach((section, index) => { section.hidden = !rank.has(index); });
    const order = (index) => rank.get(index) ?? sections.length + index;
    sections.map((section, index) => [section, order(index)]).sort((a, b) => a[1] - b[1]).forEach(([section]) => section.parentNode.appendChild(section));
    count.textContent = query ? \`\${kept.length} of \${sections.length} match\` : \`\${sections.length} codes\`;
    none.hidden = kept.length > 0;
  };
  box.addEventListener('input', run);
  box.closest('.find').hidden = false;
  run();
})();</script>`;
}
