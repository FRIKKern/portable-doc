// SPDX-License-Identifier: Apache-2.0
// Which files are not read: settings and key files that no format reads by their name, code, and texts that look like
// settings, a password or a key. This only says no. Which format reads a file is import-formats.js's own choice (formatOf), and what is not
// refused here is read as if this module were not there. Naming a format (--from) passes it by.
// Names are compared in lowercase; * stands for any part of a name. Nothing here imports a node: module: the playground
// bundles it.
import { blockSchema } from '@portable-doc/validate';
import { INPUT_FORMATS, formatOf } from './import-formats.js';

/** The formats of settings files (scripts/fixtures/import-secrets/as-written.json lists the others). */
export const SETTINGS = new Set(
  (
    'brewfile bruno caddyfile codeowners composer crontab csproj dockerfile dotenv editorconfig eslintrc firebase gemfile ' +
    'gomod har http insomnia makefile nginx packagejson podfile pom postman prettierrc pyrequirements redirects renovate ' +
    'securitytxt sitemap systemd terraform tsconfig turbo vercel'
  ).split(' '),
);

/** Format id → usual names of its files that its endings do not tell. */
const USUAL = {
  brewfile: ['brewfile', '.brewfile', 'brewfile.*'],
  caddyfile: ['caddyfile', 'caddyfile.*'],
  codeowners: ['codeowners'],
  crontab: ['crontab', 'crontab.*'],
  dockerfile: ['dockerfile', 'dockerfile.*', 'dockerfile-*', 'dockerfile_*', 'containerfile', 'containerfile.*', '*-dockerfile', '*_dockerfile'],
  dotenv: ['.env.*', '.env-*', '.env_*', '.dev.vars.*', 'env.example', 'env.sample', 'env.template'],
  gemfile: ['gemfile', 'gemfile.*', 'gems.rb'],
  makefile: ['makefile', 'makefile.*', 'gnumakefile', 'gnumakefile.*', 'bsdmakefile', 'justfile', '.justfile'],
  nginx: ['nginx*.conf', '*nginx.conf', '*nginx.conf.*'],
  podfile: ['podfile', 'podfile.*'],
  redirects: ['_redirects'],
};

// Settings and key files with no ending of their own, or with a document's.
const UNREAD = [
  'env', 'dotenv', '.env', '.dev.vars', 'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519', 'kubeconfig', '*kube_config', 'npmrc', 'netrc', '_netrc', 'pgpass',
  'htpasswd', 'htaccess', 'msmtprc', 'shadow', 'gshadow', 'hosts', 'inventory', 'jenkinsfile', 'vagrantfile', '*credentials', '*secret', '*secrets', '*password',
  '*passwords', '*passwd', '*password_file', '*vaultpass', '*vault_pass', '*token', '*tokens', '*apikey', '*api_key', '*api-key', '*_key', '*-key', '*keyfile',
  '*secret_key_base', '*rootkey.csv', '*accesskeys.csv', '*credentials.csv', '*passwords.csv',
];

// Endings of settings, key and code files that no format here reads. A file with an ending that is in no list is judged by
// what is in it, as a .txt file is.
const SETTINGS_ENDS = new Set(
  (
    'yml yaml toml ini conf cfg config cnf env envrc flaskenv properties props tf tfvars tfstate hcl nomad json5 jsonc plist reg gradle ' +
    'npmrc yarnrc netrc pypirc pgpass htpasswd htaccess gitconfig git-credentials s3cfg boto curlrc wgetrc bashrc zshrc zshenv profile bash_profile bash_history zsh_history ' +
    'secret secrets password passwords passwd vault_pass vault-token key pem crt cer der p12 pfx p8 ppk jks keystore gpg kdbx ovpn'
  ).split(' '),
);
const CODE = new Set(
  (
    'js mjs cjs jsx ts mts cts tsx gjs gts vue svelte astro go rb rake py pyi php phtml pl rs c h cc cpp hpp cs vb fs java kt kts scala groovy clj swift m mm dart ex exs erl hs ml jl ' +
    'lua vim el sh bash zsh fish ps1 psm1 bat cmd css scss sass less styl haml slim pug ejs hbs twig cshtml razor sol zig nim cue nix rego cmake bazel gemspec podspec'
  ).split(' '),
);
// Markdown by another ending, and logs: read as they are, as .md is.
const AS_MARKDOWN = new Set('text markdoc mdown mkd mkdn mkdown mdwn mdc rmd ronn livemd log'.split(' '));
// Texts by an ending that no format here reads, or by their name: a README is a document, whatever examples stand in it.
const TEXT_ENDS = new Set('eml gitignore dockerignore npmignore gitattributes'.split(' '));
// README.pl is in Polish, README.cs in Czech and README.el in Greek.
const LANGUAGE = new Set(['pl', 'cs', 'el', 'ml']);
const TEXT_NAME = /^(?:readme|install|changelog|changes|history|news|authors|contributors|contributing|maintainers|notice|todo|licen[cs]e|copying)(?:[.-][\w.-]+)?$/;

