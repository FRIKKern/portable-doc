# GitHub workflow example

[portable-doc.yml](portable-doc.yml) checks a repo's docs on every pull request that touches
`docs/`. Copy it to `.github/workflows/portable-doc.yml` in your repo. It runs two steps:

```console
$ npx portable-doc check docs/ --github
$ npx portable-doc format --check docs/
```

`check` runs validate, lint and links `--check` with one exit code, and `--github` shows each
problem on its file in the pull request. `format --check` names each file that is not laid
out. Either step failing fails the pull request; `npx portable-doc format --write docs/` fixes
the layout.

Docs in another folder: change `docs/` in both steps and in the `paths` filter.

To leave a lint rule out, skip lint in `check` and run lint as its own step with `--ignore`:

```yaml
      - name: Check the docs
        run: npx portable-doc check docs/ --github --skip lint
      - name: Lint the docs
        run: npx portable-doc lint docs/ --ignore bare-url
```

[scripts/example-github-action.test.mjs](../../scripts/example-github-action.test.mjs) checks
each command and flag in the workflow is one the CLI has, and runs them over a sample folder.
