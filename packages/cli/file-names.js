// SPDX-License-Identifier: Apache-2.0
// What a file is by its name. import-formats.js asks here before it goes by a file's ending, so the command line, a
// folder opened in the playground and Open file all know the same names: Dockerfile, nginx.conf, .env.example.
//
//   name ─► without what says it is a copy or a template (plainName)
//        ─► an ending a document format reads? that format
//        ─► a usual name of a settings file (FILE_NAMES, or MAYBE_NAMES with a look at the text)? its format
//        ─► no ending, or .txt? a text, when it doesn't look like settings, a password or a key
//        ─► anything else is not read
//
// Names are lowercase; * stands for any part of a name. Nothing here imports a node: module: the playground bundles it.

const COPY = /(?:[.\s~]+|(?: -)? copy(?: \d+)?| \(\d+\)|[.\s_-](?:example|sample|dist|template|tmpl|tpl|gotmpl|j2|jinja2?|erb|bak|backup|old|orig|save|local))$/;

/** A path in lowercase, without what says its file is a copy or a template: a/Config.yml.example.bak is a/config.yml. */
export function plainName(name) {
  let plain = String(name ?? '').toLowerCase();
  for (let last = ''; last !== plain && plain.length < 1000; ) {
    last = plain;
    const less = plain.replace(COPY, '');
    if (less && !/[/\\]$/.test(less)) plain = less;
  }
  return plain;
}

/**
 * A path as plainName gives it, less a number or a date at its end too, where a name with an ending is left or one that
 * begins with a dot: config.yml.1, config.yml.20240101 and .npmrc.2, not notes.2024. A manual page (nginx.conf.5) ends so
 * as well: ask its format first.
 */
export function withoutNumber(name) {
  let plain = plainName(name);
  for (let last = ''; last !== plain && plain.length < 1000; ) {
    last = plain;
    const less = plain.replace(/[._-]\d[\d-]*$/, '');
    if (less !== plain && (/(?:^|[/\\])\.[^/\\]+$/.test(less) || /\.[^/\\.\s]*\p{L}[^/\\.\s]*$/u.test(less))) plain = plainName(less);
  }
  return plain;
}

const COPIED = /(?:[.\s~]+|(?: -)? copy(?: \d+)?| \(\d+\))$/i;
const EXAMPLE = /[.\s_-](?:example|sample|template|dist|defaults?)(?:[.\s_-]|$)/i;

/**
 * The name a format's reader is given for a file `name`: without what says it is a copy, so that .env copy is .env there too.
 * env, .dev.vars and .env-prod are real files of the .env kind, and are given as one, unless they are an example.
 */
export function readName(name) {
  const at = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1;
  let base = name.slice(at);
  for (let last = ''; last !== base && base.length < 1000; ) {
    last = base;
    base = base.replace(COPIED, '') || base;
  }
  const real = EXAMPLE.test(base) ? null : /^(?:\.env|env|dotenv|\.dev\.vars)(?:[._-](.*))?$/i.exec(base);
  return name.slice(0, at) + (real ? `.env${real[1] ? `.${real[1]}` : ''}` : base);
}

/**
 * Format id → its usual file names, where no ending of the format's says it (as for go.mod and .editorconfig). With a / the
 * name before it is the file's folder. A * at the end takes no ending a document format reads (`ends`), and none of CODE:
 * Dockerfile.prod is a Dockerfile, Dockerfile.ipynb a notebook.
 */
export const FILE_NAMES = {
  brewfile: ['brewfile', '.brewfile', 'brewfile.*', 'brewfile-*'],
  caddyfile: ['caddyfile', 'caddyfile.*', 'caddyfile-*'],
  codeowners: ['codeowners', 'codeowners.*'],
  crontab: ['crontab', 'crontab.*', 'crontab-*'],
  dockerfile: ['dockerfile', 'dockerfile.*', 'dockerfile-*', 'dockerfile_*', 'containerfile', 'containerfile.*', 'containerfile-*', '*.containerfile'],
  dotenv: ['.env', '.env.*', '.env-*', '.env_*', 'env', 'dotenv', 'dotenv.*', '.dev.vars', '.dev.vars.*'],
  gemfile: ['gemfile', 'gemfile.*', 'gemfile-*', 'gems.rb'],
  makefile: ['makefile', 'makefile.*', 'makefile-*', 'gnumakefile', 'gnumakefile.*', 'bsdmakefile', 'justfile', '.justfile', 'justfile.*'],
  nginx: ['nginx*.conf', '*nginx.conf', '*nginx.conf.*'],
  podfile: ['podfile', 'podfile.*', 'podfile-*'],
  pom: ['pom.xml', 'pom-*.xml', '*.pom.xml'],
  redirects: ['_redirects'],
};

