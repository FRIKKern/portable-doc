// A folder of Obsidian-style notes made into checked docs and one EPUB with the portable-doc
// commands, in order:
//   import vault/ -o docs/     each note to a doc; its front matter's title and tags on the doc
//   (attachments)              each other file copied to the same place under docs/
//   (pictures)                 a paragraph that is only a Markdown image, which import reads as a link
//                              to the file, made an image block
//   links --check docs/        each [[note]], [[note#heading]] and relative address resolved
//   images --check docs/       each image block's file looked up
//   book docs/ -o vault.epub   one chapter per note, the picture packed in
// buildVault(vaultDir, outDir) is the whole run and writes only under outDir
// (scripts/example-notes-vault.test.mjs runs it).
import { main } from '@portable-doc/cli';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PICTURE = /\.(?:png|jpe?g|gif|svg|webp)$/i;
const NOTE = /\.(?:md|markdown)$/i;

/** `portable-doc <args>` run in memory: { status, stdout, stderr }. */
async function portableDoc(...args) {
  const out = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const status = await main(args, io);
  return { status, ...out };
}

/** The files under `dir` as sorted relative paths with forward slashes, dot folders and dot files left out. */
const filesIn = (dir) =>
  fs.readdirSync(dir, { recursive: true }).map(String).sort()
    .filter((f) => !f.split(path.sep).some((part) => part.startsWith('.')) && fs.statSync(path.join(dir, f)).isFile())
    .map((f) => f.split(path.sep).join('/'));

const words = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (typeof n.value === 'string' ? n.value : words(n.children))).join('') : '');

/** Each top-level paragraph of `doc` that is only a link to a picture made an image block, in place; how many were. */
export function pictures(doc) {
  let count = 0;
  doc.blocks = doc.blocks.map((block) => {
    const content = block.type === 'paragraph' && Array.isArray(block.content) ? block.content : [];
    const [only] = content;
    if (content.length !== 1 || only.type !== 'link' || !PICTURE.test(only.href.replace(/[?#].*$/, ''))) return block;
    count++;
    return { type: 'image', src: only.href, alt: words(only.children) };
  });
  return count;
}

/** Import the notes under `vaultDir` to `outDir`/docs, check them, and write `outDir`/vault.epub. */
export async function buildVault(vaultDir, outDir) {
  const docsDir = path.join(outDir, 'docs');
  const epub = path.join(outDir, 'vault.epub');
  const fail = (step, r) => new Error(`${step} exited ${r.status}: ${(r.stderr || r.stdout).trim()}`);

  const imported = await portableDoc('import', vaultDir, '-o', docsDir);
  if (imported.status !== 0) throw fail('import', imported);
  // A .json file in the vault would be read as one more doc, so only other files come along.
  const attachments = filesIn(vaultDir).filter((f) => !NOTE.test(f) && !f.endsWith('.json'));
  for (const f of attachments) {
    fs.mkdirSync(path.dirname(path.join(docsDir, f)), { recursive: true });
    fs.copyFileSync(path.join(vaultDir, f), path.join(docsDir, f));
  }
  const docs = filesIn(docsDir).filter((f) => f.endsWith('.json'));
  let made = 0;
  for (const f of docs) {
    const doc = JSON.parse(fs.readFileSync(path.join(docsDir, f), 'utf8'));
    const n = pictures(doc);
    if (n) fs.writeFileSync(path.join(docsDir, f), `${JSON.stringify(doc, null, 2)}\n`);
    made += n;
  }

  const links = await portableDoc('links', '--check', docsDir);
  if (links.status > 1) throw fail('links --check', links);
  const images = await portableDoc('images', '--check', docsDir);
  if (images.status > 1) throw fail('images --check', images);
  const book = await portableDoc('book', docsDir, '-o', epub, '--title', 'Notes vault');
  if (book.status !== 0) throw fail('book', book);
  return {
    docs,
    attachments,
    pictures: made,
    links: { status: links.status, report: links.stdout },
    images: { status: images.status, report: images.stdout },
    book: { file: epub, report: book.stderr },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const here = path.relative(process.cwd(), fileURLToPath(new URL('..', import.meta.url))) || '.';
  const r = await buildVault(path.join(here, 'vault'), here);
  process.stdout.write(`import: ${r.docs.length} docs in ${path.join(here, 'docs')}, ${r.attachments.length} attachments copied, ${r.pictures} pictures\n`);
  process.stdout.write(`links --check:\n${r.links.report}images --check:\n${r.images.report}book: ${r.book.report}`);
  process.exitCode = r.links.status || r.images.status;
}
