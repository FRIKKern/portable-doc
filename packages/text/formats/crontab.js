// SPDX-License-Identifier: Apache-2.0
// A crontab file, read as text: no job is run or scheduled and no command is executed. No other format ends in .crontab or .cron, so it needs no root rule. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromCrontab } from '../crontab-import.js';
import { hidesKeys } from '../hides-keys.js';

// A /etc/crontab or cron.d file says so in its header line: "# m h dom mon dow user command".
const SYSTEM_HEADER = /^#.*\buser\s+command\b/im;

export const format = {
  order: 485,
  id: 'crontab',
  name: 'crontab',
  ends: ['crontab', 'cron'],
  browser: true,
  read: hidesKeys((text, { name, limits, system } = {}) => fromCrontab(text, limits, { title: stem(name), system: system ?? SYSTEM_HEADER.test(typeof text === 'string' ? text.slice(0, 4096) : '') })),
  help: `A crontab file (.crontab or .cron; convert --from crontab) imports as a schedule doc, to review what runs when: an
Environment table of its NAME=value lines and a Jobs table of each job's schedule as written and in plain words
("every 15 minutes", "at 02:30 on Monday to Friday", "at reboot"), its command as code (cut at 200 characters) and
the # lines right above it as its description. Lists, ranges, steps, month and day names and the @ shorthands are
read; a field out of range is flagged with a notice. A /etc/crontab or cron.d file, whose header names a user
column, gets a User column. Passwords, tokens and keys show as (hidden) where a name, an address or their shape
tells them, also in a command. Nothing is run or scheduled.`,
  sample: '# m h dom mon dow command\nMAILTO=ops@example.com\n\n# Nightly backup.\n30 2 * * 1-5 /usr/local/bin/backup --all\n*/15 * * * * /usr/bin/check-queue\n@reboot /usr/bin/start-agent\n',
};
