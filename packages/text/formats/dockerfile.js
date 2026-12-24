// SPDX-License-Identifier: Apache-2.0
// A Dockerfile. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromDockerfile } from '../dockerfile-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 264,
  id: 'dockerfile',
  name: 'Dockerfile',
  ends: ['dockerfile'],
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromDockerfile(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined })),
  help: `A Dockerfile (*.Dockerfile, or a file named Dockerfile with --from dockerfile) imports as an image reference doc
titled by its file name: a Stages table (stage, base image, platform, RUN/COPY/ADD counts), Build args,
Environment and Labels tables (a value whose name says it is a password, token or key shown as "(set)"), Ports,
Volumes, Workdir and User lines, and the Entrypoint, Command and Healthcheck as code. # comments right above an
instruction are its note. Passwords and keys in an address, a command or a note show as (hidden). Nothing is run,
expanded or pulled.`,
  sample: '# syntax=docker/dockerfile:1\n# Build the app.\nFROM node:22 AS build\nARG NODE_ENV=production\nRUN npm ci\n\nFROM node:22-slim\nENV PORT=8080\nEXPOSE 8080\nCMD ["node", "server.js"]\n',
};
