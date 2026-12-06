// SPDX-License-Identifier: Apache-2.0
// A Maven pom.xml, read as text and never built. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromPom } from '../pom-import.js';

export const format = {
  order: 268,
  id: 'pom',
  name: 'Maven pom.xml',
  ends: ['pom'],
  // No other format ends in .pom; a file named pom.xml comes by --from pom, as a .xml is shared.
  root: (text, end) => end === 'pom',
  browser: true,
  read: (text, { name, limits } = {}) => fromPom(text, limits, { title: stem(name) }),
  help: `A Maven pom.xml (*.pom, or a file named pom.xml with --from pom) imports as a project reference doc: its name
and groupId:artifactId:version as the title, the description first, then a facts table (packaging, parent, url,
licenses, Java release); Properties as a table, \${…} kept as written; Dependencies as one table per scope (compile,
provided, runtime, test, …) of coordinates as code, version, optional and exclusions; Dependency management and
Build plugins (with their executions' ids and goals) as tables; Repositories as id and url; Modules and Profiles as
lists. A URL's credentials and a property whose name holds KEY, TOKEN, SECRET or PASSWORD show as (hidden). The
DOCTYPE is never read and only the five XML entities are decoded. Maven never runs; no module, parent or
repository is read or fetched.`,
  sample:
    '<project>\n  <groupId>com.acme</groupId>\n  <artifactId>lights</artifactId>\n  <version>1.2.0</version>\n  <name>Lights</name>\n  <description>Turns the lights on.</description>\n  <properties><maven.compiler.release>21</maven.compiler.release></properties>\n  <dependencies>\n    <dependency><groupId>com.google.guava</groupId><artifactId>guava</artifactId><version>33.0.0-jre</version></dependency>\n    <dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><version>5.10.2</version><scope>test</scope></dependency>\n  </dependencies>\n</project>\n',
};
