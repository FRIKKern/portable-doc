// npm run hero draws the README from the insert-after golden. No browser,
// clock, network or build needed. The renderers replay this case in check-readme.test.mjs.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { applyOp } from '../packages/cli/ops/apply.js';
import { escapeXML, frame, poses, strip, wordmark } from './hero/brand.mjs';

const file = path => new URL('../' + path, import.meta.url);
const example = 'goldens/ops/insert-after.json';
const { before, op, after } = JSON.parse(readFileSync(file(example)));
assert.deepEqual(applyOp(before, op), { ok: true, value: after });
const [heading, section] = after.blocks;
const [intro, note, list] = section.blocks;
const message = note.content[0].value;
const bytes = Buffer.from(message);
assert.equal(bytes.length, 30, 'Recheck the type and byte rows when the example changes');

// BarkUI p-neutral, with the original parcel's three thread colors.
const inks = {
  light: { bg: '#f7f7f7', paper: '#ffffff', well: '#efefef', edge: '#c1c1c1', rule: '#d4d4d4', ink: '#141414',
    muted: '#585858', rose: '#e5577a', tint: '#fff1f4', mark: '#a6274c', good: '#20823d', ok: '#2ea043', lid: '#d2baa0', box: '#896b52' },
  dark: { bg: '#181818', paper: '#1f1f1f', well: '#2c2c2c', edge: '#444444', rule: '#393939', ink: '#ededed',
    muted: '#bcbcbc', rose: '#e5577a', tint: '#38232b', mark: '#ff99b1', good: '#5cda9d', ok: '#3fcf8e', lid: '#f3eee4', box: '#bfa28a' },
};
const vars = mode => `svg{${Object.entries(inks[mode]).map(([k, v]) => `--${k}:${v}`).join(';')}}`;
const color = key => `var(--${key})`;
const font = name => readFileSync(file(`scripts/hero/${name}-var-latin.woff2`)).toString('base64');
const type = `/* Geist and Geist Mono, The Geist Project Authors. SIL OFL 1.1 in scripts/hero/Geist-OFL.txt */
@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font('Geist')}) format("woff2");font-weight:100 900}
@font-face{font-family:"Geist Mono";src:url(data:font/woff2;base64,${font('GeistMono')}) format("woff2");font-weight:100 900}
text{font-family:Geist,system-ui,sans-serif}
.mono{font-family:"Geist Mono",ui-monospace,monospace}
path,rect{shape-rendering:crispEdges;fill-rule:evenodd}
@media(max-width:520px){path,rect{shape-rendering:geometricPrecision}text{font-weight:540}text[font-weight="650"],text[font-weight="690"]{font-weight:690}}
g[class]{transform-box:fill-box}`;

function text(x, y, str, size = 15, weight = 450, ink = 'ink', anchor = 'start', cls = '') {
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color(ink)}" text-anchor="${anchor}" class="${cls}">${escapeXML(str)}</text>`;
}
const mono = (x, y, str, ink = 'muted', anchor = 'start', size = 12) => text(x, y, str, size, 500, ink, anchor, 'mono');
const rect = (x, y, w, h, ink) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color(ink)}"/>`;
const path = (d, ink) => `<path d="${d}" fill="${color(ink)}"/>`;
const at = (x, y, body) => `<g transform="translate(${x} ${y})">${body}</g>`;
function knit(x, y, w, h, fill, border) {
  const edge = (w, h, ink) => path(`M4 0H${w-4}v2h2v2h2V${h-4}h-2v2h-2v2H4v-2H2v-2H0V4h2V2h2Z`, ink);
  return at(x, y, border ? edge(w, h, border) + at(1, 1, edge(w - 2, h - 2, fill)) : edge(w, h, fill));
}
const icon = {
  check: 'M0 6h4v2h2v2h2V8h2V6h2V4h2V2h4v4h-2v2h-2v2h-2v2h-2v2H8v2H6v-2H4v-2H2v-2H0Z',
  plus: 'M6 0h2v6h6v2H8v6H6V8H0V6h6Z',
  web: 'M2 0h16v2h2v12h-2v2H2v-2H0V2h2ZM2 6v8h16V6ZM4 2v2h2V2Zm4 0v2h2V2Z',
  react: 'M4 0h4v2H6v4H4v4h2v4h2v2H4v-2H2v-4H0V6h2V2h2Zm8 0h4v2h2v4h2v4h-2v4h-2v2h-4v-2h2v-4h2V6h-2V2h-2ZM8 6h4v4H8Z',
  md: 'M0 2h4v2h2v2h2V4h2V2h4v12h-4V8H8v2H6V8H4v6H0ZM18 2h2v8h2v2h-2v2h-2v-2h-2v-2h2Z',
  info: 'M6 0h4v4H6ZM4 6h6v8h2v2H4v-2h2V8H4Z',
  page: 'M2 0h12v2h2v2h2v2h2v18H0V2h2ZM2 2v20h16V8h-6V2ZM6 10h8v2H6Zm0 4h8v2H6Z',
};

