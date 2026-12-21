// Local only. Render Markdown before walking links so reference links, HTML
// pictures and encoded filenames work, and examples inside code stay inert.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import MarkdownIt from 'markdown-it';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const forbidden = /\b(?:TBD|TODO|FIXME|Claude|GPT|Gemini|Astra|Opus|Fable|Neon)\b/i;
const svgNS = 'http://www.w3.org/2000/svg';

export function checkSVG(xml) {
  assert.doesNotMatch(xml, /<!DOCTYPE|<\?xml-stylesheet/i);
  const doc = new JSDOM(xml, { contentType: 'image/svg+xml' }).window.document;
  const svg = doc.documentElement;
  assert.equal(svg.namespaceURI, svgNS);
  assert.equal(svg.localName, 'svg');
  assert.match(svg.getAttribute('viewBox') ?? '', /^0 0 830 [1-9]\d*$/);
  for (const tag of ['title', 'desc']) assert.ok(svg.querySelector(`:scope > ${tag}`)?.textContent.trim(), `missing ${tag}`);

  // Only drawing primitives, local fragments and embedded WOFF2 data. Inspect
  // parsed values too, so a character reference cannot hide a resource.
  const css = [];
  for (const el of doc.querySelectorAll('*')) {
    assert.equal(el.namespaceURI, svgNS);
    assert.match(el.localName, /^(svg|title|desc|style|defs|clipPath|g|rect|path|text|tspan|circle|line|polygon|use)$/);
    for (const attr of el.attributes) {
      assert.doesNotMatch(attr.localName, /^on|^base$/i);
      if (/^(href|src)$/i.test(attr.localName)) assert.match(attr.value, /^#[\w-]+$/);
      if (attr.name !== 'xmlns') css.push(attr.value);
    }
    if (el.localName === 'style') css.push(el.textContent);
  }
  const safe = css.join('\n').replace(/\/\*[^]*?\*\//g, '')
    .replace(/url\(data:font\/woff2;base64,[A-Za-z0-9+/]+=*\)/g, '')
    .replace(/url\(#[\w-]+\)/g, '');
  assert.doesNotMatch(safe, /url\s*\(|@import|(?:https?:)?\/\/|\\|image-set\s*\(/i, 'external or unrecognized SVG resource');
  assert.doesNotMatch(xml.replaceAll(`xmlns="${svgNS}"`, ''), /https?:\/\//i, 'external URL in SVG');
  assert.match(safe, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{\s*\*\s*\{\s*animation:\s*none\s*!important/i);
  for (const [, n] of safe.matchAll(/steps\s*\(([^,)]*)/gi)) assert.match(n.trim(), /^[1-9]\d*$/, 'steps need a positive integer');
}

export function checkReadme(markdown, dir = root) {
  // Generated history quotes PR titles. Still check paths and links in the full README.
  const copy = markdown.replace(/<!-- (news|timeline):start -->[\s\S]*?<!-- \1:end -->/g, '');
  assert.doesNotMatch(copy, forbidden, 'placeholder or model name');
  assert.doesNotMatch(markdown, /\/Users\//i, 'local path');
  const doc = JSDOM.fragment(new MarkdownIt({ html: true }).render(markdown));
  const assets = new Set();
  const pictures = doc.querySelectorAll('picture');
  assert.ok(pictures.length, 'no README pictures');
  for (const picture of pictures) {
    const variants = new Set();
    for (const mode of ['light', 'dark']) {
      const source = picture.querySelector(`source[media="(prefers-color-scheme: ${mode})"]`);
      const src = source?.getAttribute('srcset')?.trim();
      assert.ok(src, `missing ${mode} source`);
      variants.add(src);
    }
    assert.equal(variants.size, 2, 'light and dark sources must differ');
    assert.ok(picture.querySelector('img[src]'), 'missing picture fallback');
  }
  for (const img of doc.querySelectorAll('img')) assert.ok(img.getAttribute('alt')?.trim(), 'missing image alt');

  function local(target, image) {
    assert.ok(target, 'empty link or image');
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) {
      assert.ok(!image, 'README images must be local');
      return;
    }
    const name = decodeURIComponent(target.split(/[?#]/, 1)[0]);
    if (!name && !image) return;
    assert.ok(name && !name.includes('\\'), `invalid target ${target}`);
    const path = realpathSync(resolve(dir, name.startsWith('/') ? '.' + name : name));
    assert.ok(path.startsWith(dir + sep) || path === dir, `outside repository: ${target}`);
    const stat = statSync(path);
    assert.ok(stat.isFile() || (!image && stat.isDirectory()), `invalid path ${target}`);
    if (/\.svg$/i.test(path)) assets.add(path);
  }
  for (const el of doc.querySelectorAll('[href], [src], [srcset]')) {
    if (el.hasAttribute('href')) local(el.getAttribute('href').trim(), false);
    if (el.hasAttribute('src')) local(el.getAttribute('src').trim(), true);
    if (el.hasAttribute('srcset')) {
      for (const candidate of el.getAttribute('srcset').split(',')) local(candidate.trim().split(/\s+/)[0], true);
    }
  }
  const pairs = ['wordmark', 'milestones', 'hero'].flatMap(id => ['light', 'dark'].map(theme => `brand/${id}-${theme}.svg`));
  for (const name of ['hero.svg', ...pairs]) {
    assert.ok(assets.has(resolve(dir, 'docs/images', name)), `missing README asset ${name}`);
  }
  for (const path of assets) {
    try {
      checkSVG(readFileSync(path, 'utf8'));
    } catch (e) {
      throw Error(`${path}: ${e.message}`);
    }
  }
  return assets.size;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    execFileSync(process.execPath, ['scripts/generate-hero.mjs', '--check'], { cwd: root, stdio: 'inherit' });
    const count = checkReadme(readFileSync(resolve(root, 'README.md'), 'utf8'));
    console.log(`README ok: links, pictures and ${count} SVGs`);
  } catch (error) {
    console.error(`${error.message}\nFix: repair the README or its generator, then run npm run hero and npm run check:readme`);
    process.exitCode = 1;
  }
}
