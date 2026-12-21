# 0022 Refuse output when URL masking cannot finish

2026-12-19 · Accepted for activation in the URL masking redesign

```
input ──► complete scan and valid source map ──► existing return type
      └─► limit or untrustworthy boundary ────► throw MaskingRefused
```

`urlCredentials`, `hideShellSecrets`, `hideValueSecrets`, `urlPasswords` and
`hideUrlPassword` keep their success types (string, `{text, hidden}`, or span
array). On exhaustion of a masking work, size or depth budget they throw
`MaskingRefused extends Error` with code `masking_limit`. Malformed nesting
that prevents a reliable boundary, or an invalid source map, throws the same
error with code `masking_boundary`. Both use the fixed message
`URL masking could not finish`. Include no input, partial result or cause.
Internal helpers propagate refusal. Never retry with the legacy pass alone.

Importers discard the document and return `{doc: null, notices: [], failure:
{kind: 'usage', message}}`. Document redaction translates refusal to
`RedactRefused` with code `bad_argument`. The CLI exits 2 before writing
anything and MCP returns an invalid-parameters error without result data.
Existing import cuts and refusals still apply. This decision introduces
no runtime change until the respective callers and helpers switch together.
