import { defineConfig } from 'vite-plus'

export default defineConfig({
  // Single source of truth for formatting style. Vite+ merges this root config into every
  // workspace config, so `packages/openapi-to-trpc` and `test` inherit these options and only
  // declare what is specific to them.
  //
  // `fmt.ignorePatterns` is inherited too, so keep every pattern here specific enough that it
  // matches nothing inside a workspace (a broad root-relative pattern such as `packages/**`
  // makes the workspaces' own `vp check` exclude every file). The golden copy in `test/` is
  // generator output, formatted by openapi-to-trpc itself.
  fmt: {
    printWidth: 100,
    singleQuote: true,
    semi: false,
    sortPackageJson: true,
    sortImports: {},
    ignorePatterns: ['test/expected/**'],
  },
})
