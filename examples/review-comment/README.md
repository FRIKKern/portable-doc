# Review comment example

One Markdown comment for a docs pull request, instead of JSON diffs. Give it the docs folder as
it was and as it is:

```sh
npm start -- base/docs/ docs/
```

Each `.json` doc in either folder is compared with `portable-doc diff --markdown`. A changed doc
gets a heading and its change list; a doc only on one side says `added` or `removed`; an
unchanged doc is left out. The comment ends with the count, such as `2 docs changed`, or says
`No doc changed.`

In a pull request workflow, after `actions/checkout` with `fetch-depth: 0`:

```yaml
      - name: Comment the doc changes
        run: |
          git worktree add base "origin/$GITHUB_BASE_REF"
          node examples/review-comment/src/comment.mjs base/docs/ docs/ > comment.md
          gh pr comment "$PR" --body-file comment.md
        env:
          GH_TOKEN: ${{ github.token }}
          PR: ${{ github.event.pull_request.number }}
```

The script is [`src/comment.mjs`](src/comment.mjs): `commentFor(baseDir, headDir)` builds the
comment and only reads the two folders.
[scripts/example-review-comment.test.mjs](../../scripts/example-review-comment.test.mjs) runs it.
