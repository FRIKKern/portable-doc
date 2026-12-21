// Doc rules from QUALITY.md: README stays at or under 80 lines, and every relative
// link in a tracked Markdown file resolves, including fragments in Markdown files.
// packages/editor is left out:
// it is Barkpark's text, copied by the sync, and its links are Barkpark's to keep.
// The README timeline block is written only by the housekeeping job, which commits it onto the
// day's routine/<date> batch branch (docs/decisions/0017): a branch whose block differs from
// the one at its merge-base with origin/main fails, unless it is a routine/* branch of this
// repo. The branch is a pull request's head branch in Actions (GITHUB_HEAD_REF, and only when
// the head lives in this repo), else the branch checked out. The job itself passes
// --timeline-from-job, which skips that one rule and is an error anywhere HEAD is not
// origin/main. README holds exactly one start and one end marker, start first.
// Outside a git checkout of this repo (a source download, or a copy inside some other repo)
// the Markdown files are found on disk, skipping what .gitignore names, and the timeline
// rule is skipped with a line that says so.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';

const root = fs.realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' });
const checkout = top.status === 0 && fs.realpathSync(top.stdout.replace(/\n$/, '')) === root;
if (!checkout && (top.error || fs.lstatSync(path.join(root, '.git'), { throwIfNoEntry: false }))) {
  console.error('docs: cannot read the Git checkout');
  process.exit(1);
}
const files = new Set(checkout
  ? git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.md', ':(exclude)packages/editor/').split('\0').filter(Boolean)
  : markdownOnDisk());
files.add('README.md');
const errors = [];
// One line per kind of error met, printed after the errors: what to do about it.
const fixes = new Set();

const readme = readMarkdown('README.md');
if (readme === null) {
  console.error(errors[0]);
  process.exit(1);
}
const readmeLines = readme.trimEnd().split('\n').length;
if (readmeLines > 80) {
  errors.push(`README.md: ${readmeLines} lines, cap is 80`);
  fixes.add('Fix: cut README.md to 80 lines; move the detail to a page under docs/ and link to it');
}
const START = '<!-- timeline:start -->';
const END = '<!-- timeline:end -->';
const count = (marker) => readme.split(marker).length - 1;
const oneBlock = count(START) === 1 && count(END) === 1 && readme.indexOf(START) < readme.indexOf(END);
if (!oneBlock) errors.push(`README.md: needs exactly one ${START} and one ${END}, start first; it has ${count(START)} and ${count(END)}`);
const fromJob = process.argv.includes('--timeline-from-job');
// The day's batch branch, where the housekeeping PR lands before the batch merges into main.
const ROUTINE = /^routine\/[^/\s]+$/;
if (fromJob) {
  const why = jobError();
  if (why) errors.push(why);
}
if (!checkout) console.log('docs: not a git checkout of this repo, so the README timeline rule is skipped');
else if (!fromJob && oneBlock && !ROUTINE.test(branchName() ?? '')) {
  const why = timelineError(readme);
  if (why) errors.push(why);
}

const md = new MarkdownIt({ html: true });
const anchors = new Map();
for (const file of files) {
  const text = file === 'README.md' ? readme : readMarkdown(file);
  if (text === null) continue;
  for (const block of md.parse(text, {})) for (const token of block.children ?? []) {
    const target = token.type === 'link_open' ? token.attrGet('href') : token.type === 'image' ? token.attrGet('src') : null;
    if (!target || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) continue;
    if (!localLinkExists(file, target)) {
      errors.push(`${file}: broken link ${target}`);
      fixes.add("Fix: use an existing relative path or a full https:// address. Match Markdown fragments to headings or explicit anchors");
    }
  }
}

if (errors.length) {
  console.error([...errors, ...fixes].join('\n'));
  process.exit(1);
}
console.log(`docs ok: ${files.size} files, README ${readmeLines} lines`);

