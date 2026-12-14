import { defineConfig } from 'vite-plus'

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
    // reason, never as `'off'` here. The list mirrors nakita628/hono-takibi minus its Effect
    // rules; rules in the correctness / suspicious / perf categories are already errors via
    // `categories` above and are not restated.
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
          // each matcher is restricted behind every modifier too. `toContain` is the one
          // partial matcher left legal: the core suite asserts on single lines of a generated
          // file with it in some sixty places.
          ...Object.fromEntries(
            Object.entries({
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
      'custom/function-declaration': 'error',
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
      // A ratchet, not a target: the widest module today (src/core) imports 10 others, and a
      // module that needs more is doing the work of two.
      'import/max-dependencies': ['error', { max: 10 }],
      // The process is configured by a config file and flags, never by the environment,
      // and only the CLI entry decides when it ends.
      'node/no-process-env': 'error',
      'unicorn/no-process-exit': 'error',
      // An Effect program reads files through the FileSystem service; a `*Sync` call
      // blocks the event loop under `concurrency: 'unbounded'`.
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

      // Conditions. A condition is a boolean or an explicit question: an `any`, an object the
      // types call always present and a union of a schema with a boolean are compared, so
      // `0`, `false` and `null` are never dropped by accident. An optional string stays a
      // condition: `if (description)` means "written and not empty".
      // A number is never a condition (`allowNumber: false`): `if (minimum)` loses `0`.
      'typescript/strict-boolean-expressions': [
        'error',
        { allowNullableBoolean: true, allowNullableString: true, allowNumber: false },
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
      // The two classes of this package are tagged errors; these keep a third honest.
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

      // `unicorn/filename-case` is deliberately absent: nothing here needs more than one word.
    },
    // Architecture: cli → core → (config, generator, merge) → helper → utils. Each directory may
    // import only the siblings named in its message; the regexes match relative specifiers only.
    overrides: [
      {
        files: ['src/config/**', 'src/utils/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                { regex: '^\\.\\./', message: 'leaf module: no project-internal imports allowed' },
              ],
            },
          ],
        },
      },
      {
        files: ['src/helper/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex: '^(\\.\\./)+(cli|config|core|generator|merge)(/.*)?$',
                  message: 'helper may only import utils',
                },
              ],
            },
          ],
        },
      },
      {
        files: ['src/merge/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex: '^(\\.\\./)+(cli|config|core|generator)(/.*)?$',
                  message: 'merge may only import helper, utils',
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
              paths: [
                { name: 'node:fs', message: 'file I/O belongs in src/core' },
                { name: 'node:fs/promises', message: 'file I/O belongs in src/core' },
              ],
              patterns: [
                {
                  regex: '^(\\.\\./)+(cli|config|core|merge)(/.*)?$',
                  message: 'generator may only import its own modules, helper, utils',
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
              patterns: [{ regex: '^(\\.\\./)+cli(/.*)?$', message: 'core may not import cli' }],
            },
          ],
        },
      },
      {
        files: ['src/cli/**'],
        rules: {
          'no-restricted-imports': [
            'error',
            {
              patterns: [
                {
                  regex: '^(\\.\\./)+(generator|helper|merge|utils)(/.*)?$',
                  message: 'cli may only import config, core',
                },
              ],
            },
          ],
        },
      },
      {
        // The convention plugin is an oxlint JS plugin: it walks an untyped ESTree and its
        // contract with oxlint is a default export.
        files: ['lint/**'],
        rules: {
          'import/no-default-export': 'off',
          'import/no-anonymous-default-export': 'off',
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
