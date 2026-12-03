// SPDX-License-Identifier: Apache-2.0
// `import page.mht -o page.json`: a MIME web archive (.mht or .mhtml), as Word's Single File Web Page,
// OneNote's export and a browser's Save as Web Archive write it. Its first text/html part is read by
// readHtml, and each png, jpeg, gif or webp part the page names (by Content-Location or cid:) is
// written beside the doc as <stem>-files/<hash>.<ext>. A Content-Location is only a name: nothing is
// fetched and no file but the archive is read. Every part split, header read and body decoded is
// charged on the import's work meter (import-work.js), which readHtml then goes on drawing from.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { htmlMeta, importMeta, meterFor, readHtml } from '@portable-doc/text';
import { writeDataImages } from './data-images.js';
import { imageSize } from './image-size.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';

export const isMhtml = (file) => typeof file === 'string' && /\.mht(?:ml)?$/i.test(file);

/** What one MIME part costs the meter beyond its bytes: its boundary found, its headers read, its entry kept. */
export const PART_WORK = 256;
// Bytes scanned natively (a boundary looked for, base64 decoded) cost one unit of work per SCAN of them.
const SCAN = 16;
const EXT = { png: 'png', jpeg: 'jpg', gif: 'gif', webp: 'webp' };

/** A part's text as { head, body }: the headers up to the first empty line, the body after it. */
function splitPart(text) {
  const lead = /^\r?\n/.exec(text);
  if (lead) return { head: '', body: text.slice(lead[0].length) };
  const gap = /\r?\n\r?\n/.exec(text);
  return gap ? { head: text.slice(0, gap.index), body: text.slice(gap.index + gap[0].length) } : { head: text, body: '' };
}

/** The headers in `head` as a Map of lower-case name to value, folded lines joined; the first of a name counts. */
function headers(head, meter) {
  meter.spend(head.length);
  const out = new Map();
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const at = line.indexOf(':');
    const name = line.slice(0, at).trim().toLowerCase();
    if (at > 0 && !out.has(name)) out.set(name, line.slice(at + 1).trim());
  }
  return out;
}

