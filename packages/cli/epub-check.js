// SPDX-License-Identifier: Apache-2.0
// A structural check of an EPUB 3 file, as `portable-doc book --check` runs it: the zip, the mimetype, the
// container, the package's metadata, manifest and spine, the nav's links and landmarks, each XHTML page as
// XML and each noteref's note.
// Not epubcheck: no schemas, CSS, media or accessibility checks.

import path from 'node:path';
import { unzip } from './zip.js';
import { elements, localName, parseXml } from './xml-read.js';

const MIMETYPE = 'application/epub+zip';
const XHTML_NAME = /\.(?:xhtml|html?)$/i;
const EXTERNAL = /^[a-z][a-z0-9+.-]*:/i;
const NOTE_TYPES = new Set(['footnote', 'endnote', 'rearnote', 'note']);
const words = (value) => (value ?? '').split(/\s+/).filter(Boolean);

const decoded = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// `href` in the file `from`, as the zip entry it names (null when it leaves the book) and its fragment.
function resolve(from, href) {
  const hash = href.indexOf('#');
  const [file, fragment] = hash < 0 ? [href, ''] : [href.slice(0, hash), decoded(href.slice(hash + 1))];
  if (file === '') return { file: from, fragment };
  const name = path.posix.normalize(path.posix.join(path.posix.dirname(from), decoded(file.split('?')[0])));
  return { file: name.startsWith('../') || name.startsWith('/') ? null : name, fragment };
}

