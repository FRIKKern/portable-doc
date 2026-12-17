import { copyFile } from 'node:fs/promises'
import { defineConfig } from 'tsup'
// @ts-expect-error: a plain ES module with no types; the build only calls it.
import { readBlockSchema } from '../validate/spec-schema.js'

// validate's schema (#block-schema), read from the spec when the build runs: core and its packs
// merged (packages/validate/spec-schema.js), so the bundle holds the same schema validate does.
const blockSchema = {
  name: 'block-schema',
  setup(build: { onResolve: Function; onLoad: Function }) {
    build.onResolve({ filter: /^#block-schema$/ }, () => ({ path: 'block-schema', namespace: 'block-schema' }))
    build.onLoad({ filter: /.*/, namespace: 'block-schema' }, () => ({ contents: JSON.stringify(readBlockSchema()), loader: 'json' }))
  },
}

export default defineConfig({
  entry: ['src/index.ts', 'src/field-blocks.ts', 'src/embed.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: false,
  treeshake: true,
  target: 'es2022',
  outDir: 'dist',
  external: ['react', 'react/jsx-runtime'],
  esbuildPlugins: [blockSchema],
  outExtension({ format }) {
    return { js: format === 'cjs' ? '.cjs' : '.mjs' }
  },
  async onSuccess() {
    await copyFile('paper-surface.css', 'dist/paper-surface.css')
    await copyFile('next-starter.css', 'dist/next-starter.css')
  },
})