/** A Content-Type value as { type, params }, the type lower case and params a Map of lower-case name to value. */
function contentType(value = '') {
  const params = new Map();
  for (const m of value.matchAll(/;\s*([\w-]+)\s*=\s*(?:"([^"]*)"|([^;\s]*))/g)) params.set(m[1].toLowerCase(), m[2] ?? m[3]);
  return { type: value.split(';')[0].trim().toLowerCase(), params };
}

/**
 * The parts of a multipart `body` between its `boundary` lines, each charged PART_WORK; `cut` where the
 * meter ran out first. A boundary line is --boundary followed by a line end, space, tab or --; a longer
 * line it only starts is part of the body (charged too).
 */
function multipart(body, boundary, meter) {
  const mark = `\n--${boundary}`;
  const text = `\n${body}`;
  const find = (from) => {
    for (let at = text.indexOf(mark, from); at >= 0; at = text.indexOf(mark, at + 1)) {
      const c = text[at + mark.length];
      if (c === undefined || ' \t\r\n'.includes(c) || text.startsWith('--', at + mark.length)) return at;
      if (!meter.spend(PART_WORK)) return -1;
    }
    return -1;
  };
  const parts = [];
  for (let at = find(0); at >= 0; ) {
    if (!meter.spend(PART_WORK)) return { parts, cut: true };
    const after = at + mark.length;
    const line = text.indexOf('\n', after);
    if (text.startsWith('--', after) || line < 0) break;
    const next = find(line);
    parts.push(text.slice(line + 1, next < 0 ? text.length : next).replace(/\r$/, ''));
    at = next;
  }
  return { parts, cut: meter.over };
}

/** A part's body as bytes by its Content-Transfer-Encoding; the text holds one byte per char (latin1). */
function decodeBody(body, encoding, meter) {
  if (encoding === 'base64') {
    meter.spend(Math.ceil(body.length / SCAN));
    return Buffer.from(body, 'base64');
  }
  if (encoding === 'quoted-printable') {
    meter.spend(body.length);
    return Buffer.from(body.replace(/=\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1');
  }
  return Buffer.from(body, 'latin1');
}

/** `bytes` as text in `charset`, UTF-8 when none is given or the name is not one TextDecoder knows. */
function textOf(bytes, charset) {
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

/** An address as a URL reads it against `base` (no fetch, a name only), or undefined. */
function resolved(ref, base) {
  try {
    return new URL(ref, base).href;
  } catch {
    return undefined;
  }
}

/**
 * The archive's parts, read without recursion: { page, images, others, cut }. `page` is the first
 * text/html part as { html, location }; `images` the png, jpeg, gif and webp parts as { names, data, ext },
 * `names` their Content-Location (as written and as a URL) and cid:<Content-ID>; `others` how many
 * parts were left out. Once the meter has run out only the page is still read; the rest is left out (`cut`).
 */
function readParts(text, meter) {
  const queue = [text];
  const images = [];
  let page = null;
  let others = 0;
  let cut = false;
  while (queue.length) {
    const raw = queue.pop();
    meter.spend(Math.ceil(raw.length / SCAN));
    const { head, body } = splitPart(raw);
    const h = headers(head, meter);
    const { type, params } = contentType(h.get('content-type'));
    const encoding = (h.get('content-transfer-encoding') ?? '').toLowerCase();
    if (type.startsWith('multipart/') && params.get('boundary') && !meter.over) {
      const got = multipart(body, params.get('boundary'), meter);
      cut ||= got.cut;
      for (const part of got.parts.reverse()) queue.push(part);
    } else if (type === 'text/html' && !page) {
      page = { html: textOf(decodeBody(body, encoding, meter), params.get('charset')), location: h.get('content-location') };
    } else if (type.startsWith('image/') && !meter.over) {
      const data = decodeBody(body, encoding, meter);
      const ext = EXT[imageSize(data)?.type];
      const location = h.get('content-location');
      const id = h.get('content-id')?.replace(/^<|>$/g, '');
      const names = [location, location && resolved(location), id && `cid:${id}`].filter(Boolean);
      if (ext && names.length) images.push({ names, data, ext });
      else others++;
    } else {
      cut ||= meter.over && type.startsWith('image/');
      if (head || body.trim()) others++;
    }
  }
  return { page, images, others, cut };
}

/**
 * `html` with each src or href that names an image of `images` (as written, or read against `base`,
 * the page's own Content-Location) pointed at ./<stem>-files/<hash>.<ext>; { html, files, used }.
 */
function relink(html, base, images, stem, meter) {
  meter.spend(html.length);
  const byName = new Map();
  for (const image of images) for (const name of image.names) if (!byName.has(name)) byName.set(name, image);
  const files = new Map();
  const used = new Set();
  const out = html.replace(/(\s(?:src|href)\s*=\s*)(["'])([^"'<>]*)\2/gi, (m, before, q, written) => {
    const ref = written.replace(/&amp;/gi, '&').trim();
    const image = byName.get(ref) ?? byName.get(resolved(ref, base));
    if (!image) return m;
    const name = `${stem}-files/${crypto.createHash('sha256').update(image.data).digest('hex').slice(0, 12)}.${image.ext}`;
    files.set(name, image.data);
    used.add(image);
    return `${before}${q}./${name}${q}`;
  });
  return { html: out, files: [...files].map(([name, data]) => ({ name, data })), used };
}

/**
 * A web archive's text (one char per byte, as latin1 reads it) as { doc, notices, pictures }, or
 * { error } when it holds no text/html part. `stem` names the image folder (<stem>-files/), `limits`
 * the import's limits or meter, `wholePage` as readHtml takes it.
 */
export function readMhtml(text, { stem = 'page', limits, wholePage = false } = {}) {
  const meter = meterFor(limits);
  const got = readParts(text, meter);
  if (!got.page) return { error: 'no text/html part in the archive: is it a web archive (.mht or .mhtml)?' };
  const linked = relink(got.page.html, got.page.location, got.images, stem, meter);
  const read = readHtml(linked.html, { limits: meter, wholePage });
  const notices = read.notices;
  const left = got.others + got.images.filter((image) => !linked.used.has(image)).length;
  if (left) notices.push({ code: 'mhtml_parts_left_out', path: '/blocks', count: left, fix: `${left} part${left === 1 ? '' : 's'} of the archive left out: not a png, jpeg, gif or webp image the page names` });
  if (got.cut) notices.push({ code: meter.limits.notice, rule: 'budget', path: '/blocks', fix: 'the archive has more parts than the work budget reads; the rest were left out' });
  const meta = htmlMeta(linked.html);
  const doc = importMeta({ ...(read.title ? { title: read.title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
  return { doc, notices, pictures: linked.files };
}

/** `import page.mht -o page.json`: the doc, its images in page-files/ beside it; 0, or 2 when the archive cannot be read or a file written. */
export function runMhtml(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a web archive needs -o naming the doc to write');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a web archive`);
  if (sameFile(file, output)) throw new UsageError('-o would overwrite the input file');
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  let got;
  try {
    got = readMhtml(fs.readFileSync(file).toString('latin1'), { stem: path.basename(output, path.extname(output)), wholePage: opts.wholePage });
  } catch (error) {
    return fail(shown(file), { kind: 'read', message: readWords(error) });
  }
  if (got.error) return fail(shown(file), { kind: 'read', message: got.error });
  const { doc, notices } = opts.ids ? withIds(got.doc, got.notices) : got;
  try {
    fs.writeFileSync(output, jsonText(doc));
  } catch (error) {
    return fail(shown(output), { kind: 'write', message: `cannot write: ${writeWords(error)}` }, { output: shown(output) });
  }
  const error = writeDataImages(got.pictures, path.dirname(output));
  if (error) return fail(shown(output), error, { output: shown(output) });
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), output: shown(output), notices }));
  else if (notices.length) io.stderr(notices.map((n) => `${shown(file)}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
  return 0;
}
