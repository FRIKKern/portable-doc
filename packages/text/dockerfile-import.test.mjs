// SPDX-License-Identifier: Apache-2.0
// fromDockerfile reads a Dockerfile (dockerfile-import.js): stages, build args, environment and labels as tables,
// ports, volumes, workdir and user as lines, entrypoint, command and healthcheck as code; secret-named values
// hidden, RUN bodies never shown; { } < > kept as text; and hostile files cut by the import's work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { UNKNOWN, fromDockerfile } from './dockerfile-import.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `## ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'code' ? `\`${b.lang}\` ${b.value}` : words(b.content);

const FILE = `# syntax=docker/dockerfile:1
# escape=\\
ARG NODE=22
# Builds the app.
FROM --platform=linux/amd64 node:\${NODE} AS build
WORKDIR /src
# The token for the registry.
ENV API_TOKEN=abc123secret NPM_CONFIG_LOGLEVEL="warn quiet"
RUN npm ci && \\
  # a comment inside the run
  echo hidden-run-body
COPY . .
RUN <<EOF
ENV LEAK=from-heredoc
EOF

FROM node:22-slim
RUN cat <<<"word"
ENV PORT 8080
LABEL org.opencontainers.image.source="https://example.com/app" maintainer=team
EXPOSE 8080 9090/udp
VOLUME ["/data", "/logs"]
USER node
# Starts the server.
ENTRYPOINT ["node"]
CMD server.js --port=$PORT
HEALTHCHECK --interval=30s CMD curl -f http://localhost:8080/ || exit 1
FROBNICATE x
`;

test('a multi-stage Dockerfile imports to its stages, args, environment, labels, lines and code; secrets and RUN bodies stay out', () => {
  const { doc, notices } = fromDockerfile(FILE, undefined, { title: 'Dockerfile' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Dockerfile');
  assert.deepEqual(doc.blocks.map(short), [
    'Parser directives: syntax=docker/dockerfile:1, escape=\\',
    '## Stages',
    ['Stage | Base image | Platform | Steps | Note', 'build | node:${NODE} | linux/amd64 | 2 RUN, 1 COPY | Builds the app.', '1 | node:22-slim |  | 1 RUN | '],
    '## Build args',
    ['Name | Default | Note', 'NODE | 22 | '],
    '## Environment',
    ['Name | Value | Stage | Note', 'API_TOKEN | (set) | build | The token for the registry.', 'NPM_CONFIG_LOGLEVEL | warn quiet | build | The token for the registry.', 'PORT | 8080 | 1 | '],
    '## Labels',
    ['Name | Value | Note', 'org.opencontainers.image.source | [https://example.com/app](https://example.com/app) | ', 'maintainer | team | '],
    'Ports: 8080 (1), 9090/udp (1)',
    'Volumes: /data (1), /logs (1)',
    'Workdir: /src (build)',
    'User: node (1)',
    '## Entrypoint',
    'Starts the server.',
    'Stage 1:',
    '`json` ["node"]',
    '## Command',
    'Stage 1:',
    '`shell` server.js --port=$PORT',
    '## Healthcheck',
    'Stage 1:',
    '`shell` --interval=30s CMD curl -f http://localhost:8080/ || exit 1',
  ]);
  const all = JSON.stringify(doc);
  for (const gone of ['abc123secret', 'hidden-run-body', 'npm ci', 'LEAK', 'a comment inside']) assert.ok(!all.includes(gone), gone);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[UNKNOWN, 28]]);
  // *.Dockerfile is taken by its ending; a file named Dockerfile by --from dockerfile, titled by its name.
  assert.equal(formatOf('deploy/api.Dockerfile', '')?.id, 'dockerfile');
  assert.equal(fileRow('dockerfile').read('FROM x', { name: 'deploy/Dockerfile' }).doc.title, 'Dockerfile');
});

test('a backtick escape joins lines, and { } < > in names, values and notes stay text', () => {
  const { doc } = fromDockerfile('# escape=`\nFROM <img>:{tag} AS "<s>"\n# Use <script>alert(1)</script> {{ x }}\nENV A="<b>{v}</b>" `\n  B=c\\d\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.slice(1).map(short), [
    '## Stages',
    ['Stage | Base image | Platform | Steps | Note', '<s> | <img>:{tag} |  |  | '],
    '## Environment',
    ['Name | Value | Stage | Note', 'A | <b>{v}</b> | <s> | Use <script>alert(1)</script> {{ x }}', 'B | c\\d | <s> | Use <script>alert(1)</script> {{ x }}'],
  ]);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', `"type":"${b.type}"`].includes(n), n);
});

test('100,000 instructions, a 5 MB RUN continued 50,000 times and 20,000 stages end with the budget notice, each under 1 s', () => {
  const CASES = {
    instructions: Array.from({ length: 100_000 }, (_, i) => `ENV V${i}=x`).join('\n'),
    run: `FROM a\nRUN ${Array.from({ length: 50_000 }, () => 'x'.repeat(100)).join(' \\\n')}\nENV AFTER=1\n`,
    stages: Array.from({ length: 20_000 }, (_, i) => `FROM base${i} AS s${i}`).join('\n'),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromDockerfile(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this Dockerfile was not read: the import's work budget ran out.", name);
    // Under the default budget each is read to its end, still under 1 s.
    underBudget(1000, () => fromDockerfile(text));
  }
});