const COPY = /(?:[.\s~]+|(?: -)? copy(?: \d+)?| \(\d+\)|[.\s_-](?:example|sample|dist|template|tmpl|tpl|gotmpl|j2|jinja2?|erb|bak|backup|old|orig|save|local))$/;
const EXAMPLE = /[.\s_-](?:example|sample|template|dist|defaults?)(?:[.\s_~-]|$)/;
const REAL_ENV = /^(?:\.env|\.dev\.vars)(?![\p{L}\p{N}])/u;
// A name over 1000 signs is told by its end.
const baseOf = (name) => (String(name ?? '').toLowerCase().split(/[/\\]/).filter(Boolean).at(-1) ?? '').slice(-1000);

/** A file's own name in lowercase, less what says it is a copy or a template: Config.yml.example.1 is config.yml. */
export function plainName(name) {
  let plain = baseOf(name);
  for (let last = ''; last !== plain; ) {
    last = plain;
    const less = plain.replace(COPY, '') || plain;
    const numbered = less.replace(/[._-]\d[\d.-]*$/, '');
    plain = numbered !== less && (/^\.[^.]/.test(numbered) || /\.[^.\s]*\p{L}[^.\s]*$/u.test(numbered)) ? numbered : less;
  }
  return plain;
}

/** Whether the lowercase `text` is `pattern`, where each * stands for any signs, none too. Linear. */
function fits(pattern, text) {
  const pieces = pattern.split('*');
  if (pieces.length === 1) return pattern === text;
  return text.length >= pattern.length - pieces.length + 1 && text.startsWith(pieces[0]) && text.endsWith(pieces.at(-1)) && (pieces.length < 3 || text.includes(pieces[1]));
}
const isOne = (name, names) => names.some((one) => fits(one, name));
const isUnread = (name) => isOne(name, UNREAD) || isOne(name.replace(/^\./, ''), UNREAD);

// An ending has a letter and no blank: 1. Introduction and notes.2024 have none.
const endOf = (base) => {
  const end = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1) : '';
  return /^\S+$/.test(end) && /\p{L}/u.test(end) ? end : '';
};

