// The reason codes page's Find a code box: it narrows the codes to those whose name or 'Refused when'
// sentence holds the letters typed. Hidden until its script runs, so with scripts off the full page shows.

// The pure match: codes whose name holds the letters come first, then codes whose rule words hold them,
// each group in page order. Case-insensitive; an empty query keeps every code. Returns the kept indexes.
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

// The box, its none line and the script, placed above the sections. The script reads each `section.code`'s
// name from its heading and its rule words from its first paragraph, the 'Refused when' sentence; since it runs
// before the sections are parsed, it waits for the page. Kept codes move to the top in filterCodes' order.
export function codesFinder() {
  return `<div class="find" hidden><label for="find-code">Find a code</label> <input id="find-code" type="search" autocomplete="off" spellcheck="false"> <span id="find-code-count" role="status"></span></div><p id="find-code-none" hidden>No code's name or rule holds those letters.</p><script>(() => {
  const filterCodes = ${filterCodes};
  const start = () => {
    const box = document.getElementById('find-code');
    const sections = [...document.querySelectorAll('section.code')];
    if (!sections.length) return;
    const parent = sections[0].parentNode;
    const end = sections[sections.length - 1].nextSibling;
    const entries = sections.map((section) => ({ name: section.querySelector('h2 code').textContent, words: section.querySelector('p').textContent.replace(/^Refused when /, '') }));
    const count = document.getElementById('find-code-count');
    const none = document.getElementById('find-code-none');
    const run = () => {
      const query = box.value.trim();
      const kept = filterCodes(entries, query);
      const shown = new Set(kept);
      const order = [...kept, ...sections.map((_, index) => index).filter((index) => !shown.has(index))];
      order.forEach((index) => { sections[index].hidden = !shown.has(index); parent.insertBefore(sections[index], end); });
      count.textContent = query ? \`\${kept.length} of \${sections.length} match\` : \`\${sections.length} codes\`;
      none.hidden = kept.length > 0;
    };
    box.addEventListener('input', run);
    box.closest('.find').hidden = false;
    run();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();</script>`;
}
