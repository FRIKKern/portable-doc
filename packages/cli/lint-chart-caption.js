// SPDX-License-Identifier: Apache-2.0
// lint's chart-caption rule: a chart, bar chart or diagram that does not tell readers what it shows. A figure with
// no caption leaves readers and screen readers guessing; unnamed series leave a legend of "series 1, series 2";
// a chart with no axis labels leaves its points standing for nothing. Not fixable: the words need a person.

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blank = (v) => typeof v !== 'string' || v.trim() === '';
// A figure's words: its caption, or the title a bar chart may carry instead.
const uncaptioned = (b) => blank(b.caption) && blank(b.title);
// Chart kinds drawn with no axes; line and bars (and any other kind, which draws a line) have them.
const NO_AXES = new Set(['pie', 'donut', 'doughnut']);
// Axis labels: a tick label on x (axes.xLabels), or a title on either axis.
const hasAxisLabels = (axes) => isMap(axes) && ((Array.isArray(axes.xLabels) && axes.xLabels.some((l) => !blank(l))) || !blank(axes.xTitle) || !blank(axes.yTitle));
const listed = (ns) => (ns.length === 1 ? `${ns[0]}` : `${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`);

/**
 * chart-caption, when `on` (portable-doc.json lint.chartCaption, which the strict profile sets): each chart, bar-chart
 * and diagram under `byPath` (pointer to block, nested ones too, in document order) with no caption; each chart of more
 * than one series some of which have no name (label), named once with their numbers; and each chart whose kind has
 * axes with no axis labels (axes.xLabels, xTitle or yTitle). { rule, path, message } in document order.
 */
export function chartCaptionProblems(byPath, on, show = String) {
  if (on !== true) return [];
  const out = [];
  const add = (path, message) => out.push({ rule: 'chart-caption', path, message });
  for (const [path, b] of byPath) {
    if (b.type === 'diagram' || b.type === 'bar-chart') {
      const what = b.type === 'diagram' ? 'diagram' : 'bar chart';
      if (uncaptioned(b)) add(path, `the ${what} has no caption, so readers and screen readers are left to guess what it shows; give it a caption that says so`);
      continue;
    }
    if (b.type !== 'chart') continue;
    const kind = typeof b.kind === 'string' && b.kind.trim() !== '' ? b.kind.trim() : 'line';
    const what = kind === 'bars' ? 'bar chart' : NO_AXES.has(kind) ? `${show(kind)} chart` : 'line chart';
    if (uncaptioned(b)) add(path, `the ${what} has no caption, so readers and screen readers are left to guess what it shows; give it a caption that says so`);
    const series = Array.isArray(b.series) ? b.series : [];
    if (series.length > 1) {
      const unnamed = series.flatMap((s, i) => (isMap(s) && blank(s.label) && blank(s.name) ? [i + 1] : []));
      if (unnamed.length) {
        const which = unnamed.length === 1 ? `series ${unnamed[0]} has no name` : `series ${listed(unnamed)} have no names`;
        add(path, `of the ${what}'s ${series.length} series, ${which}, so its legend reads "series ${unnamed[0]}"; give each series a label`);
      }
    }
    if (!NO_AXES.has(kind) && !hasAxisLabels(b.axes)) add(path, `the ${what} has no axis labels, so readers cannot tell what its points stand for; give axes.xLabels, or an axis title`);
  }
  return out;
}
