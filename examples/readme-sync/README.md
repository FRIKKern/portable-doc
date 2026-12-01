<!-- Generated from docs/readme.json by `npm run readme`: edit that file, not this one. -->

# README sync example

Keep a repo's README as a PortableDoc. GitHub shows `README.md`, so it is written from `docs/readme.json` and checked in CI, never copied by hand.

```sh
npm run readme             # docs/readme.json -> README.md
npm run readme -- --check  # exit 1 naming the first stale line
```

## In CI

Add the check as a step after install, so a change to the doc without the README fails:

```yaml
- run: npm run readme -- --check
```

## How it works

The script is [src/readme.mjs](./src/readme.mjs): `sync(doc, current)` returns the README text, whether `current` is stale and the first line that differs. The text is a comment line, then `toMarkdown(doc)` with front matter and heading anchors off.

This README is itself written that way, and [scripts/example-readme-sync.test.mjs](../../scripts/example-readme-sync.test.mjs) fails when it is stale.