// Each interval is a hard cut unless it opts into a short glide or a counted
// stitch. The underlying CSS is the finished frame, including without motion.
const loop = 22;
const still = 17.5;
const ease = 'cubic-bezier(.2,.8,.2,1)';
const cut = 'steps(1,end)';
const css = [];
const shift = (x, y) => `transform:translate(${x}px,${y}px)`;
function track(points, body) {
  const name = `t${css.length}`;
  const base = points.findLast(([time]) => time <= still)[1];
  const frames = points.concat([[loop, points[0][1]]]).map(([t, value, timing = cut]) =>
    `${+(100*t/loop).toFixed(4)}%{${value}${timing === cut ? '' : ';animation-timing-function:' + timing}}`);
  css.push(`.${name}{${base};animation:${name} ${loop}s ${cut} infinite}@keyframes ${name}{${frames.join('')}}`);
  return `<g class="${name}">${body}</g>`;
}

function show(start, end, body, invert = false) {
  const off = invert ? 'opacity:1' : 'opacity:0';
  const on = invert ? 'opacity:0' : 'opacity:1';
  return track([[0, off], [start, on], [end, off]], body);
}

function reveal(start, end, body, steps = 8, duration = .24) {
  const left = 'clip-path:inset(-4px 100% -4px 0)';
  const full = 'clip-path:inset(-4px 0)';
  return show(start, end, track([[0, left], [start, left, `steps(${steps},end)`], [start + duration, full], [end, left]], body));
}

const check = (x, y, t, end) => reveal(t, end, at(x, y, path(icon.check, 'ok')));
const add = 2.3, clear = 20.6;
const targets = [10.8, 13.8, 16.6];

function windowBar() {
  const badge = at(28, 24, path(icon.page, 'ink') + rect(6, 2, 4, 6, 'rose'));
  let bar = badge + text(60, 42, 'PortableDoc', 16, 670) + mono(178, 41, example, 'muted', 'start', 14);
  const counts = ['Edit ready', 'Checking edit', 'Rendering', '1 of 3 matched', '2 of 3 matched', '3 of 3 matched'];
  const phases = [0, 5.4, 9.6, ...targets.map(t => t + .52), 19.9];
  counts.forEach((label, i) => {
    const words = text(750, 42, label, 14, 560, i === 5 ? 'good' : 'muted', 'end');
    bar += i === 0 ? show(phases[1], phases.at(-1), words, true) : show(phases[i], phases[i+1], words);
  });
  targets.forEach((t, i) => {
    const x = 764 + i * 14;
    bar += rect(x, 32, 10, 10, 'rule') + show(t + .52, 19.9, rect(x, 32, 10, 10, 'ok'));
  });
  return bar + rect(9, 64, 812, 1, 'edge');
}

