// SPDX-License-Identifier: Apache-2.0
// A .NET project file (.csproj, .fsproj, .vbproj), read as text: dotnet never runs and no import, project or package is read. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCsproj } from '../csproj-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 268,
  id: 'csproj',
  name: '.NET project file',
  ends: ['csproj', 'fsproj', 'vbproj'],
  // Its own endings are always a project file's: one whose root is not <Project> fails with its reason.
  root: (text, end) => ['csproj', 'fsproj', 'vbproj'].includes(end),
  text: true,
  browser: true,
  read: hidesKeys((text, { name, limits } = {}) => fromCsproj(text, limits, { title: typeof name === 'string' ? name.replace(/^.*[/\\]/, '') : undefined })),
  help: `A .NET project file (.csproj, .fsproj, .vbproj) imports as a project reference doc titled by its file name and
Sdk, read as text: dotnet and MSBuild never run, no import, project or package is read or fetched, and $(Properties)
stay as written. Every PropertyGroup property as a table of property, value and condition (a conditional group's
Condition kept); package references as a table of package, version, private assets and condition; project
references as a list of paths, never read; other items (Compile, Content, None, EmbeddedResource) by kind; imports
and targets named, never run. A value whose name holds key, token, secret or password, or ends in pwd or pass, and any user or password in a
URL, show as (hidden). The DOCTYPE is never read and no entity it declares is expanded.`,
  sample: '<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <TargetFramework>net8.0</TargetFramework>\n    <OutputType>Exe</OutputType>\n  </PropertyGroup>\n  <ItemGroup>\n    <PackageReference Include="Serilog" Version="3.1.1" />\n    <ProjectReference Include="..\\Core\\Core.csproj" />\n  </ItemGroup>\n</Project>\n',
};
