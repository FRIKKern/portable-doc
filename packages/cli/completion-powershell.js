// SPDX-License-Identifier: Apache-2.0
// The PowerShell completion script: one Register-ArgumentCompleter -Native block holding the same
// lists the bash, zsh and fish scripts hold. Returning nothing lets PowerShell complete file paths.

// A PowerShell single-quoted string: each quote is doubled, the curly ones too (PowerShell reads them as quotes).
export const psText = (text) => `'${String(text).replace(/['‘’‚‛]/g, '$&$&')}'`;
const psList = (words) => `@(${words.map(psText).join(', ')})`;
const psTable = (entries, value) => entries.map(([key, v]) => `    ${psText(key)} = ${value(v)}`).join('\n');

/** The script for `list` ({ name, summary, options }) and `values` (as completionValues gives). */
export const powershell = (list, values) => `# portable-doc completion for PowerShell: add this line to $PROFILE
#   portable-doc completion powershell | Out-String | Invoke-Expression
Register-ArgumentCompleter -Native -CommandName portable-doc -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $summaries = @{
${psTable(list.map((c) => [c.name, c.summary]), psText)}
  }
  $options = @{
${psTable(list.map((c) => [c.name, [...c.options, '--help']]), psList)}
  }
  $flagValues = @{
${psTable(list.flatMap((c) => Object.entries(values.flags[c.name] ?? {}).map(([flag, words]) => [`${c.name} ${flag}`, words])), psList)}
  }
  $argValues = @{
${psTable(list.filter((c) => Object.hasOwn(values.args, c.name)).map((c) => [c.name, values.args[c.name]]), psList)}
  }
  $names = ${psList([...list.map((c) => c.name), 'help', '--help', '--version'])}
  $types = ${psList(values.types)}
  # The words before the one being completed.
  $done = @($commandAst.CommandElements | Where-Object { $_.Extent.EndOffset -lt $cursorPosition } | ForEach-Object { $_.Extent.Text })
  if ($done.Count -eq 0) { return }
  $cmd = if ($done.Count -gt 1) { $done[1] } else { '' }
  $key = "$cmd $($done[-1])"
  $words = if ($done.Count -eq 1) { $names }
    elseif ($flagValues.ContainsKey($key)) { $flagValues[$key] }
    elseif ($done[-1] -eq '--type') { $types }
    elseif ($wordToComplete.StartsWith('-')) { if ($options.ContainsKey($cmd)) { $options[$cmd] } else { @('--help') } }
    elseif ($done.Count -eq 2 -and $argValues.ContainsKey($cmd)) { $argValues[$cmd] }
    else { return }
  foreach ($word in $words) {
    if (-not $word.StartsWith($wordToComplete, [System.StringComparison]::Ordinal)) { continue }
    $tip = if ($done.Count -eq 1) { $summaries[$word] }
    if (-not $tip) { $tip = $word }
    $kind = if ($word.StartsWith('-')) { 'ParameterName' } else { 'ParameterValue' }
    [System.Management.Automation.CompletionResult]::new($word, $word, $kind, $tip)
  }
}
`;