function inside(file) {
  const rel = path.relative(root, file);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function realPathInside(file) {
  if (!inside(file)) return null;
  const real = fs.realpathSync(file);
  return inside(real) ? real : null;
}

function readMarkdown(file) {
  try {
    const real = realPathInside(path.join(root, file));
    if (real && fs.statSync(real).isFile()) return fs.readFileSync(real, 'utf8');
  } catch (error) {
    if (!['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) throw error;
  }
  errors.push(`${file}: needs a regular Markdown file inside the repository`);
  return null;
}

function markdownAnchors(text) {
  const headings = new Set();
  const explicit = new Set();
  const blocks = md.parse(text, {});
  for (const [i, block] of blocks.entries()) {
    if (block.type === 'heading_open') {
      // Use visible inline text, excluding markup and link destinations.
      const title = blocks[i + 1].children
        .filter((token) => token.type === 'text' || token.type === 'code_inline')
        .map((token) => token.content).join('');
      const base = title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '').replaceAll(' ', '-');
      let slug = base;
      for (let n = 1; headings.has(slug); n++) slug = `${base}-${n}`;
      headings.add(slug);
    }
    for (const token of block.children ?? [block]) {
      if (token.type !== 'html_inline' && token.type !== 'html_block') continue;
      const html = token.content.replace(/<!--[\s\S]*?-->/g, '');
      for (const [tag] of html.matchAll(/<a\s[^>]*>/gi)) {
        for (const match of tag.matchAll(/\s(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
          explicit.add(match[1] ?? match[2] ?? match[3]);
        }
      }
    }
  }
  return new Set([...headings, ...explicit]);
}

function localLinkExists(file, target) {
  try {
    // Split the URL first: an encoded # or ? can be part of the filename.
    const urlPath = target.split(/[?#]/, 1)[0];
    const name = urlPath ? decodeURIComponent(urlPath) : path.basename(file);
    if (name.includes('\\') || name.includes('\0')) return false;
    const at = name.startsWith('/') ? path.resolve(root, `.${name}`) : path.resolve(root, path.dirname(file), name);
    const real = realPathInside(at);
    if (!real) return false;
    const stat = fs.statSync(real);
    if (!stat.isFile()) return stat.isDirectory();
    const hash = target.indexOf('#');
    if (hash < 0 || hash === target.length - 1 || !/\.md$/i.test(at)) return true;
    const fragment = decodeURIComponent(target.slice(hash + 1));
    if (!anchors.has(real)) anchors.set(real, markdownAnchors(fs.readFileSync(real, 'utf8')));
    return anchors.get(real).has(fragment);
  } catch (error) {
    if (error instanceof URIError || ['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) return false;
    throw error;
  }
}

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

// The job regenerates the block on main and checks right after, so only there may it skip the rule.
function jobError() {
  const why = 'README.md: --timeline-from-job is only for the housekeeping job, on main at origin/main; here ';
  if (!checkout) return `${why}this is not a git checkout of this repo`;
  let head;
  try {
    head = git('rev-parse', '--verify', '--quiet', 'HEAD^{commit}').trim();
  } catch {
    return `${why}HEAD has no commit`;
  }
  let main;
  try {
    main = git('rev-parse', '--verify', '--quiet', 'origin/main^{commit}').trim();
  } catch {
    return `${why}origin/main does not resolve`;
  }
  return head === main ? null : `${why}HEAD is ${head.slice(0, 12)} and origin/main is ${main.slice(0, 12)}`;
}

// A pull request's head branch in Actions, but only a head from this repo: a fork can name a branch routine/x.
// Elsewhere the branch checked out, or null on a detached HEAD.
function branchName() {
  const head = process.env.GITHUB_HEAD_REF;
  if (head) {
    try {
      const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
      const own = event.repository?.full_name;
      return own && event.pull_request?.head?.repo?.full_name === own ? head : null;
    } catch {
      return null;
    }
  }
  try {
    return git('symbolic-ref', '--quiet', '--short', 'HEAD').trim() || null;
  } catch {
    return null;
  }
}

function timelineError(readme) {
  const block = (text) => /<!-- timeline:start -->[\s\S]*?<!-- timeline:end -->/.exec(text)?.[0] ?? null;
  const rule = 'the README timeline block is written only by the housekeeping job, on the day\'s routine/<date> batch branch';
  try {
    git('rev-parse', '--verify', '--quiet', 'origin/main^{commit}');
  } catch {
    return `README.md: cannot check the timeline block: origin/main does not resolve here (git fetch origin main); ${rule}`;
  }
  let base;
  try {
    base = git('merge-base', 'HEAD', 'origin/main').trim();
  } catch {
    return `README.md: cannot check the timeline block: HEAD and origin/main share no commit; ${rule}`;
  }
  let then = '';
  try {
    then = git('show', `${base}:README.md`);
  } catch {}
  if (block(readme) === block(then)) return null;
  return `README.md: the timeline block differs from origin/main at ${base.slice(0, 12)}; ${rule}, so put it back as it is there, or \`git fetch origin main\` if main has moved`;
}

// What the root .gitignore names, plus .git, node_modules and Barkpark's editor text; the walk never follows a
// symlinked directory. Plain names only, as git reads them: a bare name matches at any depth, a
// name with a slash only from the root. Globs and negations are left out.
function markdownOnDisk() {
  const gitignore = path.join(root, '.gitignore');
  const rules = (fs.existsSync(gitignore) ? fs.readFileSync(gitignore, 'utf8') : '').split('\n')
    .map((line) => line.trim().replace(/\/$/, '')).filter((line) => line && !/^[#!]/.test(line) && !/[*?[\]\\]/.test(line));
  const anywhere = new Set(['.git', 'node_modules', ...rules.filter((rule) => !rule.includes('/'))]);
  const fromRoot = new Set(['packages/editor', ...rules.filter((rule) => rule.includes('/')).map((rule) => rule.replace(/^\//, ''))]);
  const out = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (!rel && e.isDirectory() && e.name.startsWith('.sync-')) continue; // retained sync backups
      if (anywhere.has(e.name) || fromRoot.has(name)) continue;
      if (e.isDirectory()) stack.push(name);
      else if (e.isFile() && name.endsWith('.md')) out.push(name);
    }
  }
  return out.sort();
}