function editor() {
  let page = knit(24, 82, 286, 388, 'paper', 'edge') + rect(25, 128, 284, 1, 'rule');
  const tools = text(44, 111, 'H1', 14, 620) + rect(78, 96, 1, 18, 'rule') + text(96, 111, 'B', 16, 760)
    + at(126, 100, path('M4 0h8v2h-2v4H8v4H6v2h2v2H0v-2h2V8h2V4h2V2H4Z', 'ink'))
    + [0, 6, 12].map(d => rect(158, 98 + d, 2, 2, 'ink') + rect(164, 98 + d, 12, 2, 'ink')).join('');
  const button = (bg, ink) => knit(194, 90, 104, 30, bg) + at(206, 98, path(icon.plus, ink)) + text(230, 110, 'Callout', 14, 580, ink);
  page += tools + show(2.14, add, button('ink', 'paper'), true) + show(2.14, add, button('rose', 'ink'));
  page += text(44, 163, heading.text, 22, 690) + text(44, 194, section.title, 16, 620) + text(44, 218, intro.content[0].value);
  const items = list.items.map(([item], i) => mono(46, 260 + i*26, `${i+1}.`, 'muted', 'start', 14) + text(72, 260 + i*26, item.value)).join('');
  page += track([[0, shift(0, 0)], [add, shift(0, 0), ease], [add+.24, shift(0, 72)], [clear, shift(0, 72), ease], [clear+.24, shift(0, 0)]], items);
  const card = knit(40, 234, 254, 64, 'tint') + rect(40, 238, 4, 56, 'rose');
  const label = at(54, 246, path(icon.info, 'mark')) + text(78, 260, note.title, 16, 650);
  page += reveal(add+.2, clear, card) + show(add+.44, clear, label);
  // The words appear in bursts, then the insertion caret rests.
  const words = message.split(' ');
  const stops = [2.84, 3.02, 3.26, 3.52, 3.86, clear];
  words.forEach((_, i) => {
    page += show(stops[i], stops[i+1], text(54, 284, words.slice(0, i+1).join(' ')));
  });
  page += show(3.86, 4.34, rect(266, 270, 2, 18, 'rose')) + show(4.86, 5.28, rect(266, 270, 2, 18, 'rose'));

  page += rect(25, 384, 284, 1, 'rule') + rect(25, 385, 284, 80, 'bg');
  for (const [i, [key, value]] of [['op', op.op], ['afterId', op.afterId], ['block.type', note.type]].entries()) {
    page += mono(44, 408+i*22, key) + mono(148, 408+i*22, value, i === 2 ? 'mark' : 'ink', 'start', 14);
  }
  page += check(274, 400, 5.2, clear);
  const pointer = path('M0 0h4v2h2v2h2v2h2v2h2v2h2v2h2v2h2v2h-6v4h2v4H8v-4H6v-4H4v2H2v2H0Z', 'paper')
    + path('M2 4h2v2h2v2h2v2h2v2h2v2H8v4h2v4H8v-4H6v-4H4v2H2Z', 'ink');
  const edge = shift(292, -24), buttonTip = shift(260, 110);
  page += track([[0, edge], [1.46, edge, 'ease-out'], [1.94, buttonTip], [add, buttonTip, 'ease-in'], [2.64, edge]], pointer);
  return page;
}

// A handoff moves along the stitched paths in whole 2 px steps. Long paths
// turn only at the junction. Leave the completed route lit until reset.
function route(points, start, end, ink) {
  const [x, y] = points[0];
  const wire = `M${points.map(p => p.join(' ')).join('L')}`;
  const length = points.slice(1).reduce((sum, [a,b], i) => sum + Math.abs(a-points[i][0]) + Math.abs(b-points[i][1]), 0);
  const speed = length / .86;
  let time = start;
  const positions = [[0, shift(x,y)]];
  for (const [i, [a,b]] of points.slice(1).entries()) {
    const [u,v] = points[i];
    const n = Math.abs(u-a) + Math.abs(v-b);
    positions.push([time, shift(u,v), `steps(${n/2},end)`]);
    time += n/speed;
  }
  positions.push([time, shift(...points.at(-1))]);
  const thread = shade => `<path d="${wire}" fill="none" stroke="${color(shade)}" stroke-width="2"/>`;
  return {
    base: thread('edge'),
    lit: show(time, end, thread(ink)),
    pulse: show(start, time, track(positions, rect(-4,-4,8,8,ink))),
  };
}

function parcel() {
  // The lid anticipates the incoming note, opens, then settles onto its
  // rose stitch. All poses originate in docs/brand/milestones-light.svg.
  const sequence = [5.84, 6, 6.16, 6.32, 6.48, 8.54, 8.66, 8.78, 8.94, 9.1, 9.26, 9.42, 9.58];
  const art = poses[0].map((svg, i) => {
    const pose = svg.replaceAll('#d2baa0', color('lid')).replaceAll('#896b52', color('box'));
    return i ? show(sequence[i-1], sequence[i], pose) : show(sequence[0], sequence.at(-1), pose, true);
  }).join('');
  return `<g transform="translate(320 150) scale(8)">${art}</g>`;
}

function compare() {
  const routes = [route([[310,266],[368,266]], 5.3, 20.32, 'rose')];
  targets.forEach((time, i) => {
    const y = 142 + 134*i;
    routes.push(route([[432,266],[480,266],[480,y],[498,y]], time-.86, 19.94, 'ok'));
  });
  // The outputs share a trunk. Paint by layer so no idle wire covers a lit wire or pulse.
  let body = ['base', 'lit', 'pulse'].map(layer => routes.map(r => r[layer]).join('')).join('');
  body += parcel();
  // One column per byte of the callout body. Compare the edit with its
  // frozen example, then send only the matching text to the three surfaces.
  const row = Array.from(bytes, (b, i) => rect(i*4, 0, 3, 4 + 2*(b%5), 'ok')).join('');
  body += text(400, 116, 'Callout text', 16, 590, 'ink', 'middle');
  body += mono(400, 140, `${bytes.length} bytes`, 'muted', 'middle', 14);
  const idle = text(400, 320, 'Awaiting edit', 15, 520, 'muted', 'middle');
  body += show(5.3, 20.32, idle, true);
  body += show(5.3, 8.94, text(400, 320, 'Checking…', 15, 550, 'ink', 'middle'));
  body += show(8.94, 20.32, text(374, 320, 'golden', 16, 600, 'ink', 'end') + text(418, 320, '0 drift', 16, 600, 'good') + rect(408, 313, 2, 2, 'muted'));
  body += check(382, 306, 8.94, 20.32);
  for (const [i, label] of ['Expected', 'Actual'].entries()) {
    const y = 358 + 48*i;
    body += mono(400, y, label, 'muted', 'middle');
    body += rect(340,y+10,120,12,'well') + reveal(i ? 7.82 : 6.36, 20.32, at(340, y+10, row), 30, 1.06);
  }
  return body;
}

