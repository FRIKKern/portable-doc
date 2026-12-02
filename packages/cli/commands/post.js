// SPDX-License-Identifier: Apache-2.0
// `portable-doc post <file> --to slack|discord`: the doc as chat messages, printed, or posted in
// order to a channel's webhook. The webhook address is a secret: it is never printed.

import { toChatMessages } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { UsageError, errorLine, load, moreLine, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { section } from './render.js';

export const order = 3.3;
export const synopsis = '<file> --to <slack or discord>';
export const summary = 'print a doc as Slack or Discord messages, or post them to a channel webhook';
export const usage = `Usage: portable-doc post <file> --to slack|discord [--webhook <url>] [--section name]

The doc as chat messages, as toChatMessages writes them: Slack mrkdwn or Discord Markdown,
split between blocks under each platform's limit (4000, 2000). With no webhook it posts nothing
and prints the messages, a "--- n/total ---" line between each two.
  --to slack|discord  the platform
  --webhook <url>     post the messages one by one, in order, to this https webhook; else to
                      PORTABLE_DOC_WEBHOOK when it is set. The address is never printed.
                      A 429 is waited out (its Retry-After, at most 60 s) and retried once.
  --section <name>    only the top-level heading with that id, slug or anchor, and its blocks
Exit: 0 printed or posted, 1 invalid doc or a post that failed (naming the message),
2 usage error, unreadable file, bad JSON or no such section.`;

export const flags = { '--to': 'to=', '--webhook': 'webhook=', '--section': 'section=' };
const PLATFORMS = ['slack', 'discord'];
const MAX_WAIT = 60;

const sleepFor = (ms) => new Promise((done) => setTimeout(done, ms));
const drain = async (res) => {
  try {
    await res.text();
  } catch {}
};
// Retry-After in whole or decimal seconds; 1 s when it is missing or not a number.
const waitOf = (res) => {
  const s = Number(res.headers?.get?.('retry-after'));
  return Math.min(Number.isFinite(s) && s >= 0 ? s : 1, MAX_WAIT) * 1000;
};

/** Post `messages` in order: null when every one went, else { at, why } for the first that failed. */
export async function postAll(messages, { url, to, fetch, sleep = sleepFor }) {
  for (const [i, text] of messages.entries()) {
    const send = () => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(to === 'slack' ? { text } : { content: text }) });
    let res;
    try {
      res = await send();
      if (res.status === 429) {
        await drain(res);
        await sleep(waitOf(res));
        res = await send();
      }
    } catch (error) {
      // A network error's text is the engine's; the address is cut out in case it names it.
      return { at: i + 1, why: String(error?.cause?.message ?? error?.message ?? error).split(url).join('<webhook>') };
    }
    await drain(res);
    if (!res.ok) return { at: i + 1, why: `HTTP ${res.status}${res.status === 429 ? ', rate limited again after one retry' : ''}` };
  }
  return null;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1 || files[0] === '-') throw new UsageError('post takes one doc file');
  if (!PLATFORMS.includes(opts.to)) throw new UsageError(opts.to === undefined ? 'post needs --to slack or --to discord' : `--to takes slack or discord, not ${shown(opts.to)}`);
  const env = io.env ?? process.env;
  const url = opts.webhook ?? (env.PORTABLE_DOC_WEBHOOK || undefined);
  if (url !== undefined) {
    let address = null;
    try {
      address = new URL(url);
    } catch {}
    const from = opts.webhook === undefined ? 'PORTABLE_DOC_WEBHOOK' : '--webhook';
    if (address?.protocol !== 'https:') throw new UsageError(`${from} must be an https address`);
  }
  const input = await load(files[0], io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const result = validate(input.doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    return io.stderr(`${input.name}: not posted, the doc is invalid\n`), 1;
  }
  let doc = input.doc;
  if (opts.section !== undefined) {
    const cut = section(doc, opts.section);
    if (cut.missing) return io.stderr(`${input.name}: ${cut.missing}\n`), 2;
    doc = cut.doc;
  }
  const messages = toChatMessages(doc, { flavor: opts.to });
  if (!messages.length) return io.stderr(`${input.name}: nothing to post, the doc has no text\n`), 0;
  const total = messages.length;
  if (url === undefined) return io.stdout(messages.map((m, i) => (i ? `--- ${i + 1}/${total} ---\n${m}\n` : `${m}\n`)).join('')), 0;
  const failed = await postAll(messages, { url, to: opts.to, fetch: io.fetch ?? globalThis.fetch, sleep: io.sleep });
  if (failed) return io.stderr(`${input.name}: message ${failed.at} of ${total} not posted: ${shown(failed.why)}; ${failed.at - 1} posted before it\n`), 1;
  io.stderr(`${input.name}: posted ${total} ${total === 1 ? 'message' : 'messages'} to ${opts.to}\n`);
  return 0;
}

export const readme = `## Post

\`\`\`console
$ npx portable-doc post notes.json --to discord
**Release 2.4**

Faster imports and a new tree command.
--- 2/2 ---
...
$ PORTABLE_DOC_WEBHOOK=https://... npx portable-doc post notes.json --to discord
notes.json: posted 2 messages to discord
\`\`\`

Writes the doc as chat messages, as \`toChatMessages\` does: \`--to slack\`
gives Slack mrkdwn, \`--to discord\` Discord Markdown, split between blocks under
each platform's limit (4000 and 2000), never inside a code fence. With no
webhook it is a dry run: the messages are printed, a \`--- n/total ---\` line
between each two. \`--webhook <url>\`, or the \`PORTABLE_DOC_WEBHOOK\`
environment variable when the flag is not given, posts them one by one, in
order, as JSON (\`{ text }\` for Slack, \`{ content }\` for Discord); the
address must be https and is never printed, so a release job can keep it in a
secret. A 429 is waited out for its \`Retry-After\` (at most 60 seconds) and
the message sent once more; any other failure stops the run with exit 1,
naming the message that did not go and how many went before it.
\`--section install\` posts only that top-level section, found as \`render
--section\` finds it. An invalid doc posts nothing and exits 1.`;
