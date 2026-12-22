// SPDX-License-Identifier: Apache-2.0
// A Maven pom.xml, read as text: Maven never runs and no parent, module or repository is read. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { hidesKeys } from '../hides-keys.js';
import { fromPom } from '../pom-import.js';

export const format = {
  order: 269,
  id: 'pom',
  name: 'Maven pom.xml',
  ends: ['pom'],
  // .xml is shared with feeds, Confluence and DocBook, so a pom.xml comes in by --from pom; its own ending
  // is always a pom's: one whose root is not <project> fails with its reason.
  root: (text, end) => end === 'pom',
  text: true,
  browser: true,
  read: hidesKeys((text, { limits } = {}) => fromPom(text, limits)),
  help: `A Maven pom.xml (by --from pom, or .pom) imports as a project reference doc titled by its name and
groupId:artifactId:version, read as text: Maven never runs, no parent, module or repository is read or fetched,
and \${properties} stay as written. The description is the intro; a facts table of packaging, parent, URL, licenses
and Java release; properties as a table; dependencies as one table per scope (coordinates, version, optional,
exclusions); dependency management, build plugins with their executions and repositories as tables; modules as a
list of paths, never read; profiles by id. A value whose name holds key, token, secret or password, or ends in pwd or pass, and any user or
password in a URL, show as (hidden). The DOCTYPE is never read and no entity it declares is expanded.`,
  sample: '<project>\n  <groupId>com.example</groupId>\n  <artifactId>shop</artifactId>\n  <version>1.0.0</version>\n  <name>Shop</name>\n  <dependencies>\n    <dependency><groupId>org.slf4j</groupId><artifactId>slf4j-api</artifactId><version>2.0.13</version></dependency>\n    <dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><version>5.10.2</version><scope>test</scope></dependency>\n  </dependencies>\n</project>\n',
};
