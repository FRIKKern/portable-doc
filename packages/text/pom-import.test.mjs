// SPDX-License-Identifier: Apache-2.0
// fromPom reads a Maven pom.xml (pom-import.js): name and coordinates as the title, the description, facts,
// properties, dependencies by scope, dependency management, plugins, repositories, modules and profiles;
// secrets and URL credentials hidden; nothing read or run; { } < > kept as text; and hostile inputs cut by the
// import's one work meter in under 1 s.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { fromPom } from './pom-import.js';

const dep = (g, a, v, more = '') => `<dependency><groupId>${g}</groupId><artifactId>${a}</artifactId>${v ? `<version>${v}</version>` : ''}${more}</dependency>`;
const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent><groupId>com.acme</groupId><artifactId>acme-parent</artifactId><version>7</version><relativePath>../parent/pom.xml</relativePath></parent>
  <artifactId>shop-api</artifactId>
  <version>1.2.0-SNAPSHOT</version>
  <packaging>war</packaging>
  <name>Shop API</name>
  <description>The shop's   REST API.</description>
  <url>https://shop.example.com/</url>
  <licenses><license><name>Apache-2.0</name></license></licenses>
  <modules><module>core</module><module>../evil</module></modules>
  <properties>
    <maven.compiler.release>21</maven.compiler.release>
    <spring.version>6.1.5</spring.version>
    <sonar.token>sq-abc123</sonar.token>
  </properties>
  <dependencyManagement><dependencies>${dep('org.springframework', 'spring-framework-bom', '${spring.version}', '<type>pom</type><scope>import</scope>')}</dependencies></dependencyManagement>
  <dependencies>
    ${dep('org.junit.jupiter', 'junit-jupiter', '5.10.2', '<scope>test</scope>')}
    ${dep('org.springframework', 'spring-web', '', '<exclusions><exclusion><groupId>commons-logging</groupId><artifactId>commons-logging</artifactId></exclusion></exclusions>')}
    ${dep('jakarta.servlet', 'jakarta.servlet-api', '6.0.0', '<scope>provided</scope><optional>true</optional>')}
  </dependencies>
  <build><plugins>
    <plugin><artifactId>maven-surefire-plugin</artifactId><version>3.2.5</version></plugin>
    <plugin><groupId>org.jacoco</groupId><artifactId>jacoco-maven-plugin</artifactId><executions><execution><id>report</id><phase>verify</phase><goals><goal>report</goal></goals></execution></executions></plugin>
  </plugins></build>
  <repositories><repository><id>internal</id><url>https://ci:pa55@repo.example.com/maven</url></repository></repositories>
  <profiles><profile><id>release</id></profile></profiles>
</project>
`;

// The doc's blocks in short: a heading as `# text`, a table as its rows of cell words with code as `x`, a list as its items.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content);

