import fs from 'node:fs';
import path from 'node:path';
import { PACK_DIRS } from './pack.mjs';

const directories = new Set([...PACK_DIRS, 'packages/editor']);
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });

// Inspect the spelling supplied by the caller. Resolving first could erase
// a symlink followed by ".." and redirect the write to an unrelated file.
export function checkedPath(raw) {
  const absolute = path.isAbsolute(raw) ? raw : process.cwd() + path.sep + raw;
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep)) {
    if (!part || part === '.') continue;
    if (part === '..') throw new Error(`unsafe sync path: ${raw}`);
    current = path.join(current, part);
    if (stat(current)?.isSymbolicLink()) throw new Error(`unsafe sync path: ${current}`);
  }
  return current;
}

// Parents are never swap targets. Inspect them top down before staging, and
// create missing ones exclusively so a mistaken absence cannot replace data.
function plan(root, outputs) {
  const missing = new Set();
  const moves = outputs.map((name) => {
    const to = path.join(root, name);
    const parents = [];
    for (let p = path.dirname(to); p !== root && p !== path.dirname(p); p = path.dirname(p)) parents.unshift(p);
    for (const parent of parents) {
      const info = stat(parent);
      if (!info) missing.add(parent);
      else if (!info.isDirectory() || !fs.existsSync(parent)) throw new Error(`unsafe sync parent: ${parent}`);
    }
    const old = stat(to);
    const directory = directories.has(name);
    if (old && !(directory ? old.isDirectory() : old.isFile())) throw new Error(`unexpected sync destination: ${to}`);
    return { name, to, old };
  });
  for (const a of moves) for (const b of moves) {
    if (a !== b && (a.to === b.to || a.to.startsWith(b.to + path.sep))) throw new Error(`overlapping sync outputs: ${a.to}`);
  }
  return { moves, missing };
}

// Only exact destinations are renamed. Undo successful steps in reverse
// order on synchronous failure. This does not cover crashes or concurrent syncs.
export function stageSync(root, outputs, prepare) {
  root = checkedPath(root);
  const { moves, missing } = plan(root, outputs);
  const stage = fs.mkdtempSync(path.join(root, '.sync-'));
  const undo = [];
  let keep = false;
  let committed = false;
  try {
    const result = prepare(stage);
    const move = (from, to) => {
      fs.renameSync(from, to);
      undo.push(() => fs.renameSync(to, from));
    };
    for (const parent of missing) {
      fs.mkdirSync(parent);
      undo.push(() => fs.rmdirSync(parent));
    }
    for (const [index, { name, to, old }] of moves.entries()) {
      if (old) move(to, path.join(stage, `old-${index}`));
      move(path.join(stage, name), to);
    }
    committed = true;
    return result;
  } catch (error) {
    const failures = [];
    for (const reverse of undo.reverse()) {
      try { reverse(); } catch (failure) { failures.push(failure); }
    }
    if (failures.length) {
      keep = true;
      throw new AggregateError([error, ...failures], `sync rollback failed; recover originals from ${stage}`);
    }
    throw error;
  } finally {
    if (!keep) {
      try {
        fs.rmSync(stage, { recursive: true, force: true });
      } catch (cleanup) {
        console.error(`sync cleanup failed (installation ${committed ? 'committed' : 'not committed'}) at ${stage}: ${cleanup.message}`);
        if (committed) throw cleanup;
      }
    }
  }
}
