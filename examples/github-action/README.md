# GitHub workflow example

[portable-doc.yml](portable-doc.yml) checks a repo's docs on every pull request that touches
`docs/`. Copy it to `.github/workflows/portable-doc.yml` in your repo, and list
`@portable-doc/cli` in your repo's `devDependencies` with a committed lockfile. The workflow
installs it with `npm ci`, then runs two steps:

```console
$ npx --no portable-doc check docs/ --github
$ npx --no portable-doc format --check docs/
```

`--no` makes npx run the installed CLI and fail if it is missing, rather than download a package
named `portable-doc` from the registry.

`check` runs validate, lint and links `--check` with one exit code, and `--github` shows each
problem on its file in the pull request. On GitHub, `--github` also appends a job summary to
the file `GITHUB_STEP_SUMMARY` names: passed or failed, a count per check and the first 50
problems with their file and line, so a failed run's page says why. `format --check` names each
file that is not laid out. Either step failing fails the pull request; `npx --no portable-doc format --write docs/`
fixes the layout.

Docs in another folder: change `docs/` in both steps and in the `paths` filter.

Other CI: `check --junit -o check.xml` writes JUnit XML for the test tab of Jenkins, GitLab or
Azure DevOps, and `check --gitlab -o gl-code-quality.json` writes the Code Quality report a GitLab
merge request shows; the exit code is the same, so the step still fails on a problem.

To leave a lint rule out, skip lint in `check` and run lint as its own step with `--ignore`:

```yaml
      - name: Check the docs
        run: npx --no portable-doc check docs/ --github --skip lint
      - name: Lint the docs
        run: npx --no portable-doc lint docs/ --ignore bare-url
```

[scripts/example-github-action.test.mjs](../../scripts/example-github-action.test.mjs) checks
each command and flag in the workflow is one the CLI has, that the CLI is installed before it
runs, and runs them over a sample folder.
