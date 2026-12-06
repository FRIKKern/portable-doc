// SPDX-License-Identifier: Apache-2.0
// fromPom reads a Maven pom.xml (pom-import.js): facts, properties, a table per dependency scope, dependency
// management, plugins, repositories with their password hidden, modules never read; a DOCTYPE entity never
// expanded; { } < > kept as text; and hostile files cut by the import's work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { fromPom } from './pom-import.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content);

const POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent><groupId>com.acme</groupId><artifactId>acme-parent</artifactId><version>7</version></parent>
  <artifactId>lights</artifactId><version>\${revision}</version><packaging>jar</packaging><name>Lights</name>
  <description>Turns the
    lights on.</description>
  <url>https://acme.example/lights</url>
  <licenses><license><name>Apache-2.0</name></license></licenses>
  <properties><revision>1.2.0</revision><maven.compiler.release>21</maven.compiler.release><sonar.apiToken>s3cretToken</sonar.apiToken></properties>
  <modules><module>core</module><module>../outside</module></modules>
  <dependencies>
    <dependency><groupId>com.google.guava</groupId><artifactId>guava</artifactId><version>33.0.0-jre</version>
      <exclusions><exclusion><groupId>com.google.code.findbugs</groupId><artifactId>jsr305</artifactId></exclusion></exclusions>
    </dependency>
    <dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><scope>test</scope></dependency>
    <dependency><groupId>jakarta.servlet</groupId><artifactId>jakarta.servlet-api</artifactId><version>6.0.0</version><scope>provided</scope><optional>true</optional></dependency>
  </dependencies>
  <dependencyManagement><dependencies>
    <dependency><groupId>org.junit</groupId><artifactId>junit-bom</artifactId><version>5.10.2</version><type>pom</type><scope>import</scope></dependency>
  </dependencies></dependencyManagement>
  <repositories><repository><id>private</id><url>https://deploy:hunter2@repo.acme.example/maven</url></repository></repositories>
  <build><plugins>
    <plugin><artifactId>maven-surefire-plugin</artifactId><version>3.2.5</version></plugin>
    <plugin><groupId>org.jacoco</groupId><artifactId>jacoco-maven-plugin</artifactId><version>0.8.11</version>
      <executions><execution><id>prepare</id><goals><goal>prepare-agent</goal><goal>report</goal></goals></execution></executions>
    </plugin>
  </plugins></build>
  <profiles><profile><id>release</id></profile></profiles>
</project>
`;

test('a pom.xml imports to facts, properties, a table per scope, management, plugins and lists; the password and token are hidden and no module is read', () => {
  const { doc, notices } = fromPom(POM);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Lights (com.acme:lights:${revision})');
  assert.deepEqual(doc.blocks.map(short), [
    'Turns the lights on.',
    ['Field | Value', 'packaging | jar', 'parent | `com.acme:acme-parent:7`', 'url | [https://acme.example/lights](https://acme.example/lights)', 'licenses | Apache-2.0', 'Java release | `21`'],
    '## Properties',
    ['Property | Value', '`revision` | 1.2.0', '`maven.compiler.release` | 21', '`sonar.apiToken` | (hidden)'],
    '## Dependencies',
    '### Scope compile',
    ['Dependency | Version | Optional | Exclusions', '`com.google.guava:guava` | `33.0.0-jre` |  | com.google.code.findbugs:jsr305'],
    '### Scope provided',
    ['Dependency | Version | Optional | Exclusions', '`jakarta.servlet:jakarta.servlet-api` | `6.0.0` | yes | '],
    '### Scope test',
    ['Dependency | Version | Optional | Exclusions', '`org.junit.jupiter:junit-jupiter` |  |  | '],
    '## Dependency management',
    ['Dependency | Version | Scope', '`org.junit:junit-bom` | `5.10.2` | import'],
    '## Build plugins',
    ['Plugin | Version | Executions', '`org.apache.maven.plugins:maven-surefire-plugin` | `3.2.5` | ', '`org.jacoco:jacoco-maven-plugin` | `0.8.11` | prepare: prepare-agent, report'],
    '## Repositories',
    ['Repository | URL', '`private` | https://(hidden)@repo.acme.example/maven'],
    '## Modules',
    ['`core`', '`../outside`'],
    '## Profiles',
    ['`release`'],
  ]);
  assert.ok(!/hunter2|s3cretToken/.test(JSON.stringify(doc)));
  assert.deepEqual(notices, []);
  // *.pom is taken by its ending; a file named pom.xml by --from pom.
  assert.equal(formatOf('lib/lights-1.2.0.pom', '')?.id, 'pom');
  assert.equal(fileRow('pom').read(POM, { name: 'lights/pom.xml' }).doc.title, 'Lights (com.acme:lights:${revision})');
  assert.equal(fileRow('pom').read('<project><modelVersion>4.0.0</modelVersion></project>', { name: 'lights/pom.xml' }).doc.title, 'pom');
  assert.match(fromPom('<settings/>').failure.message, /not a Maven pom\.xml: its root element is <settings>/);
});

test('a DOCTYPE is never read: a declared entity stays as written', () => {
  const lol = `<?xml version="1.0"?>
<!DOCTYPE project [
  <!ENTITY lol "lol">
  <!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">
  <!ENTITY lol9 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">
  <!ENTITY ext SYSTEM "file:///etc/passwd">
]>
<project><artifactId>a</artifactId><description>&lol9; &ext; &amp; &lt;</description></project>`;
  const { doc } = underBudget(1000, () => fromPom(lol));
  assert.ok(validate(doc).ok);
  assert.equal(short(doc.blocks[0]), '&lol9; &ext; & <');
});

test('{ } < > in names, values and words stay text', () => {
  const { doc } = fromPom('<project><artifactId>{x}</artifactId><description>Use &lt;script&gt;alert(1)&lt;/script&gt; {{ x }}</description><properties><p>&lt;b&gt;{v}&lt;/b&gt;</p></properties></project>');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), ['Use <script>alert(1)</script> {{ x }}', '## Properties', ['Property | Value', '`p` | <b>{v}</b>']]);
  assert.equal(doc.title, '{x}');
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', '"type":"code"', `"type":"${b.type}"`].includes(n), n);
});

test('20,000 nested elements, 100,000 dependencies and a 5 MB text node end with the budget notice, each under 1 s', () => {
  const CASES = {
    nested: `<project>${'<a>'.repeat(20_000)}x${'</a>'.repeat(20_000)}</project>`,
    dependencies: `<project><dependencies>${'<dependency><groupId>g</groupId><artifactId>a</artifactId><version>1</version></dependency>'.repeat(100_000)}</dependencies></project>`,
    text: `<project><description>${'x'.repeat(5_000_000)}</description></project>`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPom(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this pom.xml was not read: the import's work budget ran out.", name);
    // Under the default budget too, each ends under 1 s with the notice.
    assert.equal(underBudget(1000, () => fromPom(text)).notices.at(-1)?.code, 'import_work_spent', name);
  }
});
