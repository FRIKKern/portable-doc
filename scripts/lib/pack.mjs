import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MIN_BLOCK_GOLDENS = 80;
export const PACK_DIRS = ['spec', 'goldens', 'conformance'];
export const BARKPARK_REPO = 'FRIKKern/barkpark';
export const BARKPARK_PACK = 'api/priv/portable_doc';
export const VSCODE_SCHEMA = 'examples/vscode/portable-doc.schema.json';

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

export function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort();
}

export function blockGoldenFiles(packRoot) {
  return listFiles(path.join(packRoot, 'goldens', 'blocks')).filter((file) => !file.includes('/') && file.endsWith('.golden.json'));
}

export function hashes(packRoot) {
  const out = {};
  for (const dir of PACK_DIRS) {
    for (const file of listFiles(path.join(packRoot, dir))) out[`${dir}/${file}`] = sha256(path.join(packRoot, dir, file));
  }
  return out;
}

export function stampId(packRoot) {
  const file = path.join(packRoot, 'goldens', 'stamp.json');
  return fs.existsSync(file) ? sha256(file).slice(0, 12) : 'none';
}

export function readObject(root, file, errors) {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    if (isObject(value) && isObject(value.files)) return value;
    errors.push(`${file}: not an object with a files object`);
  } catch (e) {
    errors.push(`${file}: ${e.code === 'ENOENT' ? 'missing' : `unreadable (${e.message})`}`);
  }
  return null;
}

export function checkPack(packRoot) {
  const errors = [];
  const goldens = path.join(packRoot, 'goldens');
  if (!fs.lstatSync(path.join(packRoot, 'spec', 'blocks.schema.json'), { throwIfNoEntry: false })?.isFile()) errors.push('spec/blocks.schema.json: missing');
  let blocks = 0;
  for (const file of blockGoldenFiles(packRoot)) {
    const name = `goldens/blocks/${file}`;
    try {
      const golden = JSON.parse(fs.readFileSync(path.join(packRoot, name), 'utf8'));
      if (!isObject(golden)
          || typeof golden.type !== 'string' || !golden.type.trim()
          || !isObject(golden.input) || golden.input.type !== golden.type
          || typeof golden.expectedHtml !== 'string' || !Array.isArray(golden.shape)) {
        errors.push(`${name}: invalid block golden (expected a type, an input object of that type, an expectedHtml string, and a shape array)`);
        continue;
      }
      blocks++;
    } catch (error) {
      errors.push(`${name}: invalid JSON (${error.message})`);
    }
  }
  if (blocks < MIN_BLOCK_GOLDENS) errors.push(`goldens/blocks: ${blocks} block goldens, need at least ${MIN_BLOCK_GOLDENS}`);
  const stamp = readObject(packRoot, 'goldens/stamp.json', errors);
  if (!stamp) return errors;
  const listed = stamp.files;
  const disk = new Set(listFiles(goldens));
  for (const [file, hash] of Object.entries(listed)) {
    if (file === 'stamp.json' || file.includes('\\') || file.split('/').some((part) => !part || part === '.' || part === '..')) {
      errors.push(`goldens/stamp.json: invalid path ${JSON.stringify(file)}`);
    } else if (!disk.has(file)) errors.push(`goldens/${file}: in the stamp, missing on disk`);
    else if (sha256(path.join(goldens, file)) !== hash) errors.push(`goldens/${file}: sha256 differs from the stamp`);
  }
  for (const file of disk) {
    if (file !== 'stamp.json' && !Object.hasOwn(listed, file)) errors.push(`goldens/${file}: not in the stamp`);
  }
  return errors;
}

export function diff(from, to) {
  const added = Object.keys(to).filter((f) => !(f in from));
  const removed = Object.keys(from).filter((f) => !(f in to));
  const changed = Object.keys(to).filter((f) => f in from && from[f] !== to[f]);
  return { added, changed, removed };
}

export function checkSource(root) {
  const errors = [];
  const source = readObject(root, 'SOURCE.json', errors);
  if (!source) return errors;
  if (source.repo !== BARKPARK_REPO) errors.push(`SOURCE.json: repo is ${JSON.stringify(source.repo)}, not "${BARKPARK_REPO}"`);
  if (source.path !== BARKPARK_PACK) errors.push(`SOURCE.json: path is ${JSON.stringify(source.path)}, not "${BARKPARK_PACK}"`);
  if (!/^[0-9a-f]{40}$/.test(source.commit)) errors.push(`SOURCE.json: commit ${JSON.stringify(source.commit)} is not a full sha`);
  const d = diff(source.files, hashes(root));
  for (const f of d.added) errors.push(`${f}: not written by the sync (absent from SOURCE.json)`);
  for (const f of d.changed) errors.push(`${f}: edited by hand (sha256 differs from SOURCE.json)`);
  for (const f of d.removed) errors.push(`${f}: in SOURCE.json, missing on disk`);
  return errors;
}
