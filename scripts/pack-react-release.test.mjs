import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { ALPHA_VERSION, validatePackedManifest } from './pack-react-release.mjs'
import { releaseFixture } from './lib/synthetic-release.mjs'

const root = resolve(import.meta.dirname, '..')
const manifest = JSON.parse(readFileSync(resolve(root, 'packages/react/package.json'), 'utf8'))
const files = [
  'LICENSE',
  'README.md',
  'SOURCE.json',
  'dist/embed.cjs',
  'dist/embed.mjs',
  'dist/embed.d.cts',
  'dist/embed.d.ts',
  'dist/field-blocks.cjs',
  'dist/field-blocks.mjs',
  'dist/field-blocks.d.cts',
  'dist/field-blocks.d.ts',
  'dist/index.cjs',
  'dist/index.cjs.map',
  'dist/index.d.cts',
  'dist/index.d.ts',
  'dist/index.mjs',
  'dist/index.mjs.map',
  'dist/next-starter.css',
  'dist/paper-surface.css',
  'package.json',
]

test('release pack verifier accepts the intended dependency-free public candidate', () => {
  assert.deepEqual(validatePackedManifest(manifest, files), [])
})

test('React release fails if the archive lacks a file listed by npm pack', (t) => {
  const missing = 'dist/embed.mjs'
  const { tmp, run } = releaseFixture(t, 'react', manifest, files, missing)
  const out = resolve(tmp, 'out')
  const result = run(out)
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /tarball files differ from npm pack.*dist\/embed\.mjs/s)
  assert.deepEqual(readdirSync(out), [])
})

test('React release refuses changed archive bytes with the same size and files', (t) => {
  const { tmp, run, tamper } = releaseFixture(t, 'react', manifest, files)
  tamper()
  const out = resolve(tmp, 'out')
  const result = run(out)
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /tarball SHA-512 differs from npm pack integrity/)
  assert.deepEqual(readdirSync(out), [])
})

test('React release accepts an output under the configured temporary directory alias', (t) => {
  const { tmp, run } = releaseFixture(t, 'react', manifest, files)
  const temp = resolve(tmp, 'temp')
  const alias = resolve(tmp, 'temp-alias')
  mkdirSync(temp)
  symlinkSync(temp, alias, 'junction')
  const result = run(resolve(alias, 'out'), { TMPDIR: alias })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  const out = resolve(temp, 'out')
  const tarball = `portable-doc-react-${manifest.version}.tgz`
  assert.deepEqual(readdirSync(out).sort(), ['SHA256SUMS', tarball, 'provenance.json'])
  const provenance = JSON.parse(readFileSync(resolve(out, 'provenance.json'), 'utf8'))
  assert.equal(provenance.package.version, manifest.version)
  assert.equal(provenance.artifact.filename, tarball)
  assert.equal(readFileSync(resolve(out, 'SHA256SUMS'), 'utf8'), `${provenance.artifact.sha256}  ${tarball}\n`)
})

test('React release refuses a symlinked output parent before writing files', (t) => {
  const { tmp, run } = releaseFixture(t, 'react', manifest, files)
  const outside = resolve(tmp, 'outside')
  const temp = resolve(tmp, 'temp')
  const tempAlias = resolve(tmp, 'temp-alias')
  const alias = resolve(temp, 'alias')
  mkdirSync(outside)
  mkdirSync(temp)
  symlinkSync(temp, tempAlias, 'junction')
  symlinkSync(outside, alias, 'junction')
  const result = run(resolve(tempAlias, 'alias', 'out'), { TMPDIR: tempAlias })
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.ok(result.stderr.includes(`refusing symlinked output path ${alias}\n`), result.stderr)
  assert.deepEqual(readdirSync(outside), [])
})

test('release pack verifier rejects a missing export, leaked source and unsafe release metadata', () => {
  const failures = validatePackedManifest(
    {
      ...manifest,
      version: '0.0.0',
      private: true,
      publishConfig: { access: 'restricted' },
      exports: { '.': './dist/missing.mjs' },
    },
    [...files, 'src/PortableDoc.tsx'],
  )
  assert(failures.some((failure) => failure.includes('differs from source')))
  assert(failures.some((failure) => failure.includes('must be an alpha prerelease')))
  assert(failures.some((failure) => failure.includes('must not set private')))
  assert(failures.some((failure) => failure.includes('must be public')))
  assert(failures.some((failure) => failure.includes('dist/missing.mjs')))
  assert(failures.some((failure) => failure.includes('leaks src/PortableDoc.tsx')))
})

