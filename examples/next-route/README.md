# Next.js route example

One URL per doc, a page for people and Markdown for agents. The App Router route handler
[`app/docs/[slug]/route.mjs`](app/docs/[slug]/route.mjs) answers `GET /docs/<slug>` from
`docs/<slug>.json`:

```
curl localhost:3000/docs/guide                            # HTML, headings with anchor ids
curl localhost:3000/docs/guide?format=md                  # Markdown with front matter
curl -H 'Accept: text/markdown' localhost:3000/docs/guide # the same, by Accept
curl localhost:3000/docs/guide?format=text                # plain text
```

Each answer has its content type, `Vary: Accept` and an `ETag` (`If-None-Match` gets 304). A slug
with anything but letters, digits, `-` and `_` gets 404, as does one with no doc; a doc that fails
`validate` gets 500 naming its error code.

The handler uses only the web `Request` and `Response`, so it needs no Next-specific code and runs
in a plain test: [scripts/example-next-route.test.mjs](../../scripts/example-next-route.test.mjs)
calls it as Next does. `npm install && npm run dev` here serves the two docs in `docs/`.
