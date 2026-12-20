import fs from 'node:fs';
import path from 'node:path';

// Stage on the work tree's filesystem. Only renames touch live outputs, and
// every successful rename has an inverse until the last one commits. This
// handles synchronous failures, not process death or concurrent syncs.
export function stageSync(root, prepare) {
  const stage = fs.mkdtempSync(path.join(root, '.sync-'));
  const moves = [];
  const undo = [];
  let keep = false;
  try {
    const add = (name, destination = path.join(root, name)) => {
      let from = path.join(stage, name);
      let to = path.resolve(destination);
      // A first sync may lack examples/vscode. Install the first missing
      // ancestor as a unit so rollback leaves no newly made directories.
      while (!fs.existsSync(path.dirname(to))) {
        if (path.dirname(from) === stage) throw new Error(`missing parent of ${destination}`);
        from = path.dirname(from);
        to = path.dirname(to);
      }
      moves.push({ from, to });
    };
    const result = prepare(stage, add);
    const move = (from, to) => {
      fs.renameSync(from, to);
      undo.push([to, from]);
    };
    for (const [index, { from, to }] of moves.entries()) {
      const old = fs.lstatSync(to, { throwIfNoEntry: false });
      if (old) {
        if (old.isDirectory() !== fs.lstatSync(from).isDirectory() || old.isSymbolicLink()) {
          throw new Error(`unexpected sync destination: ${to}`);
        }
        move(to, path.join(stage, `old-${index}`));
      }
      move(from, to);
    }
    return result;
  } catch (error) {
    const failures = [];
    for (const [from, to] of undo.reverse()) {
      try { fs.renameSync(from, to); } catch (failure) { failures.push(failure); }
    }
    if (failures.length) {
      keep = true;
      throw new AggregateError([error, ...failures], `sync rollback failed; recover originals from ${stage}`);
    }
    throw error;
  } finally {
    if (!keep) fs.rmSync(stage, { recursive: true, force: true });
  }
}