// Endings of code, pictures and data, and of settings files: neither a variant's name (Dockerfile.prod) nor a text's.
const CODE = new Set('js mjs cjs jsx ts mts cts tsx go rb py php pl rs c h cc cpp hpp cs java kt kts swift scala lua vim sh bash zsh fish ps1 bat css scss diff patch lock log png jpg jpeg gif svg ico xpm pdf json xml yaml yml toml'.split(' '));
const SETTINGS = new Set('conf cfg config ini env properties tf tfvars hcl key pem'.split(' '));

const parsed = (text) => {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
};
// JSON with a mistake in it, or with comments before it: it begins as an object, or a list of them, and has a "name": early on.
function beginsAsJson(text) {
  let at = 0;
  for (;;) {
    while (/[\s\uFEFF]/.test(text[at] ?? '')) at++;
    const close = text.startsWith('//', at) ? '\n' : text.startsWith('/*', at) ? '*/' : '';
    if (!close) break;
    const end = text.indexOf(close, at + 2);
    if (end === -1) return false;
    at = end + close.length;
  }
  const start = text.slice(at, at + 2000);
  return /^(?:\[\s*)?\{\s*["/}]/.test(start) && /"[^"\n]{0,100}"\s*:/.test(start);
}

/** Whether a text is JSON: it parses as an object or a list, or plainly begins as one. [ ] milk and [1] Ada are texts. */
export const isJson = (text) => /^\uFEFF?\s*[[{/]/.test(text) && (typeof parsed(text) === 'object' || beginsAsJson(text));
// A doc of ours: an object whose blocks are a list, or a list of blocks. One that is broken off is told by its words.
function isDoc(text) {
  const json = parsed(text);
  if (json === undefined) return /^\uFEFF?\s*\{/.test(text) && /"blocks"\s*:/.test(text) && !givesSecret(text);
  return Array.isArray(json) ? json.every((block) => typeof block?.type === 'string') && !givesSecret(text) : Array.isArray(json?.blocks);
}
const isSettings = (text) => isJson(text) && !isDoc(text);
const lines = (text) => text.slice(0, 100_000).split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
// Its first line ends in ; or {, and no line opens a [section] or a <Tag>, as other servers' files in the same folders do.
const isDirectives = (text) => /^[a-z_]+\b.*[;{](?:\s*#.*)?$/.test(lines(text)[0] ?? '') && !lines(text).some((line) => /^(?:\[[\w:. -]+\]$|<\/?[A-Za-z?!])/.test(line));
const isServer = (text) => isDirectives(text) && lines(text).some((line) => /^(?:server|upstream|location|http|events)\b[^;]*\{/.test(line));
const isDockerfile = (text) => /^(?:FROM|ARG)\s+\S/.test(lines(text)[0] ?? '') && lines(text).some((line) => /^(?:RUN|COPY|ADD|CMD|ENV|ENTRYPOINT|WORKDIR|USER|EXPOSE|LABEL|VOLUME|HEALTHCHECK)\s+\S/.test(line));
// Apache's files, and what kubectl reads: no format here takes them.
const isOther = (text) => /^[ \t]*<(?:VirtualHost|Directory|Location|IfModule|Proxy)\b/m.test(text) || (/^[ \t]*apiVersion[ \t]*:/m.test(text) && /^[ \t]*kind[ \t]*:/m.test(text));
const SCHEDULE = /^(?:@\w+|(?:[\d*][\w*/,-]*\s+){2}(?:[\w*/,-]+\s+){2}[\w*/,-]+)\s+\S/;
const isCrontab = (text) => lines(text).some((line) => SCHEDULE.test(line)) && lines(text).every((line) => SCHEDULE.test(line) || /^\w+\s*=/.test(line));
const PINNED = /^[\w.-]+(?:\[[\w,. -]*\])?\s*(?:==|>=|<=|~=|!=|@\s*\S+:\/\/)|^--(?:extra-)?index-url\b/;
const isPinned = (text) => lines(text).some((line) => PINNED.test(line)) && lines(text).every((line) => PINNED.test(line) || /^(?:-|[\w.-]+(?:\[[\w,. -]*\])?\s*(?:[;<>].*)?$)/.test(line));

/**
 * Names that may also be something else, such as a text about it: a format's `id`, the names, and `takes(text)`, whether
 * the text is one (the format's own root rule when there is none here). `bare`: any file with no ending.
 */
export const MAYBE_NAMES = [
  { id: 'composer', names: ['composer.json'], takes: isSettings },
  { id: 'crontab', names: ['cron.d/*', 'crontabs/*'], bare: true, takes: isCrontab },
  { id: 'dockerfile', names: ['dockerfile.*'], takes: (text) => /^(?:FROM|ARG)\s/i.test(lines(text)[0] ?? '') },
  { id: 'dockerfile', names: ['*dockerfile'], bare: true, takes: isDockerfile },
  { id: 'firebase', names: ['firebase.json'], takes: isSettings },
  { id: 'nginx', names: ['nginx/*.conf', 'nginx/*.conf.*', 'conf.d/*.conf', 'conf.d/*.conf.*', 'sites-available/*', 'sites-enabled/*', 'sites/*.conf', 'sites/*.conf.*'], takes: isDirectives },
  // A site has its address for a name, and some end as a document does: example.org.
  { id: 'nginx', names: ['*.conf', '*.conf.*', 'sites/*', '*.org', '*.in', '*.pm', '*.bb', '*.dj', '*.rest'], bare: true, takes: isServer },
  { id: 'packagejson', names: ['package.json'], takes: isSettings },
  { id: 'prettierrc', names: ['.prettierrc.json'], takes: isSettings },
  { id: 'pyrequirements', names: ['requirements*.txt', '*requirements.txt', 'requirements/*.txt', 'constraints*.txt', 'requirements*.in'] },
  { id: 'pyrequirements', names: ['*.txt'], takes: isPinned },
  { id: 'renovate', names: ['renovate.json', 'renovate.json5', '.renovaterc.json'], takes: (text) => !isDoc(text) },
  { id: 'securitytxt', names: ['security.txt'], takes: (text) => /^(?:contact|expires|canonical|policy)\s*:/im.test(text) },
  { id: 'sitemap', names: ['sitemap.xml', 'sitemap-*.xml', 'sitemap_*.xml'], takes: (text) => /<(?:urlset|sitemapindex)\b/.test(text) },
  { id: 'tsconfig', names: ['tsconfig.json', 'tsconfig.*.json', 'tsconfig-*.json', 'jsconfig.json'], takes: (text) => !isDoc(text) },
  { id: 'turbo', names: ['turbo.json'], takes: isSettings },
  { id: 'vercel', names: ['vercel.json'], takes: isSettings },
];

// Settings and key files with no ending, or with a document's. Any other ending no format reads needs no line here.
const UNREAD = [
  'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519', '.ssh/*', '.aws/*', '.kube/*', '.docker/*', 'sites-available/*', 'sites-enabled/*', 'cron.d/*',
  'npmrc', 'netrc', '_netrc', 'pgpass', 'htpasswd', 'htaccess', 'kubeconfig', 'hosts', 'inventory', 'jenkinsfile', 'vagrantfile', 'shadow', 'gshadow', 'msmtprc',
  '*credentials', '*credentials.txt', '*secret', '*secret.txt', '*secrets', '*secrets.txt', '*password', '*password.txt', '*passwords', '*passwords.txt', '*vaultpass', '*vault_pass', '*token', '*token.txt', '*tokens.txt', '*_key', '*-key', '*keyfile', '*kube_config',
  '*passwd', '*passwd.txt', '*apikey', '*apikey.txt', '*api_key.txt', '*api-key.txt', '*password_file', '*secret_key_base', '*rootkey.csv', '*accesskeys.csv', '*credentials.csv', '*passwords.csv',
];

// Texts by another ending than .txt, and those whose last part is no ending: README.en, README.Debian, LICENSE.MIT, COPYING.LESSER.
const TEXT = /(?:\.(?:text|markdoc|mdown|mkdn?|mkdown|mdwn|mdc|rmd|ronn|livemd)|^(?:readme|install)\.[\w-]+|^(?:licen[cs]e|copying)[.-](?:mit|bsd|apache|gpl|lgpl|agpl|mpl|isc|cc0|lesser|lib)[\w.-]*)$/;

const parts = (name) => {
  const all = plainName(name).split(/[/\\]/).filter(Boolean);
  return { base: all.at(-1) ?? '', folder: all.at(-2) ?? '' };
};

/** Whether the lowercase `text` is `pattern`, where each * stands for any signs, none too. Linear. */
function fits(pattern, text) {
  const pieces = pattern.split('*');
  if (pieces.length === 1) return pattern === text;
  if (!text.startsWith(pieces[0]) || !text.endsWith(pieces.at(-1)) || text.length < pattern.length - pieces.length + 1) return false;
  let at = pieces[0].length;
  return pieces.slice(1, -1).every((piece) => {
    const next = text.indexOf(piece, at);
    at = next + piece.length;
    return next !== -1;
  });
}

const lastPart = (base) => (base.lastIndexOf('.') === -1 ? '' : base.slice(base.lastIndexOf('.') + 1));

/** Whether a file `name` (a path too) is one of `names`; a * at the end takes none of `ends`, nor, when `code` is not set, of CODE, but for a name told by its folder. */
export function hasName(name, names, ends = new Set(), code = false) {
  const { base, folder } = parts(name);
  if (!base) return false;
  const end = lastPart(base);
  const other = ends.has(end) || (!code && CODE.has(end));
  return names.some((one) => {
    const slash = one.indexOf('/');
    if (slash !== -1 && one.slice(0, slash) !== folder) return false;
    return !(other && slash === -1 && one.endsWith('*')) && fits(one.slice(slash + 1), base);
  });
}

/** A file name's ending, lowercase with no dot; '' for none and for a text's (TEXT). It has a letter and no blank: 1. Introduction has none. */
export function endOf(name) {
  const { base } = parts(name);
  const end = lastPart(base);
  return !/^\S*\p{L}\S*$/u.test(end) || (!CODE.has(end) && !SETTINGS.has(end) && TEXT.test(base)) ? '' : end;
}

/** The id of the format that takes a file by its usual name alone, or undefined. */
export const idByName = (name, ends) => Object.keys(FILE_NAMES).find((id) => hasName(name, FILE_NAMES[id], ends));

/** The entries of MAYBE_NAMES a file may be one of, by its name. */
export const maybes = (name, ends) => MAYBE_NAMES.filter((one) => (one.bare && !endOf(name)) || hasName(name, one.names, ends, true));

/** Whether a file's name, with its folder, is one of MAYBE_NAMES. */
export const mayBe = (name) => MAYBE_NAMES.some((one) => hasName(name, one.names, undefined, true));

const SETTING = /^(?:export\s+|set\s+|\/\/\S*)?["']?[A-Za-z_][\w.[\]-]*["']?\s*=(?!=)\s*\S?/;
const COMMENT = /^(?:#|;|\/\/(?!.*=))/;
const PRIVATE_KEY = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY/;

/** Whether a text looks like settings: by how many of its lines say name = value. A # line in a text is a heading, not a comment. */
export function looksLikeSettings(text) {
  let [all, set, headings] = [0, 0, 0];
  for (const raw of String(text ?? '').slice(0, 100_000).split('\n')) {
    const line = raw.trim().slice(0, 300);
    if (!line) continue;
    if (COMMENT.test(line)) {
      if (/^#{1,6}\s/.test(line)) headings++;
      continue;
    }
    all++;
    if (SETTING.test(line)) set++;
  }
  return set === all ? set > 0 : set >= 2 && set * 2 >= all + headings;
}

// A name that ends as that of a password or a key: DB_PASSWORD, apiKey, Access key.
const SECRET_NAME = /(?:password|passwd|passphrase|passcode|passord|(?:^|[^a-z])(?:pwd|pass|pw)|secret|token|api[ _.-]?key|(?:access|private|secret|signing|encryption|account|auth|master|license)[ _.-]?key(?:[ _.-]?id)?|key[_-]data)$/i;

// Such a name, then a blank and a value: requirepass x, SetEnv DB_PASSWORD x, HashedControlPassword x.
const SPACED = /^\s*(?:(?:requirepass|masterauth)\s+\S|(?:[Ss]et[Ee]nv|SETENV|ENV)\s+\S*(?:[Pp]ass(?:word|wd)|PASS(?:WORD|WD)|[Ss]ecret|SECRET|[Tt]oken|TOKEN|[Kk]ey|KEY)\s+\S|(?:\w*_(?:password|passwd|secret|token|key|PASSWORD|PASSWD|SECRET|TOKEN|KEY)|\w*[a-z](?:Password|Passwd|Secret|Token|Key))\s+\S+\s*$)/;
const PAIR = /\bkey\s*=\s*["'][^"']*(?:password|passwd|secret|token|key)["']\s+value\s*=\s*["'][^"']/i;
// Such a name further on in a line (host=h db_password=x, <user password="x">), and a login: in an address, after -u, in a .netrc.
const FURTHER = /(?:(?:^|[^a-z])(?:pass|pwd|pw)|password|passwd|passphrase|secret|token|api[_-]?key|(?:access|private|secret)[_-]?key)["']?(?:\s*=(?!=)\s*|:\s*(?=["']))["']?[^\s"'=]/i;
const LOGIN = /:\/\/[^\s/@:]{0,200}:[^\s/@]{1,200}@|(?:^|\s)(?:-u|--user)\s+["']?[\w.@-]{1,100}:[^\s/]|^\s*(?:machine\s+\S+\s+)?login\s+\S+\s+password\s+\S/;

/** Whether a line looks like a password or a key: such a name, then : or = and a value; or a login. */
export function givesSecret(text) {
  return String(text ?? '').slice(0, 2_000_000).split('\n').some((raw) => {
    const line = raw.slice(0, 1000);
    if (FURTHER.test(line) || SPACED.test(line) || PAIR.test(line) || LOGIN.test(line)) return true;
    const at = line.search(/[:=]/);
    if (at < 1 || at > 100 || line.startsWith('==', at)) return false;
    const name = line.slice(0, at).replace(/^[\s>*#"'`-]+(?:\d+[.)]\s+)?|(?:\s*\([^()]*\))?[\s*"'`]+$|\s*\([^()]*\)$/g, '');
    const value = line.slice(at + 1).trim();
    return /^[\w .-]{1,60}$/.test(name) && SECRET_NAME.test(name) && value !== '' && !/^(?:#|""|''|null\b|~$)/.test(value);
  });
}

const KIND = 'it is a settings file, or a kind that is not read here';
const LINES = 'it looks like settings, or a line in it looks like a password or a key';
const NOT_TEXT = 'it is not UTF-8 text';

/**
 * Why a file is not read when no format, or only plain text, takes its name: { why } in a few words, `ordinary` when it may be
 * ordinary text all the same; undefined when it is read. `plain`: whether plain text takes it (.txt).
 */
export function whyUnread(name, text, plain) {
  const end = endOf(name);
  if ((isJson(text) || end === 'json') && isDoc(text)) return undefined;
  if (text.includes('\0')) return { why: NOT_TEXT };
  if (PRIVATE_KEY.test(text)) return { why: 'it holds a private key' };
  // A settings file saved with .txt after its name.
  const inner = plain ? plainName(name).slice(0, -'.txt'.length) : '';
  const known = parts(inner).base.startsWith('.') || CODE.has(lastPart(inner)) || SETTINGS.has(lastPart(inner));
  if (isUnread(name) || (inner && (known || idByName(inner) || hasName(inner, UNREAD))) || (end && !plain) || isJson(text)) return { why: KIND, ordinary: true };
  return isOther(text) || looksLikeSettings(text) || givesSecret(text) ? { why: LINES, ordinary: true } : undefined;
}

/** Whether a file is a settings or key file by a name that has no ending, or a document's. */
export const isUnread = (name) => hasName(name, UNREAD);

/** Why a file whose ending a document format reads is not read all the same: by its name, or a server's file (example.org). */
export const whyUnreadDocument = (name, text) => ((isUnread(name) && !(endOf(name) === 'json' && isDoc(text))) || (/\.(?:org|in|pm|bb|dj|rest)$/.test(plainName(name)) && isOther(text)) ? { why: KIND, ordinary: true } : undefined);

/** Why a file that begins as UTF-16 is not read, or undefined. */
export const whyEncoded = (text) => (text.slice(0, 4).includes('\0') ? { why: NOT_TEXT } : undefined);
