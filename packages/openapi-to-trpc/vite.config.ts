import { defineConfig } from 'vite-plus'

// The parser is called in one module. Every other layer names the types of the tree it is handed
// (`import type`), so the options the parser is given, and what a file that does not parse comes
// back as, are decided once.
const PARSER_IMPORT = {
  name: 'oxc-parser',
  allowTypeImports: true,
  message:
    'the parser is called in src/helper/syntax.ts only: import the types, and its functions from there',
}

// A file is read and written through the `FileSystem` service, in one module.
const FILE_IMPORTS = [
  { name: 'node:fs', message: 'file I/O belongs in src/file, through the FileSystem service' },
  {
    name: 'node:fs/promises',
    message: 'file I/O belongs in src/file, through the FileSystem service',
  },
]

// oxlint-disable-next-line import/no-default-export -- Vite resolves the config through its default export
export default defineConfig({
  pack: {
    entry: {
      cli: './src/index.ts',
      index: './src/config/index.ts',
    },
    dts: true,
    // tsdown defaults to `.mjs` / `.d.mts` for node; `bin` and `exports` point at `.js` / `.d.ts`.
    outExtensions: () => ({ js: '.js', dts: '.d.ts' }),
  },
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    // The CLI and core suites load the OpenAPI parser, the TypeSpec compiler and oxc-parser and
    // write real files; under a fully parallel run the 5s default is contention, not a hung test.
    testTimeout: 30_000,
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.d.ts', '**/node_modules/**', '**/dist/**'],
      reporter: ['text', 'text-summary'],
    },
  },
  lint: {
    ignorePatterns: ['**/dist/**'],
    // Node-only package: declaring the runtime is what lets rules that resolve globals
    // (`no-undef`, `unicorn/prefer-global-this`) tell `process` apart from a typo.
    env: { node: true, es2024: true },
    // Setting `plugins` replaces oxlint's default list — restate the defaults, then add
    // import / promise / node, and jest for the tests: its rules read `describe` / `it` /
    // `expect` by name, which is how the tests call them through `vite-plus/test`, and it has
    // rules the vitest plugin has no counterpart of (`no-restricted-matchers`, `no-export`).
    plugins: ['typescript', 'unicorn', 'oxc', 'import', 'promise', 'node', 'jsdoc', 'jest'],
    // The repository conventions a glob cannot express (Effect program shape, function
    // declarations, predicate naming); see lint/custom.js.
    jsPlugins: ['./lint/custom.js'],
    options: {
      typeAware: true,
      typeCheck: true,
      // A rule that stops firing must have its `oxlint-disable` comment deleted with it,
      // otherwise the suppression silently outlives its reason.
      reportUnusedDisableDirectives: 'deny',
      // Nothing here is configured as a warning; this keeps a rule that defaults to
      // `warn` from slipping through `vp check` unnoticed.
      denyWarnings: true,
    },
    categories: {
      correctness: 'error',
      suspicious: 'error',
      perf: 'error',
    },
    // Strict by design: exceptions live next to the code as `oxlint-disable-next-line` with a
    // reason, never as `'off'` here. The list mirrors nakita628/hono-takibi, nakita628/takibi-hono
    // and nakita628/wakusei; rules in the correctness / suspicious / perf categories are already
    // errors via `categories` above and are not restated.
    rules: {
      // The tests (jest plugin). Codegen tests own a byte-for-byte contract: equality is strict,
      // a primitive is compared with toBe, and nothing is a snapshot — the expected text is in
      // the test, where a reviewer reads it. A test runs, is named once, and asserts
      // unconditionally.
      'jest/valid-expect': ['error', { maxArgs: 2 }],
      'jest/no-identical-title': 'error',
      'jest/no-disabled-tests': 'error',
      'jest/no-focused-tests': 'error',
      'jest/no-duplicate-hooks': 'error',
      'jest/no-test-return-statement': 'error',
      // A hook that sets up a directory or a server asserts that it did.
      'jest/no-standalone-expect': [
        'error',
        { additionalTestBlockFunctions: ['beforeAll', 'beforeEach', 'afterAll', 'afterEach'] },
      ],
      'jest/no-done-callback': 'error',
      'jest/no-export': 'error',
      'jest/no-alias-methods': 'error',
      'jest/prefer-to-be': 'error',
      'jest/prefer-strict-equal': 'error',
      'jest/prefer-to-have-length': 'error',
      'jest/prefer-equality-matcher': 'error',
      'jest/prefer-comparison-matcher': 'error',
      'jest/prefer-todo': 'error',
      'jest/no-restricted-matchers': [
        'error',
        {
          toMatchSnapshot: 'Write the expected value out with toBe / toStrictEqual.',
          toMatchInlineSnapshot: 'Write the expected value out with toBe / toStrictEqual.',
          toThrowErrorMatchingSnapshot: 'Name the error the call throws.',
          toThrowErrorMatchingInlineSnapshot: 'Name the error the call throws.',
          toEqual: 'Use toStrictEqual: toEqual passes on undefined properties and other classes.',
          // A matcher that checks part of a value lets a regression in the rest of it pass. The
          // rule matches the start of the chain, so `expect(x).not.toMatch()` is `not.toMatch`:
          // each matcher is restricted behind every modifier too.
          ...Object.fromEntries(
            Object.entries({
              toContain: 'Compare the whole value with toBe / toStrictEqual.',
              toContainEqual: 'Compare the whole value with toStrictEqual.',
              toMatch: 'Compare the whole string with toBe.',
              toMatchObject: 'Compare the whole object with toStrictEqual.',
              toHaveProperty: 'Compare the whole object with toStrictEqual.',
              toBeDefined: 'Compare with the value itself.',
              toBeTruthy: 'Compare with the value itself.',
              toBeFalsy: 'Compare with the value itself.',
            }).flatMap(([matcher, message]) =>
              ['', 'not.', 'resolves.', 'rejects.', 'resolves.not.', 'rejects.not.'].map(
                (modifier) => [`${modifier}${matcher}`, message],
              ),
            ),
          ),
        },
      ],
      'custom/effect-gen-return': 'error',
      'custom/no-effect-fn': 'error',
      'custom/no-effect-flatmap': 'error',
      'custom/no-effect-run': 'error',
      'custom/effect-promise-import': 'error',
      'custom/no-effect-context': 'error',
      'custom/function-declaration': 'error',
      // Purpose: keep a short step where it is used. A private function whose body is three
      //          lines or fewer and that is named in one place gives the reader a jump and
      //          nothing else, whether it is one expression or a statement and a return. What a
      //          comment above it said is said above the expression. A type guard narrows only as
      //          a function, and an Effect program is a named function by `effect-gen-return`.
      // NG:      function localRouterName(router: string) { return `${router}Router` }
      //          const local = localRouterName(router)
      // NG:      /** Whether a file of the router directory can be a router file. */
      //          function isRouterFileName(entry: string) { return entry.endsWith('.ts') }
      //          entries.filter(isRouterFileName)
      // OK:      const local = `${router}Router`
      // OK:      // No declaration file and no test is a router file.
      //          entries.filter((entry) => entry.endsWith('.ts'))
      // OK:      function isPath(key: string): key is `/${string}` { return key.startsWith('/') }
      // OK:      function load(path: string) { return Effect.gen(function* () { ... }) }
      'custom/no-single-use-wrapper': 'error',
      // Purpose: keep a type that is one short line where it is used, as `no-single-use-wrapper`
      //          keeps an expression. A private alias named in one place gives the reader a
      //          jump and nothing else, with or without a comment above it.
      // NG:      type Edit = { readonly start: number; readonly end: number }
      //          function apply(edits: readonly Edit[]) { ... }
      // OK:      function apply(edits: readonly { readonly start: number; readonly end: number }[]) { ... }
      'custom/no-single-use-type': 'error',
      // Purpose: keep a short value where it is used, as `no-single-use-wrapper` keeps a step. A
      //          private constant of three lines or fewer that is named in one place gives the
      //          reader a jump and nothing else; what its comment said goes above the expression.
      //          A number keeps its name: a bare one says nothing (`no-magic-numbers`).
      // NG:      const METHODS = ['get', 'put', 'post', 'delete', 'patch']
      //          METHODS.flatMap((method) => ...)
      // OK:      ['get', 'put', 'post', 'delete', 'patch'].flatMap((method) => ...)
      'custom/no-single-use-constant': 'error',
      // Purpose: keep a value a value. A private function that takes nothing returns the same
      //          thing every time it is called: it is a const, or the expression where it is used.
      //          An Effect program is a named function by `effect-gen-return`.
      // NG:      function makeSplitFilter() { return Schema.makeFilter(...) }
      //          Schema.Struct(fields).check(makeSplitFilter())
      // OK:      const splitFilter = Schema.makeFilter(...)
      'custom/no-constant-function': 'error',
      // Purpose: name a value of a package where it is used. A module-level constant that only
      //          renames an import is one more name for the same thing.
      // NG:      export const fileSystemLayer = NodeFileSystem.layer
      // OK:      Effect.provide(NodeFileSystem.layer)
      'custom/no-import-alias': 'error',
      // Purpose: keep a missing value missing. An empty string in its place hands the
      //          question to whoever reads it next, who can no longer tell the two apart.
      // NG:      const alias = config.pathAlias ?? ''
      // OK:      const { pathAlias } = config   // and ask `pathAlias !== undefined` where it is read
      'custom/no-empty-string-fallback': 'error',
      'custom/predicate-is-name': 'error',
      'custom/type-pascal-case': 'error',
      // Purpose: make a test compare the whole value, so a regression in the rest cannot pass.
      // NG:      expect(code.includes('z.string()')).toBe(true)
      // NG:      expect(result).toStrictEqual(expect.objectContaining({ ok: true }))
      // OK:      expect(code).toBe("export const NameSchema = z.string()")
      'custom/no-partial-assertion': 'error',
      // Purpose: keep a comment from pointing at a Markdown file that does not exist.
      // oxlint-disable-next-line custom/no-dangling-doc-reference -- the NG example names a missing file on purpose
      // NG:      // the cast is allowed (CLAUDE.md type safety #1).   <- no CLAUDE.md
      // OK:      // the cast is the single sanctioned one in `src`.
      'custom/no-dangling-doc-reference': 'error',
      'jsdoc/empty-tags': 'error',
      'jsdoc/check-tag-names': 'error',
      eqeqeq: 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'no-param-reassign': ['error', { props: true }],
      'no-console': 'error',
      'no-plusplus': 'error',
      // `_tag` is Effect's discriminant on tagged errors and data types; every other dangling
      // underscore stays a smell.
      'no-underscore-dangle': ['error', { allow: ['_tag'] }],
      'no-undef': 'error',
      'typescript/no-explicit-any': 'error',
      'typescript/no-non-null-assertion': 'error',
      'typescript/consistent-type-imports': 'error',
      'typescript/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      'typescript/no-misused-promises': 'error',
      'typescript/require-await': 'error',
      'typescript/prefer-readonly': 'error',
      'typescript/prefer-nullish-coalescing': 'error',
      'typescript/switch-exhaustiveness-check': 'error',
      'typescript/no-unsafe-argument': 'error',
      'typescript/no-unsafe-assignment': 'error',
      'typescript/no-unsafe-member-access': 'error',
      'typescript/no-unsafe-call': 'error',
      'typescript/no-unsafe-return': 'error',
      'unicorn/no-array-for-each': 'error',
      'unicorn/prefer-array-some': 'error',
      'unicorn/prefer-spread': 'error',
      'prefer-spread': 'error',
      'unicorn/prefer-string-replace-all': 'error',
      'import/no-cycle': 'error',
      'import/no-duplicates': 'error',
      'no-new-func': 'error',
      'no-return-assign': 'error',
      'no-else-return': 'error',
      'no-lonely-if': 'error',
      'prefer-object-spread': 'error',
      'symbol-description': 'error',
      'typescript/no-deprecated': 'error',
      'typescript/restrict-plus-operands': 'error',
      'typescript/no-confusing-void-expression': 'error',
      'typescript/only-throw-error': 'error',
      'typescript/prefer-promise-reject-errors': 'error',
      'typescript/prefer-reduce-type-parameter': 'error',
      'typescript/prefer-includes': 'error',
      'typescript/prefer-string-starts-ends-with': 'error',
      'typescript/prefer-optional-chain': 'error',
      'typescript/use-unknown-in-catch-callback-variable': 'error',
      'typescript/return-await': 'error',
      'unicorn/no-await-expression-member': 'error',
      'unicorn/prefer-node-protocol': 'error',
      'unicorn/prefer-string-slice': 'error',
      'unicorn/prefer-at': 'error',
      'unicorn/explicit-length-check': 'error',
      'unicorn/throw-new-error': 'error',
      'import/no-default-export': 'error',
      'import/no-mutable-exports': 'error',
      'import/first': 'error',

      // Escape hatches out of the type system, and the unsound types that survive `strict`.
      'typescript/ban-ts-comment': 'error',
      'typescript/prefer-ts-expect-error': 'error',
      'typescript/no-unsafe-function-type': 'error',
      'typescript/no-empty-object-type': 'error',
      'typescript/no-invalid-void-type': 'error',
      'typescript/no-non-null-asserted-nullish-coalescing': 'error',
      'typescript/non-nullable-type-assertion-style': 'error',
      'typescript/no-dynamic-delete': 'error',
      'typescript/strict-void-return': 'error',

      // Declaration style. `consistent-type-definitions: 'type'` locks in `type X = {...}`; the
      // rule's default is the opposite ('interface'), so the option is load-bearing.
      'typescript/consistent-type-definitions': ['error', 'type'],
      'typescript/consistent-type-exports': 'error',
      'typescript/consistent-generic-constructors': 'error',
      'typescript/array-type': 'error',
      'typescript/method-signature-style': 'error',
      'typescript/no-inferrable-types': 'error',
      'typescript/dot-notation': 'error',
      'typescript/prefer-for-of': 'error',
      'typescript/prefer-find': 'error',
      'typescript/prefer-function-type': 'error',
      // ESM-only package: a `require` call would not survive the build.
      'typescript/no-require-imports': 'error',
      'typescript/no-import-type-side-effects': 'error',

      // Rejections and throws must carry an Error, or the CLI reports `[object Object]`.
      'no-throw-literal': 'error',
      'unicorn/error-message': 'error',
      'unicorn/prefer-type-error': 'error',

      // Node / ESM hygiene. `unicorn/import-style` is deliberately absent: `path` is a domain
      // noun here (OpenAPI paths), so a default `node:path` import would shadow locals.
      'unicorn/prefer-module': 'error',
      'unicorn/prefer-global-this': 'error',
      'unicorn/require-module-specifiers': 'error',
      'unicorn/prefer-export-from': 'error',
      'unicorn/prefer-import-meta-properties': 'error',
      'unicorn/no-abusive-eslint-disable': 'error',
      'unicorn/no-anonymous-default-export': 'error',

      // String and array work: this is what a codegen library does all day.
      'prefer-template': 'error',
      'no-useless-concat': 'error',
      'no-multi-str': 'error',
      'unicorn/consistent-template-literal-escape': 'error',
      'unicorn/consistent-existence-index-check': 'error',
      'unicorn/require-array-join-separator': 'error',
      'unicorn/prefer-negative-index': 'error',
      'unicorn/prefer-array-index-of': 'error',
      'unicorn/prefer-array-flat': 'error',
      'unicorn/prefer-object-from-entries': 'error',
      'unicorn/prefer-string-trim-start-end': 'error',
      'unicorn/prefer-code-point': 'error',
      'unicorn/prefer-native-coercion-functions': 'error',
      'unicorn/consistent-empty-array-spread': 'error',
      'unicorn/prefer-single-call': 'error',
      'unicorn/no-useless-collection-argument': 'error',
      'unicorn/no-useless-fallback-in-spread': 'error',
      'unicorn/no-unnecessary-array-flat-depth': 'error',
      'unicorn/no-magic-array-flat-depth': 'error',
      'unicorn/no-unnecessary-slice-end': 'error',
      'unicorn/no-length-as-slice-end': 'error',
      'unicorn/no-unreadable-array-destructuring': 'error',
      'unicorn/no-immediate-mutation': 'error',

      // Regex and numbers.
      'unicorn/prefer-regexp-test': 'error',
      'prefer-regex-literals': 'error',
      'require-unicode-regexp': 'error',
      'no-div-regex': 'error',
      'no-regex-spaces': 'error',
      'unicorn/prefer-number-properties': 'error',
      'unicorn/prefer-math-min-max': 'error',
      'unicorn/prefer-math-trunc': 'error',
      'unicorn/prefer-modern-math-apis': 'error',
      'unicorn/numeric-separators-style': 'error',
      'unicorn/no-zero-fractions': 'error',
      'unicorn/escape-case': 'error',
      'unicorn/no-hex-escape': 'error',
      radix: 'error',
      'prefer-numeric-literals': 'error',
      'prefer-exponentiation-operator': 'error',
      'unicorn/no-typeof-undefined': 'error',
      'no-implicit-coercion': 'error',

      // Control flow and declarations. `curly: multi-line` keeps the one-line guard clause legal.
      curly: ['error', 'multi-line'],
      'no-useless-return': 'error',
      'unicorn/no-lonely-if': 'error',
      'unicorn/prefer-logical-operator-over-ternary': 'error',
      'unicorn/prefer-default-parameters': 'error',
      'unicorn/no-object-as-default-parameter': 'error',
      'unicorn/no-unreadable-iife': 'error',
      'unicorn/no-useless-switch-case': 'error',
      'default-case-last': 'error',
      'default-param-last': 'error',
      'no-fallthrough': 'error',
      'no-case-declarations': 'error',
      'array-callback-return': 'error',
      'no-loop-func': 'error',
      'no-inner-declarations': 'error',
      'block-scoped-var': 'error',
      'init-declarations': 'error',
      'no-redeclare': 'error',
      'no-multi-assign': 'error',
      'no-sequences': 'error',
      'no-useless-assignment': 'error',
      'no-unreachable-loop': 'error',
      // Hoisted `function` declarations are safe to reference above their definition.
      'no-use-before-define': ['error', { functions: false }],
      'func-style': ['error', 'declaration', { allowArrowFunctions: true }],
      'arrow-body-style': 'error',
      'prefer-arrow-callback': 'error',
      'guard-for-in': 'error',
      'no-labels': 'error',
      'no-label-var': 'error',
      'no-extra-label': 'error',
      'no-lone-blocks': 'error',
      yoda: 'error',
      'no-self-compare': 'error',

      // Objects and globals.
      'object-shorthand': 'error',
      'operator-assignment': 'error',
      'prefer-object-has-own': 'error',
      'no-prototype-builtins': 'error',
      'no-object-constructor': 'error',
      'no-array-constructor': 'error',
      'no-new-wrappers': 'error',
      'unicorn/new-for-builtins': 'error',
      'prefer-rest-params': 'error',
      'no-implicit-globals': 'error',
      'no-extra-bind': 'error',
      'no-useless-computed-key': 'error',
      'unicorn/no-useless-promise-resolve-reject': 'error',
      'unicorn/prefer-structured-clone': 'error',
      'unicorn/prefer-optional-catch-binding': 'error',
      'unicorn/catch-error-name': ['error', { name: 'error' }],

      // Code injection surfaces (`eval` itself is already `correctness`).
      'no-script-url': 'error',
      'no-bitwise': 'error',
      'no-void': ['error', { allowAsStatement: true }],
      'no-empty': 'error',
      'no-empty-function': 'error',
      'unicode-bom': 'error',
      // `capIsNew: false`: Effect Schema's constructors are capitalized functions
      // (`Schema.TemplateLiteral`, `Schema.Literals`) called without `new`.
      'new-cap': ['error', { capIsNew: false }],
      // A parked TODO is debt that belongs in an issue, not in the source.
      'no-warning-comments': 'error',
      // A `${...}` inside a single-quoted string is almost always a template literal that lost
      // its backticks — a real hazard when the product is emitted source.
      'no-template-curly-in-string': 'error',

      // promise / node rules sit outside the enabled categories.
      'promise/param-names': 'error',
      'promise/valid-params': 'error',
      'promise/spec-only': 'error',
      'promise/no-new-statics': 'error',
      'promise/no-multiple-resolved': 'error',
      'promise/no-return-wrap': 'error',
      'promise/no-return-in-finally': 'error',
      'promise/no-nesting': 'error',
      'promise/no-promise-in-callback': 'error',
      'promise/no-callback-in-promise': 'error',
      'promise/catch-or-return': 'error',
      'promise/always-return': 'error',
      'promise/prefer-catch': 'error',
      'promise/prefer-await-to-then': 'error',
      'node/no-exports-assign': 'error',
      'node/no-new-require': 'error',
      'node/no-mixed-requires': 'error',
      'node/global-require': 'error',
      'node/no-path-concat': 'error',
      'node/handle-callback-err': 'error',
      'node/callback-return': 'error',

      // Module graph. `extensions` keeps relative specifiers `.js`-suffixed, which NodeNext
      // resolution requires at runtime and `tsc` does not check.
      'import/extensions': ['error', 'always', { ignorePackages: true }],
      'import/export': 'error',
      'import/unambiguous': 'error',
      'import/no-commonjs': 'error',
      'import/no-named-default': 'error',
      // A namespace import hides which names a module takes from another. The modules of
      // `@effect/platform-node` are the exception: each is named for the service it provides
      // (`NodeServices.layer`), which is how Effect's own code and documentation spell them.
      'import/no-namespace': ['error', { ignore: ['@effect/platform-node/*'] }],
      'import/no-unassigned-import': 'error',
      'import/no-named-as-default': 'error',
      'import/no-anonymous-default-export': 'error',
      'import/consistent-type-specifier-style': 'error',
      'import/no-self-import': 'error',
      'import/no-absolute-path': 'error',
      'import/no-empty-named-blocks': 'error',
      'no-shadow-restricted-names': 'error',
      'no-delete-var': 'error',
      // --- Second hardening pass --------------------------------------------
      // Every rule below was measured against `src` before being turned on: it either
      // held already, or the handful of sites it found were rewritten in the same change.

      // Module graph and dependencies. `custom/no-undeclared-dependency` stands in for
      // `import/no-extraneous-dependencies`, which oxlint does not implement: a bare
      // specifier in shipped code must be a `dependency` or `peerDependency` of
      // package.json, since a `devDependency` reaching `src` breaks the published package.
      // Purpose: make shipped code import only what a consumer has installed.
      // NG:      import { describe } from 'vite-plus/test'   // a devDependency, missing at the consumer
      // NG:      import fs from 'fs'                         // a Node built-in without `node:`
      // OK:      import { Effect } from 'effect'             // a dependency in package.json
      // OK:      import fs from 'node:fs'
      'custom/no-undeclared-dependency': 'error',
      'import/named': 'error',
      'import/newline-after-import': 'error',
      'import/no-amd': 'error',
      'import/no-dynamic-require': 'error',
      'import/no-webpack-loader-syntax': 'error',
      // A type import and a value import of one module stay two statements
      // (`import/consistent-type-specifier-style`); anything else is one.
      'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
      // A ratchet, not a target: the widest module today (src/core/index.ts, which hands the
      // document from one layer to the next) imports 11 others, and a module that needs more
      // is doing the work of two.
      'import/max-dependencies': ['error', { max: 11 }],
      // The process is configured by a config file and flags, never by the environment,
      // and only the CLI entry decides when it ends.
      'node/no-process-env': 'error',
      'unicorn/no-process-exit': 'error',
      // An Effect program reads files through the FileSystem service; a `*Sync` call
      // blocks the event loop.
      'node/no-sync': 'error',
      // A promise is built by `Effect.tryPromise` around an API that returns one, not by hand.
      'promise/avoid-new': 'error',
      'no-promise-executor-return': 'error',

      // Naming. A vague name is banned outright, and a one-letter name is kept to the
      // conventional ones: `k` / `v` for an entry, `s` / `p` / `n` / `m` / `i` for the
      // string, path, name, match and index of a one-line callback, `a` / `b` for a
      // comparator, `z` for zod, and single capitals for type parameters.
      // Purpose: keep one casing for bindings: no snake_case and no stray underscores.
      // NG:      const schema_name = toName(ref)
      // NG:      function load(path_: string) { ... }
      // OK:      const schemaName = toName(ref)
      // OK:      const UserSchema = z.object({})   // PascalCase for a schema or a class
      // OK:      const MAX_DEPTH = 10              // UPPER_SNAKE_CASE for a module constant
      'custom/identifier-case': 'error',
      'id-length': [
        'error',
        {
          min: 2,
          properties: 'never',
          exceptions: [
            '_',
            'k',
            'v',
            's',
            'p',
            'n',
            'm',
            'i',
            'a',
            'b',
            'z',
            'T',
            'K',
            'A',
            'E',
            'M',
          ],
        },
      ],
      'id-denylist': [
        'error',
        'data',
        'tmp',
        'temp',
        'foo',
        'bar',
        'cb',
        'err',
        'e',
        'res',
        'req',
        'obj',
        'val',
        'arr',
        'str',
        'fn',
        'ret',
        'idx',
        'cnt',
        'num',
        'buf',
        'ctx',
        'elem',
        'el',
        'cur',
        'x',
        'y',
      ],
      'func-name-matching': 'error',

      // Size ratchets. The limits are the tightest that hold today, so the deepest
      // nesting in the codebase is as deep as it gets.
      'max-depth': ['error', 3],
      'max-nested-callbacks': ['error', 3],
      'max-classes-per-file': ['error', 1],

      // Conditions. A condition is a boolean, or a string that is always there. Whoever writes
      // it says which "nothing" is meant: a value that may be missing is compared with
      // `undefined` or `null`, whichever its type holds, and a string that may be missing
      // says whether the empty one counts. As nakita628/wakusei and nakita628/takibi-hono.
      // NG:      if (target) { ... }             // target: Target | undefined
      // OK:      if (target !== undefined) { ... }
      // NG:      if (alias) { ... }              // alias: string | undefined
      // OK:      if (alias !== undefined && alias !== '') { ... }
      // NG:      names.filter((_, index) => found[index])   // boolean | undefined
      // OK:      names.filter((_, index) => found[index] === true)
      // A number is never a condition (`allowNumber: false`): `if (minimum)` loses `0`.
      'typescript/strict-boolean-expressions': [
        'error',
        {
          allowNullableBoolean: false,
          allowNullableString: false,
          allowNullableObject: false,
          allowNumber: false,
        },
      ],
      // What the types call impossible is not asked: a bare `x !== null` on a type without
      // `null` hides that the type, or the check, is wrong.
      'typescript/no-unnecessary-condition': 'error',

      // Types. The repository writes a dictionary as an index signature
      // (`{ readonly [k: string]: X }`), which can be `readonly` where `Record` cannot say so
      // without a wrapper.
      'typescript/consistent-indexed-object-style': ['error', 'index-signature'],
      'typescript/adjacent-overload-signatures': 'error',
      'typescript/unified-signatures': 'error',
      'typescript/ban-tslint-comment': 'error',
      'typescript/no-unnecessary-qualifier': 'error',
      // No enums, namespaces or parameter properties: none of them survives type stripping,
      // and a union of literals says what an enum says.
      'typescript/no-namespace': 'error',
      'typescript/no-mixed-enums': 'error',
      'typescript/prefer-enum-initializers': 'error',
      'typescript/prefer-literal-enum-member': 'error',
      'oxc/no-const-enum': 'error',
      'typescript/parameter-properties': 'error',
      'typescript/no-empty-interface': 'error',
      // The classes of this package are tagged errors; these keep any other honest.
      'typescript/class-literal-property-style': 'error',
      'typescript/prefer-return-this-type': 'error',
      'typescript/related-getter-setter-pairs': 'error',
      'accessor-pairs': 'error',
      'grouped-accessor-pairs': 'error',
      'class-methods-use-this': 'error',
      'no-constructor-return': 'error',
      'unicorn/no-static-only-class': 'error',
      'unicorn/no-this-assignment': 'error',
      'unicorn/prefer-class-fields': 'error',
      'unicorn/custom-error-definition': 'error',

      // Regex and strings.
      'typescript/prefer-regexp-exec': 'error',
      'unicorn/no-console-spaces': 'error',
      'unicorn/require-number-to-fixed-digits-argument': 'error',

      // Control flow.
      'default-case': 'error',
      'unicorn/switch-case-braces': ['error', 'avoid'],
      'unicorn/switch-case-break-position': 'error',
      'unicorn/prefer-ternary': 'error',
      'unicorn/no-negation-in-equality-check': 'error',
      'logical-assignment-operators': 'error',
      'no-eq-null': 'error',
      'sort-vars': 'error',
      'vars-on-top': 'error',
      'oxc/branches-sharing-code': 'error',
      'oxc/bad-bitwise-operator': 'error',

      // Objects, arrays and built-ins.
      'no-proto': 'error',
      'no-alert': 'error',
      // `unicorn/no-array-method-this-argument` is deliberately absent: it reads the mapper
      // of `Effect.forEach(items, f)` as the `thisArg` of an array method.
      'unicorn/no-instanceof-array': 'error',
      'unicorn/no-new-buffer': 'error',
      'unicorn/no-unnecessary-array-splice-count': 'error',
      'unicorn/no-useless-iterator-to-array': 'error',
      'unicorn/prefer-prototype-methods': 'error',
      'unicorn/prefer-reflect-apply': 'error',
      'unicorn/prefer-date-now': 'error',
      'unicorn/consistent-date-clone': 'error',
      'unicorn/prefer-event-target': 'error',
      'unicorn/prefer-bigint-literals': 'error',
      'unicorn/text-encoding-identifier-case': 'error',
      'unicorn/explicit-timer-delay': 'error',
      'unicorn/consistent-assert': 'error',
      'unicorn/prefer-top-level-await': 'error',
      'unicorn/require-module-attributes': 'error',

      // JSDoc: a tag that is written says something.
      'jsdoc/check-access': 'error',
      'jsdoc/no-blank-blocks': 'error',
      'jsdoc/require-param-name': 'error',
      'jsdoc/require-param-description': 'error',
      'jsdoc/require-returns-description': 'error',
      'jsdoc/check-property-names': 'error',
      'jsdoc/implements-on-classes': 'error',
      'jsdoc/no-defaults': 'error',
      'jsdoc/require-property': 'error',
      'jsdoc/require-property-description': 'error',
      'jsdoc/require-property-name': 'error',
      'jsdoc/require-throws-description': 'error',
      'jsdoc/require-yields-description': 'error',

      // --- Third hardening pass ---------------------------------------------
      // Measured the same way: every rule of the pedantic, style and restriction categories
      // was turned on against `src`, and the ones below either held already or had their
      // sites rewritten in the same change. What is left out contradicts a rule above
      // (`no-ternary`, `no-undefined`, `sort-keys`, `one-var`, `unicorn/no-null`) or the way
      // an Effect program is written (`func-names`, `unicorn/no-array-callback-reference`,
      // `typescript/promise-function-async`, `typescript/prefer-readonly-parameter-types`).

      // Purpose: an exported function says what it answers in a JSDoc block.
      // NG:      export function makeRouter(router: string, procedures: readonly string[]) { ... }
      // OK:      /** The router file of `router`. */
      //          export function makeRouter(router: string, procedures: readonly string[]) { ... }
      'custom/documented-export': 'error',
      // What a module exports is a contract: its return type is written, so a change inside
      // the function cannot change what its callers are given without the diff saying so.
      'typescript/explicit-module-boundary-types': 'error',
      'typescript/explicit-member-accessibility': 'error',
      // An Effect program has no `async` function and no `await`: a promise is met once, in
      // `Effect.tryPromise`, and is an Effect from there on.
      'oxc/no-async-await': 'error',
      // A module declares what it exports; `export *` hides which names a file takes.
      'oxc/no-barrel-file': 'error',

      // Conditions and flow: the positive branch first, one question per expression.
      'no-negated-condition': 'error',
      'unicorn/no-negated-condition': 'error',
      'no-nested-ternary': 'error',
      'unicorn/no-nested-ternary': 'error',
      'no-continue': 'error',
      'no-inline-comments': 'error',
      'prefer-destructuring': 'error',
      // `undefined` is not written where leaving it out says the same. An argument and the
      // body of an arrow are exempt: `Effect.succeed(undefined)` and `() => undefined` are
      // values there, and `Effect.succeed()` does not type-check.
      'unicorn/no-useless-undefined': [
        'error',
        { checkArguments: false, checkArrowFunctionBody: false },
      ],

      // Regex and strings. A group that is read is read by name: `$<lower>-$<upper>` says what
      // `$1-$2` leaves the reader to count.
      'prefer-named-capture-group': 'error',
      'unicorn/prefer-string-raw': 'error',
      'unicorn/prefer-includes': 'error',
      'unicorn/number-literal-case': 'error',
      'unicorn/relative-url-style': 'error',
      'unicorn/filename-case': ['error', { case: 'kebabCase' }],

      // JSDoc: a block is a block.
      'jsdoc/no-bad-blocks': 'error',
      'jsdoc/require-asterisk-prefix': 'error',
      'jsdoc/require-template-description': 'error',

      // The tests, continued: one spelling of a test (`it`), hooks before the tests and in
      // the order they run, and no API of another runner.
      'jest/no-test-prefixes': 'error',
      'jest/prefer-each': 'error',
      'jest/prefer-hooks-on-top': 'error',
      'jest/prefer-hooks-in-order': 'error',
      'jest/max-nested-describe': 'error',
      'jest/no-confusing-set-timeout': 'error',
      'jest/no-deprecated-functions': 'error',
      'jest/no-jasmine-globals': 'error',
      'jest/no-mocks-import': 'error',
      'jest/no-untyped-mock-factory': 'error',
      'jest/no-unneeded-async-expect-function': 'error',
    },
    // Architecture: cli → core → (config, emit, generator, merge, openapi) → (format, file,
    // helper) → (constants, context, utils). Each directory may import only the siblings named
    // in its message; the regexes match relative specifiers only.
    overrides: [
      {
        // Size ratchets for shipped code. The limits are the tightest that hold today: the
        // longest function and the largest module are as large as it gets, and the next one
        // that would pass them is split instead.
        files: ['src/**'],
        rules: {
          // A number that is not an index, a sign or a pair has a name. `2` is where a
          // numbered name starts (`users-2`).
          'no-magic-numbers': [
            'error',
            { ignore: [-1, 0, 1, 2], ignoreArrayIndexes: true, ignoreDefaultValues: true },
          ],
          complexity: ['error', { max: 11 }],
          'max-params': ['error', { max: 4 }],
          'max-statements': ['error', { max: 15 }],
          'max-lines-per-function': [
            'error',
            { max: 50, skipBlankLines: true, skipComments: true },
          ],
          'max-lines': ['error', { max: 456, skipBlankLines: true, skipComments: true }],
        },
      },
      {
        // Purpose: `context` declares what a run shares: a service is a name and a type, so the
        //          layer reads nothing of the project. It is read where a file is written
        //          (`emit`) and provided where a run starts (`core`); `format`, `file`, `helper`
        //          and `generator` take what they need as arguments.
        // NG:      import { fmt } from '../format/index.js'
        // OK:      import { Context } from 'effect'
        files: ['src/context/**'],
        rules: {
          'custom/no-effect-context': 'off',
          'no-restricted-imports': [
            'error',
            {
              paths: [PARSER_IMPORT, ...FILE_IMPORTS],
              patterns: [
                { regex: String.raw`^\.`, message: 'leaf module: context imports nothing' },
              ],
            },
          ],
        },
      },
      {
        // A function of `utils` stands alone (see lint/custom.js): it imports nothing at all.
        files: ['src/utils/**'],
        rules: {
          'custom/standalone-function': 'error',
          'custom/require-test-file': 'error',
        },
      },
      {
        // What two layers would otherwise each spell out: a leaf, so that `config` can read it.
        files: ['src/constants/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [PARSER_IMPORT, ...FILE_IMPORTS],
              patterns: [
                { regex: String.raw`^\.`, message: 'leaf module: constants imports nothing' },
              ],
            },
          ],
        },
      },
      {
        // Purpose: each meets one thing outside the program (oxfmt, the `FileSystem` service,
        //          oas-truth) and turns it into an Effect with a tagged error. They take what
        //          they need as arguments and read nothing of the project.
        // NG:      import { WriteOptions } from '../context/index.js'
        // OK:      export function fmt(input: string, config: FormatConfig = {}) { ... }
        files: ['src/format/**', 'src/file/**', 'src/openapi/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [PARSER_IMPORT, ...FILE_IMPORTS],
              patterns: [
                {
                  regex: String.raw`^\.\./`,
                  message: 'leaf module: no project-internal imports allowed',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/helper/**'],
        rules: {
          'custom/require-test-file': 'error',
          'no-restricted-imports': [
            'error',
            {
              paths: FILE_IMPORTS,
              patterns: [
                {
                  regex: String.raw`^(\.\./)+(cli|config|context|core|emit|file|format|generator|merge|openapi)(/.*)?$`,
                  message: 'helper may only import constants, utils',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/config/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [PARSER_IMPORT, ...FILE_IMPORTS],
              patterns: [
                {
                  regex: String.raw`^(\.\./)+(cli|context|core|emit|file|format|generator|helper|merge|openapi|utils)(/.*)?$`,
                  message: 'config may only import constants',
                },
              ],
            },
          ],
        },
      },
      {
        // Purpose: `emit` formats and writes what it is handed, as the `WriteOptions` of the
        //          run ask; it reads nothing of what generates the code.
        // NG:      import { mergeRouter } from '../merge/index.js'
        // OK:      import { fmt } from '../format/index.js'
        files: ['src/emit/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [PARSER_IMPORT, ...FILE_IMPORTS],
              patterns: [
                {
                  regex: String.raw`^(\.\./)+(cli|config|constants|core|generator|helper|merge|openapi|utils)(/.*)?$`,
                  message: 'emit may only import context, format, file',
                },
              ],
            },
          ],
        },
      },
      {
        // `src/merge` is pure: two sources in, one out.
        files: ['src/merge/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [PARSER_IMPORT, ...FILE_IMPORTS],
              patterns: [
                {
                  regex: String.raw`^(\.\./)+(cli|config|context|core|emit|file|format|generator|openapi)(/.*)?$`,
                  message: 'merge may only import constants, helper, utils',
                },
              ],
            },
          ],
        },
      },
      {
        // `src/generator` is pure: an OpenAPI document in, TypeScript source out.
        files: ['src/generator/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [PARSER_IMPORT, ...FILE_IMPORTS],
              patterns: [
                {
                  regex: String.raw`^(\.\./)+(cli|config|context|core|emit|file|format|merge|openapi)(/.*)?$`,
                  message: 'generator may only import its own modules, constants, helper, utils',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/core/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [PARSER_IMPORT, ...FILE_IMPORTS],
              patterns: [
                { regex: String.raw`^(\.\./)+cli(/.*)?$`, message: 'core may not import cli' },
              ],
            },
          ],
        },
      },
      {
        files: ['src/cli/**', 'src/index.ts'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              paths: [PARSER_IMPORT, ...FILE_IMPORTS],
              patterns: [
                {
                  regex: String.raw`^(\.{1,2}/)+(context|emit|file|format|generator|helper|merge|openapi|utils)(/.*)?$`,
                  message: 'cli may only import config, constants, core',
                },
              ],
            },
          ],
        },
      },
      {
        // The convention plugin is an oxlint JS plugin: it walks an untyped ESTree, so the
        // rules that police `any` have nothing to read.
        files: ['lint/**'],
        rules: {
          // A rule asks a path that may be missing with a pattern, which no path matches as ''.
          'custom/no-empty-string-fallback': 'off',
          'typescript/no-unsafe-argument': 'off',
          'typescript/no-unsafe-assignment': 'off',
          'typescript/no-unsafe-call': 'off',
          'typescript/no-unsafe-member-access': 'off',
          'typescript/no-unsafe-return': 'off',
          'typescript/strict-boolean-expressions': 'off',
          'typescript/no-unnecessary-condition': 'off',
        },
      },
      {
        // Tests build fixtures by hand; only the rules that police casts are scoped off.
        files: ['**/*.test.ts'],
        plugins: ['vitest'],
        rules: {
          'custom/standalone-function': 'off',
          // A test awaits the program it runs, and spells a fixture out however long it is.
          'oxc/no-async-await': 'off',
          'no-magic-numbers': 'off',
          complexity: 'off',
          'max-params': 'off',
          'max-statements': 'off',
          'max-lines-per-function': 'off',
          'max-lines': 'off',
          // A suite imports the module it drives, the runtime it drives it on and the
          // filesystem it checks: the ratchet counts what `src` depends on.
          'import/max-dependencies': 'off',
          // A test arranges and asserts imperatively when that is the clearest way to spell
          // a fixture out; the structural rules describe `src`, not the suite.
          'custom/effect-gen-return': 'off',
          'custom/function-declaration': 'off',
          'custom/predicate-is-name': 'off',
          'no-restricted-imports': 'off',
          'typescript/no-explicit-any': 'off',
          'typescript/consistent-type-assertions': 'off',
          'typescript/no-unsafe-type-assertion': 'off',
          'typescript/no-unsafe-argument': 'off',
          'typescript/no-unsafe-assignment': 'off',
          'typescript/no-unsafe-member-access': 'off',
          'typescript/no-unsafe-call': 'off',
          'typescript/no-unsafe-return': 'off',
          // Fixtures feed and assert on source text that contains a literal `${...}`.
          'no-template-curly-in-string': 'off',
          // `no-unnecessary-condition` is off: test files sit outside tsconfig.json, so the
          // checker reads them without `noUncheckedIndexedAccess`, and every guard on an
          // indexed value (`if (lines[0] === undefined)`) would read as dead.
          // `strict-boolean-expressions` stays on, as set for `src` above.
          'typescript/no-unnecessary-condition': 'off',
          // The suite drives real files and subprocesses: it reads and writes synchronously,
          // waits on hand-built promises and nests `describe` callbacks.
          'node/no-sync': 'off',
          'promise/avoid-new': 'off',
          'no-promise-executor-return': 'off',
          'max-nested-callbacks': 'off',
          // A fixture names its throwaway values as briefly as it likes.
          'id-length': 'off',
          'id-denylist': 'off',
          'custom/identifier-case': 'off',
          'custom/no-undeclared-dependency': 'off',
          // Test files sit outside tsconfig.json, so type-aware lint sees the default lib, which
          // predates `toSorted`; `.sort()` on fresh arrays stays allowed here.
          'unicorn/no-array-sort': 'off',
          'vitest/consistent-each-for': 'error',
          'vitest/consistent-vitest-vi': 'error',
          'vitest/consistent-test-filename': 'error',
          'vitest/max-nested-describe': 'error',
          'vitest/no-import-node-test': 'error',
          'vitest/no-unneeded-async-expect-function': 'error',
          'vitest/no-commented-out-tests': 'error',
          'vitest/prefer-called-exactly-once-with': 'error',
          'vitest/prefer-called-once': 'error',
          'vitest/prefer-called-with': 'error',
          'vitest/prefer-mock-promise-shorthand': 'error',
          'vitest/prefer-mock-return-shorthand': 'error',
          'vitest/prefer-strict-boolean-matchers': 'error',
          'vitest/prefer-to-be': 'error',
          'vitest/prefer-to-be-object': 'error',
          'vitest/prefer-to-have-length': 'error',
          'vitest/prefer-comparison-matcher': 'error',
          'vitest/prefer-expect-resolves': 'error',
          'vitest/prefer-todo': 'error',
          'vitest/prefer-importing-vitest-globals': 'error',
          'vitest/prefer-hooks-on-top': 'error',
          'vitest/prefer-hooks-in-order': 'error',
          'vitest/prefer-spy-on': 'error',
          'vitest/prefer-lowercase-title': ['error', { ignore: ['describe'] }],
          'vitest/no-mocks-import': 'error',
          'vitest/no-large-snapshots': 'error',
          'vitest/require-top-level-describe': 'error',
          // A blank line sets a test, a hook and a `describe` apart from what is around it.
          'vitest/padding-around-after-all-blocks': 'error',
          'vitest/padding-around-after-each-blocks': 'error',
          'vitest/padding-around-before-all-blocks': 'error',
          'vitest/padding-around-before-each-blocks': 'error',
          'vitest/padding-around-describe-blocks': 'error',
          'vitest/padding-around-test-blocks': 'error',
          'vitest/no-identical-title': 'error',
          'vitest/valid-expect': 'error',
          'vitest/valid-title': 'error',
          'vitest/valid-describe-callback': 'error',
          'vitest/no-standalone-expect': 'error',
          'vitest/no-test-return-statement': 'error',
          'vitest/no-test-prefixes': 'error',
          'vitest/no-duplicate-hooks': 'error',
          'vitest/consistent-test-it': 'error',
          'vitest/no-alias-methods': 'error',
          // `toStrictEqual` over `toEqual`: `toEqual` ignores `undefined` properties and would
          // let a codegen regression through.
          'vitest/prefer-strict-equal': 'error',
          'vitest/prefer-equality-matcher': 'error',
          'vitest/require-to-throw-message': 'error',
          'vitest/prefer-each': 'error',
          'vitest/no-interpolation-in-snapshots': 'error',
        },
      },
    ],
  },
  // Style (printWidth / quotes / semicolons / import sorting) is inherited from the root
  // vite.config.ts; only the paths this workspace skips are declared here.
  fmt: {
    ignorePatterns: ['**/node_modules/**', '**/dist/**'],
  },
})
