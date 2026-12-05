// SPDX-License-Identifier: Apache-2.0
// lint's chart-caption rule: a chart, bar-chart or diagram that does not tell readers what it shows. A caption
// is its own caption, or the caption of the figure it sits in; a chart of more than one series names each,
// or its legend reads "series 2"; a chart with axes labels them, or its numbers measure nothing named.

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const filled = (v) => typeof v === 'string' && v.trim() !== '';
// The chart kinds the renderers draw on axes: line (the default) and bars.
const AXES_KINDS = new Set(['line', 'bars']);
const NAMES = { chart: 'chart', 'bar-chart': 'bar chart', diagram: 'diagram' };

// Does block `b` at `path` have a caption: its own, or its figure's.
function captioned(b, path, byPath) {
  if (filled(b.caption)) return true;
  if (!path.endsWith('/child')) return false;
  const parent = byPath.get(path.slice(0, -'/child'.length));
  return parent?.type === 'figure' && filled(parent.caption);
}

// Does chart `b` label an axis: an x label, or a title on either axis.
function labelled(b) {
  const axes = isMap(b.axes) ? b.axes : {};
  return (Array.isArray(axes.xLabels) && axes.xLabels.some(filled)) || filled(axes.xTitle) || filled(axes.yTitle);
}

/**
 * chart-caption, when `on` (portable-doc.json lint.chartCaption, which the strict profile sets): each chart,
 * bar-chart or diagram with no caption (its own or its figure's), each chart of two series or more whose series
 * are not all named (one problem naming them), and each line or bars chart with no x labels and no axis title.
 * `byPath` maps each block's pointer to the block, nested ones too, in document order.
 */
export function chartCaptionProblems(byPath, on) {
  if (on !== true) return [];
  const out = [];
  for (const [path, b] of byPath) {
    const name = NAMES[b.type];
    if (!name) continue;
    const kind = b.type === 'chart' ? (b.kind === 'bars' ? 'bar chart' : filled(b.kind) ? `${b.kind.trim()} chart` : 'line chart') : name;
    if (!captioned(b, path, byPath)) {
      const where = b.type === 'chart' || b.type === 'diagram' ? 'give it a caption' : 'put it in a figure with a caption';
      out.push({ rule: 'chart-caption', path, message: `the ${kind} has no caption, so readers and screen readers are left to guess what it shows; ${where} that says so` });
    }
    if (b.type !== 'chart') continue;
    const series = Array.isArray(b.series) ? b.series.filter(isMap) : [];
    const unnamed = series.flatMap((s, i) => (filled(s.label) ? [] : [i + 1]));
    if (series.length > 1 && unnamed.length) {
      const which = unnamed.length === 1 ? `series ${unnamed[0]}` : `series ${unnamed.slice(0, -1).join(', ')} and ${unnamed.at(-1)}`;
      out.push({ rule: 'chart-caption', path, message: `${which} of ${series.length} ${unnamed.length === 1 ? 'has' : 'have'} no label, so the legend names ${unnamed.length === 1 ? 'it' : 'them'} by number; give each series a label` });
    }
    if (AXES_KINDS.has(b.kind ?? 'line') && !labelled(b)) {
      out.push({ rule: 'chart-caption', path, message: `the ${kind} has no axis labels, so its numbers measure nothing named; give it axes.xLabels or axes.xTitle` });
    }
  }
  return out;
}