test('a pom imports to facts, properties, dependencies by scope, management, plugins, repositories, modules and profiles, with secrets hidden and no module read', () => {
  const { doc, notices } = fromPom(FILE);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Shop API (com.acme:shop-api:1.2.0-SNAPSHOT)');
  assert.deepEqual(doc.blocks.map(short), [
    "The shop's REST API.",
    ['Fact | Value', 'Packaging | war', 'Parent | `com.acme:acme-parent:7` (not read)', 'URL | [https://shop.example.com/](https://shop.example.com/)', 'Licenses | Apache-2.0', 'Java release | 21'],
    '# Properties',
    ['Property | Value', '`maven.compiler.release` | 21', '`spring.version` | 6.1.5', '`sonar.token` | (hidden)'],
    '# Dependencies',
    '## compile',
    ['Dependency | Version | Optional | Exclusions', '`org.springframework:spring-web` |  |  | `commons-logging:commons-logging`'],
    '## provided',
    ['Dependency | Version | Optional | Exclusions', '`jakarta.servlet:jakarta.servlet-api` | 6.0.0 | yes | '],
    '## test',
    ['Dependency | Version | Optional | Exclusions', '`org.junit.jupiter:junit-jupiter` | 5.10.2 |  | '],
    '# Dependency management',
    ['Dependency | Version | Scope', '`org.springframework:spring-framework-bom:pom` | ${spring.version} | import'],
    '# Build plugins',
    ['Plugin | Version | Executions', '`org.apache.maven.plugins:maven-surefire-plugin` | 3.2.5 | ', '`org.jacoco:jacoco-maven-plugin` |  | report at verify: report'],
    '# Repositories',
    ['Id | URL', '`internal` | https://(hidden)@repo.example.com/maven'],
    '# Modules',
    ['- `core` (not read)', '- `../evil` (not read)'],
    '# Profiles',
    ['- `release`'],
  ]);
  const all = JSON.stringify(doc);
  for (const secret of ['sq-abc123', 'pa55']) assert.equal(all.includes(secret), false, secret);
  assert.deepEqual(notices, []);
  // The reader reads no file and fetches nothing: it has no way to.
  const source = fs.readFileSync(new URL('./pom-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]node:|\bfetch\(|\brequire\(|import\(|XMLHttpRequest/);
  // Import picks it by .pom and by --from pom; a pom.xml stays with the rows .xml goes to.
  assert.equal(formatOf('shop-api-1.2.0.pom', FILE)?.id, 'pom');
  assert.equal(fileRow('pom').read(FILE).doc.title, 'Shop API (com.acme:shop-api:1.2.0-SNAPSHOT)');
  assert.notEqual(formatOf('pom.xml', FILE)?.id, 'pom');
  assert.match(fromPom('<settings/>').failure.message, /root element is <settings>/);
});

test('{ } < > in names, values and coordinates stay text, and a javascript: URL is no link', () => {
  const text = `<project><artifactId>{a}&lt;b&gt;</artifactId><name>&lt;script&gt;alert(1)&lt;/script&gt; {{ x }}</name><url>javascript:alert(1)</url><dependencies>${dep('{g}', '&lt;i&gt;', '1')}</dependencies></project>`;
  const { doc } = fromPom(text);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, '<script>alert(1)</script> {{ x }} ({a}<b>)');
  assert.deepEqual(doc.blocks.map(short), [
    ['Fact | Value', 'Packaging | jar', 'URL | javascript:alert(1)'],
    '# Dependencies',
    '## compile',
    ['Dependency | Version | Optional | Exclusions', '`{g}:<i>` | 1 |  | '],
  ]);
  const inline = doc.blocks.flatMap((b) => (b.type === 'table' ? [...b.head, ...b.rows].flat(2) : b.content));
  assert.ok(inline.every((n) => n.type === 'text' || n.type === 'code'));
});

test('20,000 nested elements, 100,000 dependencies, a 5 MB text node and a billion-laughs DOCTYPE end under 1 s, cut with the budget notice', () => {
  const laughs = `<!DOCTYPE project [<!ENTITY a "lol">${Array.from({ length: 9 }, (_, i) => `<!ENTITY ${'b'.repeat(i + 1)} "${'&a;'.repeat(10)}">`).join('')}]>`;
  const CASES = {
    nested: `<project>${'<properties>'.repeat(20_000)}x${'</properties>'.repeat(20_000)}</project>`,
    dependencies: `<project><dependencies>${dep('org.slf4j', 'slf4j-api', '2.0.13').repeat(100_000)}</dependencies></project>`,
    huge: `<project><description>${'x'.repeat(5_000_000)}</description></project>`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPom(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this pom.xml was not read: the import's work budget ran out.", name);
  }
  // Under the default budget each still ends in time.
  for (const name of Object.keys(CASES)) assert.ok(validate(underBudget(1000, () => fromPom(CASES[name])).doc).ok, name);
  // The DOCTYPE is never read: its entities stay as written.
  const { doc } = underBudget(1000, () => fromPom(`${laughs}<project><properties><joke>&bbbbbbbbb;</joke></properties></project>`));
  assert.deepEqual(short(doc.blocks[2]), ['Property | Value', '`joke` | &bbbbbbbbb;']);
});
