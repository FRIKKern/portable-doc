# 0025 An import reads a text of any size

Date: 2026-12-23 · Status: accepted · Clarifies [0023](0023-local-masking-limits.md)

```
text of an import ──► the scan for passwords in addresses (any size)
                 ├──► names, values, commands and key shapes (any size)
                 └──► the reader of whole addresses
                        ├─ within its work ──► adds its masks
                        └─ past its work ────► adds none, and the import goes on
```

## Decision

**An import is not refused for its size.** The reader of whole addresses in
`url-mask-readers.js` is the only step with a budget. It is additive in the
sense of 0023: the scan for passwords runs before it and is complete on its
own. So in an import, a text past the budget keeps every mask of the other
steps. `secret-text.js` reads each address to its last `@` and each name and
value too, in linear time and with no limit.

**Five are outside this.** The imports of `.http` files, Postman, Insomnia, Bruno
and HAR have rules and limits of their own (`hides-keys.js`).

**Redaction still refuses.** `portable-doc redact`, `hideUrlPassword` and
`urlPasswords` follow [0022](0022-url-masking-refusal.md) as before. What
they return may be published as it is, without a person reading it first.

## Why

A note of 700 lines with links, or one value of 2 MB, stopped the import of
the whole file. The rest of the file was fine, and the user got nothing.
