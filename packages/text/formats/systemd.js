// SPDX-License-Identifier: Apache-2.0
// A systemd unit file (.service, .timer, .socket or .path). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { hidesKeys } from '../hides-keys.js';
import { UNIT_ROOT, fromSystemd } from '../systemd-import.js';

export const format = {
  order: 266,
  id: 'systemd',
  name: 'systemd unit file',
  ends: ['service', 'timer', 'socket', 'path'],
  root: (text) => UNIT_ROOT.test(text),
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromSystemd(text, limits, { name })),
  help: `A systemd unit file (.service, .timer, .socket or .path, with a [Unit], [Service], [Timer], [Socket], [Path] or
[Install] line) imports as a service reference doc titled by the unit name and its Description: a heading and a
table of key, value and note per section, the # comments right above a key as its note. [Unit] Documentation
addresses are links. [Service] gives its facts (Type, User, WorkingDirectory, Restart, RestartSec first), the Exec
lines as code, Environment as a table, each EnvironmentFile named (never read) and the hardening keys (Protect,
Private, Restrict, NoNewPrivileges, CapabilityBoundingSet) as their own table. [Timer] writes OnCalendar and the
On...Sec spans in words beside the value as written. Passwords, tokens and keys show as (hidden) where a name, an
address or their shape tells them, also in a command, with one notice counting the values. Nothing is started or
read.`,
  sample: '[Unit]\nDescription=Nightly backup\nAfter=network-online.target\n\n[Service]\nType=oneshot\n# Runs as its own user.\nUser=backup\nExecStart=/usr/bin/backup --all\nProtectSystem=strict\n\n[Install]\nWantedBy=multi-user.target\n',
};
