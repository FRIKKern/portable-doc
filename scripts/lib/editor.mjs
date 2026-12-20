// packages/editor is a copy of Barkpark's paper editor, written only by the sync (decision 0012).
// SOURCE.json records it in an `editor` section: Barkpark's path and a sha256 per file, under the
// same commit as the pack, because one sync run copies both from one Barkpark checkout.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { stageSync } from './sync-stage.mjs';
import { diff, readObject, sha256 } from './pack.mjs';

export const EDITOR_DIR = 'packages/editor';
export const BARKPARK_EDITOR = 'api/assets/paper-editor';

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// Ignore rules come from the repo's own .gitignore files only, never a global excludes file or
// .git/info/exclude, so a local run lists what CI lists.
// - Barkpark: the files it tracks under the editor path, minus any its .gitignore files match.
// - Here: every tracked file, ignored or not, plus untracked files no .gitignore matches. So
//   untracked build output, node_modules and .DS_Store never count, and a committed file always does.
// Only regular files are copied or accepted; a symlink is named as an error.
const OWN_IGNORES = '--exclude-per-directory=.gitignore';

function gitList(repo, dir, ...args) {
  return execFileSync('git', ['-C', repo, 'ls-files', '-z', '--full-name', ...args, '--', dir], { encoding: 'utf8' })
    .split('\0').filter(Boolean).map((f) => f.slice(dir.length + 1));
}

function trackedNotIgnored(repo, dir) {
  const ignored = new Set(gitList(repo, dir, '--cached', '--ignored', OWN_IGNORES));
  return [...new Set(gitList(repo, dir, '--cached'))].filter((f) => !ignored.has(f)).sort();
}

const trackedOrUnignored = (repo, dir) => [...new Set([...gitList(repo, dir, '--cached'), ...gitList(repo, dir, '--others', OWN_IGNORES)])].sort();

const isGitTop = (dir) => {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, encoding: 'utf8' }).stdout?.trim();
  return Boolean(top) && top === fs.realpathSync(dir);
};

// Not at the top of a git work tree (a copy in a temp dir): every file and symlink on disk counts.
// A symlinked directory is one entry; the walk never follows it.
function walk(dir) {
  const out = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) stack.push(name);
      else if (e.isFile() || e.isSymbolicLink()) out.push(name);
    }
  }
  return out.sort();
}

/** { files: { path: sha256 }, symlinks: [path] } of listed files; a listed file gone from disk is left out. */
function scan(dir, list) {
  const files = {};
  const symlinks = [];
  for (const f of list) {
    const stat = fs.lstatSync(path.join(dir, f), { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) symlinks.push(f);
    else if (stat?.isFile()) files[f] = sha256(path.join(dir, f));
  }
  return { files, symlinks };
}

/** The files Barkpark tracks under its editor path, minus what its .gitignore files match. Empty when the path is not there. */
export function trackedEditorFiles(barkpark) {
  return fs.existsSync(path.join(barkpark, BARKPARK_EDITOR)) ? trackedNotIgnored(barkpark, BARKPARK_EDITOR) : [];
}

const barkparkEditor = (barkpark) => scan(path.join(barkpark, BARKPARK_EDITOR), trackedEditorFiles(barkpark));
export const barkparkEditorHashes = (barkpark) => barkparkEditor(barkpark).files;

/** The editor copy here: every tracked file, and untracked files no .gitignore matches. */
function localEditor(root) {
  const dir = path.join(root, EDITOR_DIR);
  if (!fs.existsSync(dir)) return { files: {}, symlinks: [] };
  return scan(dir, isGitTop(root) ? trackedOrUnignored(root, EDITOR_DIR) : walk(dir));
}

export const editorHashes = (root) => localEditor(root).files;

// Validate and hold the exact bytes that will be installed. The full sync
// prepares this once, before it replaces any of the pack directories.
export function prepareEditor(barkpark) {
  const snapshot = [];
  const errors = editorErrors(barkpark, snapshot);
  return {
    errors,
    stageAt(root) {
      if (errors.length) throw new Error(errors.join('\n'));
      const to = path.join(root, EDITOR_DIR);
      fs.mkdirSync(to, { recursive: true });
      for (const { file, bytes, mode } of snapshot) {
        const destination = path.join(to, file);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, bytes, { mode });
      }
      return { path: BARKPARK_EDITOR, files: scan(to, snapshot.map(({ file }) => file)).files };
    },
  };
}

export function editorErrors(barkpark, snapshot) {
  const files = trackedEditorFiles(barkpark);
  if (!files.length) return [`${BARKPARK_EDITOR}: no tracked files`];
  if (!files.includes('package.json')) return [`${BARKPARK_EDITOR}/package.json: missing`];
  const errors = [];
  for (const file of files) {
    const name = `${BARKPARK_EDITOR}/${file}`;
    const from = path.join(barkpark, name);
    try {
      const stat = fs.lstatSync(from, { throwIfNoEntry: false });
      if (!stat) errors.push(`${name}: missing`);
      else if (stat.isSymbolicLink()) errors.push(`${name}: a symlink; the sync copies regular files only`);
      else if (!stat.isFile()) errors.push(`${name}: not a regular file`);
      else {
        const bytes = fs.readFileSync(from);
        snapshot?.push({ file, bytes, mode: stat.mode & 0o777 });
      }
    } catch (error) {
      const reason = error.code === 'ENOENT' ? 'missing' : `unreadable (${error.code ?? error.message})`;
      errors.push(`${name}: ${reason}`);
    }
  }
  return errors;
}

export function copyEditor(barkpark, root) {
  const prepared = prepareEditor(barkpark);
  if (prepared.errors.length) throw new Error(prepared.errors.join('\n'));
  return stageSync(root, (stage, add) => {
    const editor = prepared.stageAt(stage);
    add(EDITOR_DIR);
    return editor;
  });
}

export function checkEditor(root) {
  const source = readObject(root, 'SOURCE.json', []);
  if (!source) return []; // checkSource names the problem
  const editor = source.editor;
  if (!isObject(editor) || !isObject(editor.files)) return ['SOURCE.json: no editor section with a files object'];
  const errors = [];
  if (editor.path !== BARKPARK_EDITOR) errors.push(`SOURCE.json: editor.path is ${JSON.stringify(editor.path)}, not "${BARKPARK_EDITOR}"`);
  if (!Object.keys(editor.files).length) errors.push(`SOURCE.json: editor.files is empty; the sync copies ${EDITOR_DIR} from Barkpark`);
  const local = localEditor(root);
  for (const f of local.symlinks) errors.push(`${EDITOR_DIR}/${f}: a symlink; the sync writes regular files only`);
  const d = diff(editor.files, local.files);
  for (const f of d.added) errors.push(`${EDITOR_DIR}/${f}: not written by the sync (absent from SOURCE.json)`);
  for (const f of d.changed) errors.push(`${EDITOR_DIR}/${f}: edited by hand (sha256 differs from SOURCE.json)`);
  for (const f of d.removed) errors.push(`${EDITOR_DIR}/${f}: in SOURCE.json, missing on disk`);
  return errors;
}

// Every file in the pack and the editor, keyed by its path in this repo, for the PR body.
export const prefixed = (files) => Object.fromEntries(Object.entries(files).map(([f, h]) => [`${EDITOR_DIR}/${f}`, h]));