const parsed = (text) => {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return undefined;
  }
};
// JSON with a mistake in it: it begins as an object, or a list of them, and has a "name": early on.
const beginsAsJson = (text) => /^\uFEFF?\s*(?:\[\s*)?\{\s*["/}]/.test(text) && /"[^"\n]{0,100}"\s*:/.test(text.slice(0, 2000));
const isJson = (text) => /^\uFEFF?\s*[[{]/.test(text) && (typeof parsed(text) === 'object' || beginsAsJson(text));
// A doc of ours, whatever its words say: a list of blocks, or an object with a list of them in blocks. One with a slip in it
// (bloks, a type that is no block's, a comma too many) is one too, so that it can be put right in the editor.
const TYPES = new Set(blockSchema.properties.type.enum);
const isBlocks = (list) => Array.isArray(list) && list.filter((block) => TYPES.has(block?.type)).length * 2 >= list.length;
function isDoc(text) {
  const json = parsed(text);
  if (json === undefined) return /^\uFEFF?\s*\{/.test(text) ? /"blocks"\s*:\s*\[/.test(text) : TYPES.has(/^\uFEFF?\s*\[\s*\{\s*"type"\s*:\s*"([^"\n]{1,60})"/.exec(text)?.[1]);
  if (Array.isArray(json)) return isBlocks(json);
  return Array.isArray(json?.blocks) || Object.keys(json ?? {}).length === 0 || Object.values(json).some((list) => Array.isArray(list) && list.length > 0 && isBlocks(list));
}

const linesOf = (text) => text.slice(0, 100_000).split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
const isServer = (lines) => /^[a-z_]+\b.*[;{](?:\s*#.*)?$/.test(lines[0] ?? '') && lines.some((line) => /^(?:server|upstream|location|http|events)\b[^;]*\{/.test(line));
const isDockerfile = (lines) => /^(?:FROM|ARG)\s+\S/.test(lines[0] ?? '') && lines.some((line) => /^(?:RUN|COPY|ADD|CMD|ENV|ENTRYPOINT|WORKDIR|USER|EXPOSE|LABEL|VOLUME)\s+\S/.test(line));
const isTerraform = (lines) => /^(?:terraform|locals|(?:provider|variable|module|output)\s+"[\w-]+"|(?:resource|data)\s+"[\w-]+"\s+"[\w-]+")\s*\{/.test(lines[0] ?? '');
// A server with a line only nginx has; http { alone may be another program's.
const isNginx = (lines) => isServer(lines) && lines.some((line) => /^server\s*\{/.test(line)) && lines.some((line) => /(?:^|\{\s*)(?:listen|server_name|proxy_pass|location|root|return)\s[^;{]*[;{]/.test(line));
// Five fields and a command, or cron's own word and a command: numbers, *, and in the last two the short names of months and days.
const field = (names = '') => {
  const one = names ? `(?:\\d{1,2}|${names})` : '\\d{1,2}';
  const range = `(?:\\*|${one}(?:-${one})?)(?:/\\d{1,2})?`;
  return `${range}(?:,${range})*\\s+`;
};
const SCHEDULE = new RegExp(
  `^(?:@(?:reboot|yearly|annually|monthly|weekly|daily|midnight|hourly)\\s+|${field().repeat(3)}${field('jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec')}${field('sun|mon|tue|wed|thu|fri|sat')})[^\\s\\d]`,
  'i',
);
const isCrontab = (lines) => lines.some((line) => SCHEDULE.test(line) && line.split(/\s+/, 5).some((part) => /[*@]/.test(part))) && lines.every((line) => SCHEDULE.test(line) || /^\w+\s*=/.test(line));
// Apache's files, and what kubectl reads.
const isOther = (text) => /^[ \t]*<(?:VirtualHost|Directory|Location|IfModule|Proxy)\b/m.test(text) || (/^[ \t]*apiVersion[ \t]*:/m.test(text) && /^[ \t]*kind[ \t]*:/m.test(text));

const SETTING = /^(?:export\s+|set\s+|\/\/\S*)?["']?[A-Za-z_][\w.[\]-]*["']?\s*=(?!=)\s*\S?/;
const COMMENT = /^(?:#|;|\/\/(?!.*=))/;

/** Whether a text looks like settings: by how many of its lines say name = value. A # line in a text is a heading, not a comment. */
export function looksLikeSettings(text) {
  let [all, set, headings] = [0, 0, 0];
  for (const raw of text.slice(0, 100_000).split('\n')) {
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

const PRIVATE_KEY = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY/;
// A name that ends as that of a password or a key: DB_PASSWORD, apiKey, Access key.
const SECRET_NAME = /(?:password|passwd|passphrase|passcode|passord|(?:^|[^a-z])(?:pwd|pass|pw)|secret|token|api[ _.-]?key|(?:access|private|secret|signing|encryption|account|auth|master|license)[ _.-]?key(?:[ _.-]?id)?|key[_-]data)$/i;
// Such a name further on in a line (host=h db_password=x, <user password="x">), or with a blank after it (requirepass x).
const FURTHER = /(?:(?:^|[^a-z])(?:pass|pwd|pw)|password|passwd|passphrase|secret|token|api[_-]?key|(?:access|private|secret)[_-]?key)["']?(?:\s*=(?!=)\s*|:\s*(?=["']))["']?[^\s"'=]/i;
const SPACED = /^\s*(?:(?:requirepass|masterauth)\s+\S|(?:[Ss]et[Ee]nv|SETENV|ENV)\s+\S*(?:[Pp]ass(?:word|wd)|PASS(?:WORD|WD)|[Ss]ecret|SECRET|[Tt]oken|TOKEN|[Kk]ey|KEY)\s+\S|(?:\w*_(?:password|passwd|secret|token|key|PASSWORD|PASSWD|SECRET|TOKEN|KEY)|\w*[a-z](?:Password|Passwd|Secret|Token|Key))\s+\S+\s*$)/;
const PAIR = /\bkey\s*=\s*["'][^"']*(?:password|passwd|secret|token|key)["']\s+value\s*=\s*["'][^"']/i;
const ELEMENT = /<[\w.:-]*(?:password|passwd|passphrase|secret|token|api[_-]?key)>[^<\s]/i;
// A login: in an address, after -u, in a .netrc.
const LOGIN = /:\/\/[^\s/@:]{0,200}:[^\s/@]{1,200}@|(?:^|\s)(?:-u|--user)\s+["']?[\w.@-]{1,100}:[^\s/]|^\s*(?:machine\s+\S+\s+)?login\s+\S+\s+password\s+\S/;

/** Whether a line looks like a password or a key: such a name and a value that is one word, or a login. */
export function givesSecret(text) {
  return text.slice(0, 2_000_000).split('\n').some((raw) => {
    const line = raw.slice(0, 1000);
    if (FURTHER.test(line) || SPACED.test(line) || PAIR.test(line) || ELEMENT.test(line) || LOGIN.test(line)) return true;
    const at = line.search(/[:=]/);
    if (at < 1 || at > 100 || line.startsWith('==', at)) return false;
    const name = line.slice(0, at).replace(/^[\s>*#"'`-]+(?:\d+[.)]\s+)?|(?:\s*\([^()]*\))?[\s*"'`]+$|\s*\([^()]*\)$/g, '');
    const value = line.slice(at + 1).trim();
    return /^[\w .-]{1,60}$/.test(name) && SECRET_NAME.test(name) && value !== '' && !/^(?:#|""|''|null\b|~$)/.test(value);
  });
}

// A site's file has its address for a name, and some end as a document does: example.org.
const isSite = (plain, text) => /\.(?:org|in|pm|bb|dj)$/.test(plain) && (isServer(linesOf(text)) || /^\s*<VirtualHost\b/.test(text));

const isRealEnv = (base) => REAL_ENV.test(base) && !EXAMPLE.test(base);
const ENV = { why: 'it is a settings file', todo: 'make a new file, such as names.env, with NAME= lines without values, and import that' };
// Whether the dotenv reader takes the name for an example's (dotenv-import.js); .env.example copy it does not.
const readsAsExample = (base) => !/^\.env(?:\.|$)/.test(base) || /\.(?:example|sample|template|dist|defaults?)(?:\.|$)/.test(base);
const NOT_TEXT = { why: 'it is not UTF-8 text', todo: 'if it is text, save a copy as UTF-8, and use that' };
const KIND = 'it is a settings file, or a kind that is not read here';
const LOOKS = 'it looks like settings, or a line in it looks like a password or a key';
const byFormat = (id, seems = 'by its name it is') => {
  const { name } = INPUT_FORMATS.find((row) => row.id === id);
  return { why: `${seems} ${/^(?:[aeio]|n[gp]|http)/i.test(name) ? 'an' : 'a'} ${name}`, from: id };
};
// .in is the ending of many files (config.h.in): one with no line that only a requirements file has is judged by its text.
const isOwn = (row, text) => row.id !== 'pyrequirements' || /^\s*(?:-(?:r|c|e|-index-url|-extra-index-url)\b|[\w.-]+(?:\[[\w,. -]*\])?\s*(?:[=<>~!]=|[<>@]))/m.test(text);
// A format with a rule for the text is told by the text, when it wouldn't take any text of that ending.
const toldBy = (row, end) => (row.root && !row.root('The tide turns.', end) ? 'it looks like' : 'by its name it is');
const look = (text) => (looksLikeSettings(text) || givesSecret(text) || isOther(text) ? { why: LOOKS, ordinary: true } : undefined);

// A settings file's name, with something more after it: .htaccess.txt, database.yml.prod, secrets.v2.
const isSettingsName = (inner) => {
  const plain = plainName(inner);
  return REAL_ENV.test(plain) || SETTINGS_ENDS.has(endOf(plain)) || isUnread(plain) || Object.values(USUAL).some((names) => names.includes(plain));
};

/** A value as one word for a shell: as it is when plain, else in single quotes, where no sign means anything to it. */
export const shellWord = (value) => (/^[\w.@+/-][\w.@+/~-]*$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`);
/** A file's name as such a word: ./ before a dash, which begins an option. */
export const fileWord = (name) => shellWord(name.startsWith('-') ? `./${name}` : name);

/**
 * Why a file `name` with this `text` is not read, or undefined when it is: { why } in a few words, `from` the id of the format
 * that reads it when it is named, `ordinary` when it may be an ordinary text all the same, else `todo`, what to do. `rows`: the
 * formats read here.
 */
export function whyNotRead(name, text, rows = INPUT_FORMATS) {
  const row = formatOf(name, text);
  const base = baseOf(name);
  const plain = plainName(name);
  const end = endOf(plain);
  if (!row && AS_MARKDOWN.has(end)) return undefined;
  if (text.slice(0, 4).includes('\0') && (!row || row.read)) return NOT_TEXT;
  if (row && row.id !== 'text') {
    if (isOne(plain, UNREAD.filter((one) => one.endsWith('.csv')))) return { why: KIND, ordinary: true };
    if (!SETTINGS.has(row.id) && isSite(plain, text)) return { why: KIND, ordinary: true };
    if (rows.includes(row) || !SETTINGS.has(row.id)) return undefined;
    if (isRealEnv(base)) return ENV;
    return isOwn(row, text) ? byFormat(row.id, toldBy(row, end)) : look(text);
  }
  if (text.includes('\0')) return NOT_TEXT;
  if (!row && (TEXT_ENDS.has(end) || (TEXT_NAME.test(plain) && !SETTINGS_ENDS.has(end) && (!CODE.has(end) || LANGUAGE.has(end)) && !['json', 'xml'].includes(end)))) return looksLikeSettings(text) ? { why: LOOKS, ordinary: true } : undefined;
  if (!row && /^\uFEFF?\s*[[{]/.test(text) && isDoc(text)) return undefined;
  if (PRIVATE_KEY.test(text)) return { why: 'it holds a private key', todo: 'make a copy without the key, and use that' };
  if (row) {
    return isSettingsName(plain.replace(/\.txt$/, '')) && plain.endsWith('.txt') ? { why: KIND, ordinary: true } : look(text);
  }
  if (isRealEnv(base)) return ENV;
  const own = Object.keys(USUAL).find((id) => isOne(plain, USUAL[id]) || isOne(base, USUAL[id]));
  // The format of the file this is a copy of, as that file's name and this text tell it.
  const copied = end ? formatOf(`a.${end}`, text) : undefined;
  if (own === 'dotenv' && !readsAsExample(base)) return { ...byFormat(own), from: undefined, todo: 'give a copy a name that ends in .env, such as names.env, and import that' };
  if (own && !(copied && !SETTINGS.has(copied.id))) return byFormat(own);
  if (isUnread(plain)) return { why: KIND, ordinary: true };
  if (copied && !['json', 'xml'].includes(end)) return SETTINGS.has(copied.id) ? (isOwn(copied, text) ? byFormat(copied.id, toldBy(copied, end)) : look(text)) : copied.id === 'text' ? look(text) : isSite(plain, text) ? { why: KIND, ordinary: true } : undefined;
  if (SETTINGS_ENDS.has(end) || CODE.has(end) || isJson(text) || (end === 'xml' && /^\uFEFF?\s*</.test(text))) return { why: KIND, ordinary: true };
  if (end && isSettingsName(plain.slice(0, -end.length - 1))) return { why: KIND, ordinary: true };
  const lines = linesOf(text);
  const told = isDockerfile(lines) ? 'dockerfile' : isNginx(lines) ? 'nginx' : isCrontab(lines) ? 'crontab' : isTerraform(lines) ? 'terraform' : '';
  return told ? byFormat(told, 'it looks like') : isServer(lines) ? { why: LOOKS, ordinary: true } : look(text);
}
