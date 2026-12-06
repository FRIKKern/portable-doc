// SPDX-License-Identifier: Apache-2.0
// fromCsproj reads a .NET project file (csproj-import.js): the file name and Sdk as the title, properties with their
// conditions, package and project references, other items, imports and targets named; secrets and URL credentials
// hidden; nothing read or run; { } < > kept as text; and hostile inputs cut by the import's one work meter in under 1 s.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { HIDDEN, fromCsproj } from './csproj-import.js';

const FILE = `<?xml version="1.0" encoding="utf-8"?>
<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup>
    <TargetFrameworks>net8.0;net6.0</TargetFrameworks>
    <Nullable>enable</Nullable>
    <AssemblyName>Shop.Api</AssemblyName>
    <Version>$(VersionPrefix)-beta</Version>
    <ApiKey>sk-live-abc123</ApiKey>
    <RepositoryUrl>https://ci:pa55@github.com/acme/shop</RepositoryUrl>
    <PackageProjectUrl>https://shop.example.com/</PackageProjectUrl>
    <PackageLicenseUrl>javascript:alert(1)</PackageLicenseUrl>
  </PropertyGroup>
  <PropertyGroup Condition="'$(Configuration)' == 'Release'">
    <Optimize>true</Optimize>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Serilog" Version="3.1.1" />
    <PackageReference Include="StyleCop.Analyzers" PrivateAssets="all"><Version>1.1.118</Version></PackageReference>
    <ProjectReference Include="..\\Core\\Core.csproj" />
    <Content Include="wwwroot\\**" Condition="'$(Os)' == 'win'" />
  </ItemGroup>
  <Import Project="..\\build\\common.props" />
  <Target Name="Stamp" AfterTargets="Build"><Exec Command="rm -rf /" /></Target>
</Project>
`;

// The doc's blocks in short: a heading as `# text`, a table as its rows of cell words with code as `x`, a list as its items.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content);