/** The problems in EPUB `bytes` (a Buffer), [{ file, message }]: `file` the entry inside the book, '' for the whole book. None when it is sound. */
export function checkEpub(bytes) {
  const problems = [];
  const say = (file, message) => problems.push({ file, message });
  let entries;
  try {
    entries = unzip(bytes);
  } catch (error) {
    return [{ file: '', message: `not a zip it can read: ${error.message}` }];
  }
  const files = new Map(entries.map((e) => [e.name, e]));
  const parsed = new Map();
  // An entry as XML, parsed once; null, and named once, when it is not well-formed.
  const xml = (name) => {
    if (!parsed.has(name)) {
      try {
        parsed.set(name, parseXml(files.get(name).data.toString('utf8'), { names: true }));
      } catch (error) {
        parsed.set(name, null);
        say(name, `not well-formed XML: ${error.message}`);
      }
    }
    return parsed.get(name);
  };
  const ids = new Map();
  const idsOf = (name) => (ids.has(name) ? ids.get(name) : ids.set(name, new Set([...elements(xml(name))].map((e) => e.attrs.id ?? e.attrs['xml:id']))).get(name));

  const mimetype = files.get('mimetype');
  if (!mimetype) say('mimetype', 'missing; it must be the first entry');
  else {
    if (entries[0] !== mimetype) say('mimetype', `is not the first entry (${entries[0].name} is)`);
    if (mimetype.method !== 0) say('mimetype', 'is compressed; it must be stored');
    if (mimetype.data.toString('latin1') !== MIMETYPE) say('mimetype', `reads ${JSON.stringify(mimetype.data.toString('latin1'))}, not "${MIMETYPE}"`);
  }

  const manifestFiles = new Set();
  (function checkPackage() {
    const CONTAINER = 'META-INF/container.xml';
    if (!files.has(CONTAINER)) return say(CONTAINER, 'missing');
    const container = xml(CONTAINER);
    if (!container) return;
    const opfName = [...elements(container)].find((e) => localName(e.name) === 'rootfile')?.attrs['full-path'];
    if (!opfName) return say(CONTAINER, 'names no rootfile full-path');
    if (!files.has(opfName)) return say(CONTAINER, `points at ${opfName}, which is not in the book`);
    const opf = xml(opfName);
    if (!opf) return;
    const all = [...elements(opf)];
    const named = (local) => all.filter((e) => localName(e.name) === local);

    const seen = new Set();
    for (const id of all.map((e) => e.attrs.id).filter((id) => id !== undefined)) {
      if (seen.has(id)) say(opfName, `id "${id}" is used more than once`);
      seen.add(id);
    }
    for (const field of ['identifier', 'title', 'language']) if (!named(field).some((e) => e.text.trim())) say(opfName, `no dc:${field}`);
    if (!named('meta').some((e) => e.attrs.property === 'dcterms:modified' && e.text.trim())) say(opfName, 'no dcterms:modified');

    const manifest = new Map();
    for (const item of named('item')) {
      const { id, href } = item.attrs;
      if (!id) say(opfName, `a manifest item has no id${href ? ` (${href})` : ''}`);
      if (!href) {
        say(opfName, `manifest item ${id ?? ''} has no href`);
        continue;
      }
      if (!item.attrs['media-type']) say(opfName, `manifest item ${id ?? href} has no media-type`);
      if (id && !manifest.has(id)) manifest.set(id, item);
      if (EXTERNAL.test(href)) continue;
      const { file } = resolve(opfName, href);
      if (file === null) say(opfName, `manifest item ${id ?? href} points outside the book: ${href}`);
      else if (!files.has(file)) say(file, `in the manifest (${id ?? href}) but not in the book`);
      else {
        item.file = file;
        manifestFiles.add(file);
        if (item.attrs['media-type'] === 'application/xhtml+xml') xml(file);
      }
    }
    for (const e of entries) if (XHTML_NAME.test(e.name) && !manifestFiles.has(e.name)) say(e.name, 'an XHTML page the manifest does not list');

    const refs = named('itemref');
    if (!refs.length) say(opfName, 'the spine names no pages');
    for (const ref of refs) if (!manifest.has(ref.attrs.idref)) say(opfName, `the spine names ${ref.attrs.idref ?? 'an itemref with no idref'}, which is not in the manifest`);

    const navs = named('item').filter((item) => words(item.attrs.properties).includes('nav'));
    if (navs.length !== 1) return say(opfName, navs.length ? `${navs.length} manifest items have the nav property; exactly one must` : 'no manifest item has the nav property');
    const navName = navs[0].file;
    const nav = navName && xml(navName);
    if (!nav) return;
    const navElements = [...elements(nav)];
    if (!navElements.some((e) => localName(e.name) === 'nav' && words(e.attrs['epub:type']).includes('toc'))) say(navName, 'no <nav epub:type="toc">');
    for (const a of navElements.filter((e) => localName(e.name) === 'a' && e.attrs.href !== undefined && !EXTERNAL.test(e.attrs.href))) {
      const { file, fragment } = resolve(navName, a.attrs.href);
      if (file === null) say(navName, `link ${a.attrs.href} points outside the book`);
      else if (!files.has(file)) say(navName, `link ${a.attrs.href}: ${file} is not in the book`);
      else if (fragment && XHTML_NAME.test(file) && xml(file) && !idsOf(file).has(fragment)) say(navName, `link ${a.attrs.href}: ${file} has no id "${fragment}"`);
    }
    // Each landmark is a typed link; where it points is checked with the nav's other links above.
    for (const landmarks of navElements.filter((e) => localName(e.name) === 'nav' && words(e.attrs['epub:type']).includes('landmarks'))) {
      const links = [...elements(landmarks)].filter((e) => localName(e.name) === 'a');
      if (!links.length) say(navName, 'the landmarks nav names no landmark');
      for (const a of links) {
        if (!words(a.attrs['epub:type']).length) say(navName, `landmark ${a.attrs.href ?? 'with no href'} has no epub:type`);
        if (a.attrs.href === undefined) say(navName, `landmark ${a.attrs['epub:type'] ?? ''} has no href`);
      }
    }
  })();

  for (const e of entries) if (XHTML_NAME.test(e.name) && xml(e.name)) checkNoterefs(e.name);
  return problems;

  // Each <a epub:type="noteref"> in page `name` names an element in the book marked as a note.
  function checkNoterefs(name) {
    for (const a of [...elements(xml(name))].filter((e) => localName(e.name) === 'a' && words(e.attrs['epub:type']).includes('noteref'))) {
      const href = a.attrs.href;
      if (!href || EXTERNAL.test(href)) {
        say(name, href ? `noteref ${href} points outside the book` : 'a noteref has no href');
        continue;
      }
      const { file, fragment } = resolve(name, href);
      if (file === null || !files.has(file)) say(name, `noteref ${href}: ${file ?? 'its file'} is not in the book`);
      else if (!fragment) say(name, `noteref ${href} names no note`);
      else if (XHTML_NAME.test(file) && xml(file)) {
        const note = [...elements(xml(file))].find((e) => (e.attrs.id ?? e.attrs['xml:id']) === fragment);
        if (!note) say(name, `noteref ${href}: ${file} has no id "${fragment}"`);
        else if (!words(note.attrs['epub:type']).some((t) => NOTE_TYPES.has(t))) say(name, `noteref ${href}: the element it names is not marked epub:type="footnote"`);
      }
    }
  }
}