function surface(i) {
  const start = targets[i], end = 19.9 + (2-i)*.12;
  const look = ['default', 'next-starter'][i];
  let card = knit(0, 0, 306, 120, 'paper', 'edge') + rect(1, 38, 304, 1, 'rule');
  card += at(16, 12, path([icon.web, icon.react, icon.md][i], 'ink'));
  card += text(44, 25, look ? '@portable-doc/react' : 'Markdown', look ? 14 : 16, 630);
  if (look) card += text(192, 24, `(${look})`, 12, 500, 'muted');
  card += check(276, 12, start+.52, end);
  const original = i === 2
    ? mono(18, 69, intro.content[0].value, 'muted', 'start', 14) + mono(18, 96, `1. ${list.items[0][0].value}`, 'muted', 'start', 14)
    : text(18, 69, intro.content[0].value, 15, 450, 'muted') + text(18, 96, `1.  ${list.items[0][0].value}`, 15, 450, 'muted');
  // A whole viewport scrolls past its own clip. The next view starts only
  // once the last line of the previous view is gone.
  const previous = track([[0,shift(0,0)],[start,shift(0,0),ease],[start+.18,shift(0,-78)],[end,shift(0,-78)],[end+.02,shift(0,78),ease],[end+.24,shift(0,0)]], original);
  let callout;
  if (i === 2) {
    callout = mono(18, 70, `> **Info — ${note.title}:**`, 'mark', 'start', 14)
      + mono(18, 96, `> ${message}`, 'ink', 'start', 14);
  } else {
    callout = i === 0 ? rect(16, 52, 4, 54, 'rose') : knit(12, 48, 282, 62, 'tint');
    callout += at(28,58,path(icon.info, 'mark')) + text(52, 72, note.title, 16, 650) + text(30, 96, message);
  }
  const next = track([[0,shift(0,78)],[start+.18,shift(0,78),ease],[start+.42,shift(0,0)],[end,shift(0,0)],[end+.01,shift(0,78)]], callout);
  card += `<g clip-path="url(#output)">${previous}${next}</g>`;
  return at(498, 82 + 134*i, card);
}

const drawing = [
  '<defs><clipPath id="output"><rect x="2" y="40" width="302" height="78"/></clipPath></defs>',
  knit(10, 12, 814, 480, 'rule'), knit(8, 8, 814, 480, 'bg', 'edge'),
  windowBar(), compare(), editor(), ...targets.map((_, i) => surface(i)),
].join('\n');
function hero(mode) {
  const colors = mode === 'auto' ? `${vars('light')}\n@media (prefers-color-scheme:dark){${vars('dark')}}` : vars(mode);
  return frame('PortableDoc inserts one callout into three views of Onboarding',
    `An insert-after operation adds “${note.title}” after the introduction. The document matches its golden example. Both React layouts (default and next-starter) and Markdown carry the same ${bytes.length} bytes of text — “${message}”`,
    500, [colors, type, ...css].join('\n'), drawing);
}

const checkOnly = process.argv.includes('--check');
function output(name, content) {
  const path = 'docs/images/' + name;
  if (checkOnly) {
    if (readFileSync(file(path), 'utf8') !== content) throw Error(`${path} is stale. Fix: npm run hero`);
  } else {
    mkdirSync(new URL('.', file(path)), { recursive: true });
    writeFileSync(file(path), content);
  }
  console.log(`${checkOnly ? 'checked' : 'wrote'} ${path}`);
}
for (const mode of ['light', 'dark']) {
  output(`brand/milestones-${mode}.svg`, strip(mode));
  if (!process.argv.includes('--milestones-only')) {
    output(`brand/wordmark-${mode}.svg`, wordmark(mode));
    output(`brand/hero-${mode}.svg`, hero(mode));
  }
}
if (!process.argv.includes('--milestones-only')) output('hero.svg', hero('auto'));
