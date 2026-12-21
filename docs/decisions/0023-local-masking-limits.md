# 0023 Keep legacy masks when an optional reader reaches its limit

Date: 2026-12-20 · Status: accepted · Clarifies [0022](0022-url-masking-refusal.md)

```
Required scan exceeds a global budget ──► refuse the document
Required scan succeeds
  ├─ optional reader succeeds ──────────► legacy masks ∪ new masks
  └─ local limit or uncertain parse ────► legacy masks only for that input
```

## Decision

**Global limits still require refusal.** When the required masking pass
exceeds a document size, depth or work budget, it throws `MaskingRefused`
with code `masking_limit`. The caller follows 0022 and publishes no partial
result. Existing import cuts and standalone helper limits still apply.

**Local limits discard only the optional reader’s additions.** A reader
is additive when the legacy pass can produce a complete result on its own.
This applies to extra masks for URLs, Markdown destinations, JSON strings
and shell arguments, including systemd commands. If the reader exhausts
its own size, depth or work budget, discard every proposed mask from that
invocation, even those found before the limit. Keep the legacy output and
counts for that input. Other values remain eligible.

An ambiguous or unparsed construct grants no new mask and never causes a
refusal by itself. An invalid source map needed for the required result
still triggers `masking_boundary` under 0022. A caller must never catch a
global refusal and retry with weaker protection.

## Why

For each occurrence, the hidden source positions are the union of the legacy
positions and the new ones. Each addition stays inside one parsed token.
An empty set of additions therefore preserves every legacy mask.

During the redesign, a 2 MB Postman saved response or JSON nested 33 levels
deep could cause the importer to discard the entire collection
([#3690](https://github.com/FRIKKern/portable-doc/pull/3690)). A systemd
value over 2,000,000 characters could also cause the importer to discard
the entire unit, even when the value was ineligible for extra masks
([#3693](https://github.com/FRIKKern/portable-doc/pull/3693)). The earlier
importers handled all three cases.

Postman keeps its existing 4 KB example cut when the JSON reader stops.
The same large string passed to document redaction can still exceed the
redactor’s global limit.