test('release candidate version is an alpha prerelease that every workspace dependent pins', () => {
  assert.match(manifest.version, ALPHA_VERSION)
  for (const name of ['0.1.0', '0.1.0-beta.1', '0.1.0-alpha', 'v0.1.0-alpha.2', '0.1.0-alpha.2+build']) {
    assert.doesNotMatch(name, ALPHA_VERSION)
    const failures = validatePackedManifest({ ...manifest, version: name }, files)
    assert(failures.some((failure) => failure.includes('must be an alpha prerelease')), name)
  }
  for (const dependent of ['cli', 'mcp']) {
    const pkg = JSON.parse(readFileSync(resolve(root, `packages/${dependent}/package.json`), 'utf8'))
    assert.equal(pkg.dependencies['@portable-doc/react'], manifest.version, `packages/${dependent}`)
  }
})

test('release workflow defaults to dry-run and protects manual publishing', () => {
  const workflow = readFileSync(resolve(root, '.github/workflows/portable-doc-react-release.yml'), 'utf8')
  assert.match(workflow, /workflow_dispatch:/)
  assert.match(workflow, /permissions:\n  contents: read/)
  assert.match(workflow, /publish:[\s\S]*type: boolean[\s\S]*default: false/)
  assert.match(workflow, /if: inputs\.publish && github\.ref == 'refs\/heads\/main'/)
  assert.match(workflow, /environment: portable-doc-react-release/)
  assert.match(workflow, /PORTABLE_DOC_REACT_PUBLISH_ENABLED/)
  assert.match(workflow, /approved_sha256/)
  assert.match(workflow, /id-token: write/)
  assert.match(workflow, /npm publish "\$tarball" --access public --tag alpha --dry-run/)
  assert.match(workflow, /npm publish "\$tarball" --access public --tag alpha --provenance/)
  assert.match(workflow, /test "\$PUBLISH_ENABLED" = true/)
  assert.match(workflow, /test "\$\(cut -d ' ' -f 1 SHA256SUMS\)" = "\$APPROVED_SHA256"/)
  assert.match(workflow, /provenance\.json"\)\.source\.commit'\)" = "\$GITHUB_SHA"/)
  assert.doesNotMatch(workflow, /NODE_AUTH_TOKEN|NPM_TOKEN/)
  assert.match(workflow, /SHA256SUMS/)
  assert.match(workflow, /provenance\.json/)
  assert.match(workflow, /actions\/upload-artifact@v4/)
})

test('release workflow reads the version from package.json instead of hardcoding it', () => {
  const workflow = readFileSync(resolve(root, '.github/workflows/portable-doc-react-release.yml'), 'utf8')
  assert.doesNotMatch(workflow, /[0-9]+\.[0-9]+\.[0-9]+-alpha\.[0-9]+/, 'workflow hardcodes a release version')
  assert.match(workflow, /version="\$\(node -p 'require\("\.\/packages\/react\/package\.json"\)\.version'\)"/)
  assert.match(workflow, /version: \$\{\{ steps\.verify\.outputs\.version \}\}/)
  assert.match(workflow, /PACKED_VERSION: \$\{\{ needs\.pack\.outputs\.version \}\}/)
  const [pack, publish] = workflow.split(/^  publish:$/m)
  assert.ok(publish, 'workflow has a publish job')
  for (const [job, version] of [[pack, 'version'], [publish, 'PACKED_VERSION']]) {
    assert.ok(job.includes(`tarball="portable-doc-react-\${${version}}.tgz"`), version)
    assert.ok(job.includes(`provenance.json").package.version')" = "$${version}"`), version)
    assert.ok(job.includes(`provenance.json").artifact.filename')" = "$tarball"`), version)
    assert.ok(job.includes(`test "$(cut -d ' ' -f 3 SHA256SUMS)" = "$tarball"`), version)
    assert.ok(job.includes('sha256sum --check SHA256SUMS'), version)
  }
})