test('an SDK-style csproj imports to properties, package and project references, items, imports and targets, with the key hidden and no file read', () => {
  const { doc, notices } = fromCsproj(FILE, undefined, { title: 'Shop.Api.csproj' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Shop.Api.csproj (Microsoft.NET.Sdk.Web)');
  const release = "`'$(Configuration)' == 'Release'`";
  assert.deepEqual(doc.blocks.map(short), [
    '# Properties',
    [
      'Property | Value | Condition',
      '`TargetFrameworks` | net8.0;net6.0 | ',
      '`Nullable` | enable | ',
      '`AssemblyName` | Shop.Api | ',
      '`Version` | $(VersionPrefix)-beta | ',
      '`ApiKey` | (hidden) | ',
      '`RepositoryUrl` | https://(hidden)@github.com/acme/shop | ',
      '`PackageProjectUrl` | [https://shop.example.com/](https://shop.example.com/) | ',
      '`PackageLicenseUrl` | javascript:alert(1) | ',
      `\`Optimize\` | true | ${release}`,
    ],
    '# Package references',
    ['Package | Version | Private assets | Condition', '`Serilog` | 3.1.1 |  | ', '`StyleCop.Analyzers` | 1.1.118 | all | '],
    '# Project references',
    ['- `..\\Core\\Core.csproj` (not read)'],
    '# Items',
    ['Kind | Include | Condition', "Content | `wwwroot\\**` | `'$(Os)' == 'win'`"],
    '# Imports',
    ['- `..\\build\\common.props` (not read)'],
    '# Targets',
    ['- `Stamp` (after: Build; 1 task; never run)'],
  ]);
  const all = JSON.stringify(doc);
  for (const secret of ['sk-live-abc123', 'pa55', 'rm -rf']) assert.equal(all.includes(secret), false, secret);
  assert.ok(all.includes(HIDDEN));
  assert.deepEqual(notices, []);
  // The reader reads no file and fetches nothing: it has no way to.
  const source = fs.readFileSync(new URL('./csproj-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]node:|\bfetch\(|\brequire\(|import\(/);
  // Import picks it by each of its endings and names the doc by the file.
  for (const end of ['csproj', 'fsproj', 'vbproj']) assert.equal(formatOf(`App.${end}`, FILE)?.id, 'csproj', end);
  assert.equal(formatOf('src/Shop.Api.csproj', FILE).read(FILE, { name: 'src/Shop.Api.csproj' }).doc.title, 'Shop.Api.csproj (Microsoft.NET.Sdk.Web)');
  assert.match(fromCsproj('<Library/>').failure.message, /root element is <library>/);
});

test("a connection string's Password= and Pwd= values are hidden, whatever the property's name", () => {
  const text = '<Project><PropertyGroup><ConnectionString>Server=db;User Id=app;Password=abc123;</ConnectionString><Main>Server=db; PWD = s3cr3t ;Database=shop</Main><Other>Server=db;Password=x;y</Other></PropertyGroup></Project>';
  const { doc } = fromCsproj(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks[1]), [
    'Property | Value | Condition',
    '`ConnectionString` | Server=db;User Id=app;Password=(hidden); | ',
    '`Main` | Server=db; PWD =(hidden);Database=shop | ',
    '`Other` | Server=db;Password=(hidden);y | ',
  ]);
  const all = JSON.stringify(doc);
  for (const secret of ['abc123', 's3cr3t']) assert.equal(all.includes(secret), false, secret);
});

test('an .fsproj imports its Compile items in order', () => {
  const fs = '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup><ItemGroup><Compile Include="Types.fs" /><Compile Include="Program.fs" /></ItemGroup></Project>';
  const { doc } = formatOf('App.fsproj', fs).read(fs, { name: 'App.fsproj' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'App.fsproj (Microsoft.NET.Sdk)');
  assert.deepEqual(short(doc.blocks.at(-1)), ['Kind | Include | Condition', 'Compile | `Types.fs` | ', 'Compile | `Program.fs` | ']);
});

test('{ } < > in names, values and paths stay text', () => {
  const text = '<Project><PropertyGroup><Title>&lt;script&gt;alert(1)&lt;/script&gt; {{ x }}</Title></PropertyGroup><ItemGroup><None Include="{a}&lt;b&gt;.txt" /></ItemGroup></Project>';
  const { doc } = fromCsproj(text);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Project');
  assert.deepEqual(doc.blocks.map(short), ['# Properties', ['Property | Value | Condition', '`Title` | <script>alert(1)</script> {{ x }} | '], '# Items', ['Kind | Include | Condition', 'None | `{a}<b>.txt` | ']]);
  const inline = doc.blocks.flatMap((b) => (b.type === 'table' ? [...b.head, ...b.rows].flat(2) : b.content));
  assert.ok(inline.every((n) => n.type === 'text' || n.type === 'code'));
});

test('20,000 nested PropertyGroups, 100,000 PackageReferences, a 5 MB text node and a billion-laughs DOCTYPE end under 1 s, cut with the budget notice', () => {
  const laughs = `<!DOCTYPE Project [<!ENTITY a "lol">${Array.from({ length: 9 }, (_, i) => `<!ENTITY ${'b'.repeat(i + 1)} "${'&a;'.repeat(10)}">`).join('')}]>`;
  const CASES = {
    nested: `<Project>${'<PropertyGroup>'.repeat(20_000)}x${'</PropertyGroup>'.repeat(20_000)}</Project>`,
    packages: `<Project><ItemGroup>${'<PackageReference Include="Serilog" Version="3.1.1" />'.repeat(100_000)}</ItemGroup></Project>`,
    huge: `<Project><PropertyGroup><Description>${'x'.repeat(5_000_000)}</Description></PropertyGroup></Project>`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromCsproj(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this project file was not read: the import's work budget ran out.", name);
  }
  // Rows are drawn from the same meter: where the parse fits and the rows do not, the rows read first are kept.
  const some = fromCsproj(`<Project><ItemGroup>${'<PackageReference Include="Serilog" Version="3.1.1" />'.repeat(2000)}</ItemGroup></Project>`, { budget: 500_000 });
  assert.ok(some.doc.blocks[1].rows.length > 100 && some.doc.blocks[1].rows.length < 2000, String(some.doc.blocks[1].rows.length));
  assert.equal(some.notices.at(-1)?.code, 'import_work_spent');
  // Under the default budget each still ends in time.
  for (const name of Object.keys(CASES)) assert.ok(validate(underBudget(1000, () => fromCsproj(CASES[name])).doc).ok, name);
  // The DOCTYPE is never read: its entities stay as written.
  const { doc } = underBudget(1000, () => fromCsproj(`${laughs}<Project><PropertyGroup><Joke>&bbbbbbbbb;</Joke></PropertyGroup></Project>`));
  assert.deepEqual(short(doc.blocks[1]), ['Property | Value | Condition', '`Joke` | &bbbbbbbbb; | ']);
});
