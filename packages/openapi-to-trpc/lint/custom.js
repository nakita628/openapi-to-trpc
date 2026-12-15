// Repo-specific convention plugin (an oxlint JS plugin using the alpha ESLint-compatible API).
// It reads the meaning of an initializer from the AST, which a glob cannot express. The rules
// are those of nakita628/hono-takibi's plugin, kept to the ones this package can hold, with
// `no-single-use-type` and `no-import-alias` of nakita628/wakusei and two of this repository's
// own (`require-test-file`, `documented-export`):
//   custom/effect-gen-return   every `Effect.gen` is written as
//                              `function name(...) { return Effect.gen(function* () { ... }) }`
//                              (a trailing `.pipe(...)` is allowed for scoping / recovery)
//   custom/no-effect-fn        `Effect.fn` / `Effect.fnUntraced` never appear — the shape above is
//                              the one way to write an Effect-returning function
//   custom/no-effect-flatmap   `Effect.flatMap` / `Effect.andThen` never appear — control flow is
//                              written as straight-line `Effect.gen`
//   custom/function-declaration a module-level function is a `function` declaration, not an
//                              anonymous function bound to a const (an annotated const keeps its
//                              contextual type and is allowed)
//   custom/no-single-use-wrapper a private module-level function whose body is three lines
//                              or fewer and that is named in one place is written where it is
//                              used. A type guard and an Effect program each keep their name; a
//                              comment does not
//   custom/no-single-use-type  a private type alias of one short line that is named in one place is
//                              written where it is used
//   custom/no-single-use-constant a private module-level constant of three lines or fewer
//                              that is named in one place is written where it is used; a
//                              number keeps its name
//   custom/no-constant-function a private module-level function that takes nothing is a
//                              value: a const, or the expression where it is used
//   custom/no-import-alias     a module-level constant does not rename an import
//                              (`const layer = NodeFileSystem.layer`): the import is named
//                              where it is used
//   custom/no-empty-string-fallback `value ?? ''` never appears: a missing value stays missing, and is
//                              asked for where it is read
//   custom/predicate-is-name   a pure boolean predicate reads as a question: `is*`,
//                              `has*` or `can*`
//   custom/no-effect-run       `Effect.runPromise` and friends appear only where the program
//                              meets a world that is not an Effect — the test helpers (the entry
//                              runs through `NodeRuntime.runMain`). Everywhere else an Effect is
//                              a value that is returned, so it stays composable and its
//                              requirements stay visible
//   custom/effect-promise-import `Effect.promise` only wraps a dynamic `import()`. Anywhere else
//                              it turns a rejection into a defect, which walks past `catch`,
//                              `orElse` and `mapError` alike; `Effect.tryPromise` is the one that
//                              puts the failure in the error channel
//   custom/type-pascal-case    a `type` alias is PascalCase
//   custom/identifier-case     a variable, a parameter and a function are camelCase, PascalCase
//                              or UPPER_SNAKE_CASE: no snake_case and no stray underscores
//   custom/no-undeclared-dependency a bare specifier in `src` names a `dependency` or a
//                              `peerDependency` of package.json. oxlint has no
//                              `import/no-extraneous-dependencies`; without this a
//                              `devDependency` reaching shipped code passes every check here
//                              and fails at the consumer's first import
//   custom/no-partial-assertion a test compares the whole value. The asymmetric matchers
//                              (`expect.stringContaining`, `expect.objectContaining`, ...) bring
//                              a partial comparison back inside `toStrictEqual`, and
//                              `expect(code.includes('x')).toBe(true)` is `toContain` spelled as
//                              a boolean; `jest/no-restricted-matchers` sees neither
//   custom/no-dangling-doc-reference a comment that names a Markdown file (`README.md`,
//                              `CONTRIBUTING.md`) names one that exists, beside the file or in a
//                              directory above it up to the repository root. A reason that
//                              points at a document nobody can open is no reason
//   custom/no-effect-context   `Context` of effect is imported in `src/context` only, the one
//                              place a service is declared. Anywhere else a function is given
//                              what it needs as an argument, or reads a service of that layer
//   custom/standalone-function a function of `src/utils` stands alone: the module imports
//                              nothing, declares nothing but exported functions, and none of
//                              them calls another. What needs a constant, a type of a
//                              dependency or another function is a `helper`
//   custom/require-test-file   a module of `src/utils` or `src/helper` has its test beside it
//                              (`index.ts` and `index.test.ts`): what stands alone is tested
//                              alone, not only through the generator that happens to call it
//   custom/documented-export   an exported function of `src` has a JSDoc block that says what
//                              it answers: the name of a function is not its contract
//
// Tests are exempt from the structural rules: a test arranges and asserts imperatively when that
// is the clearest way to spell the fixture out. `no-partial-assertion` is the one rule that
// reads only tests.
import { existsSync } from 'node:fs'
import { builtinModules } from 'node:module'
import path from 'node:path'

import MANIFEST from '../package.json' with { type: 'json' }

const DECLARED = new Set([
  ...Object.keys(MANIFEST.dependencies),
  ...Object.keys(MANIFEST.peerDependencies ?? {}),
  ...Object.keys(MANIFEST.optionalDependencies ?? {}),
])
// The lines a returned expression, or a type, may span and still be a step to write where it is
// used. A longer one has a name of its own, even when it is one `return`.
const WRAPPER_MAX_LINES = 3
const EFFECT_RUNNERS = new Set([
  'runPromise',
  'runPromiseExit',
  'runSync',
  'runSyncExit',
  'runFork',
  'runCallback',
])
const FUNCTION_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
])

// `expect.<name>(...)`: each matches a value it has only partly seen.
const ASYMMETRIC_MATCHERS = new Set([
  'stringContaining',
  'stringMatching',
  'objectContaining',
  'arrayContaining',
  'any',
  'anything',
])
// `expect(value.<name>(...))`: each asks a question about part of the value.
const PARTIAL_QUESTIONS = new Set([
  'includes',
  'some',
  'every',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'indexOf',
  'lastIndexOf',
  'startsWith',
  'endsWith',
  'match',
  'matchAll',
  'search',
  'test',
  'has',
])

function filenameOf(context) {
  return context.filename ?? context.getFilename?.() ?? ''
}

function isTestPath(filename) {
  return /\.test\.tsx?$/u.test(filename)
}

// The directories a reference may be read against: the file's own and every one above it,
// up to the repository root (the first directory holding `.git`).
function searchDirectoriesOf(filename) {
  const directories = []
  let directory = path.dirname(path.resolve(filename))
  for (;;) {
    directories.push(directory)
    const parent = path.dirname(directory)
    // oxlint-disable-next-line node/no-sync -- a rule visitor is synchronous; oxlint cannot await it
    if (existsSync(path.join(directory, '.git')) || parent === directory) return directories
    directory = parent
  }
}

/** Every identifier a binding pattern declares. */
function bindingsOf(pattern) {
  if (!pattern) return []
  if (pattern.type === 'Identifier') return [pattern]
  if (pattern.type === 'AssignmentPattern') return bindingsOf(pattern.left)
  if (pattern.type === 'RestElement') return bindingsOf(pattern.argument)
  if (pattern.type === 'TSParameterProperty') return bindingsOf(pattern.parameter)
  if (pattern.type === 'ArrayPattern') return pattern.elements.flatMap(bindingsOf)
  if (pattern.type === 'ObjectPattern') {
    return pattern.properties.flatMap((property) =>
      bindingsOf(property.type === 'RestElement' ? property : property.value),
    )
  }
  return []
}

/** The partial question an `expect(...)` argument asks, if it asks one: `includes`, `some`, ... */
function partialQuestionOf(node) {
  if (!node) return null
  if (node.type === 'ChainExpression') return partialQuestionOf(node.expression)
  if (node.type === 'UnaryExpression') return partialQuestionOf(node.argument)
  if (node.type === 'LogicalExpression') {
    return partialQuestionOf(node.left) ?? partialQuestionOf(node.right)
  }
  if (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.property.type === 'Identifier' &&
    PARTIAL_QUESTIONS.has(node.callee.property.name)
  ) {
    return node.callee.property.name
  }
  return null
}

function effectMember(node) {
  return node.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === 'Effect' &&
    node.property.type === 'Identifier'
    ? node.property.name
    : null
}

/**
 * Whether an expression is a dynamic `import()`, or a `Promise.all([...])` of them.
 *
 * Those are the promises that cannot reject for a reason the program could answer: the
 * module is a sibling in the same bundle, so a failure is a broken install, not a case.
 */
function isDynamicImport(node) {
  if (!node) return false
  if (node.type === 'ImportExpression') return true
  if (node.type !== 'CallExpression') return false
  const isPromiseAll =
    node.callee.type === 'MemberExpression' &&
    node.callee.object.type === 'Identifier' &&
    node.callee.object.name === 'Promise' &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'all'
  if (!isPromiseAll) return false
  const [list] = node.arguments
  return (
    list?.type === 'ArrayExpression' &&
    list.elements.length > 0 &&
    list.elements.every(isDynamicImport)
  )
}

function enclosingFunction(node) {
  if (!node) return null
  return FUNCTION_TYPES.has(node.type) ? node : enclosingFunction(node.parent)
}

// `Effect.gen(...)` may be followed by `.pipe(...)` calls; return the outermost call of that chain.
function outermostPipe(node) {
  const { parent } = node
  if (
    parent?.type === 'MemberExpression' &&
    parent.object === node &&
    parent.property.type === 'Identifier' &&
    parent.property.name === 'pipe' &&
    parent.parent?.type === 'CallExpression' &&
    parent.parent.callee === parent
  ) {
    return outermostPipe(parent.parent)
  }
  return node
}

function declarationOf(statement) {
  return statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement
}

// The call a `.pipe(...)` chain starts from: `Effect.gen(...).pipe(a).pipe(b)` is `Effect.gen(...)`.
function pipeSource(node) {
  return node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.property.name === 'pipe'
    ? pipeSource(node.callee.object)
    : node
}

// Whether an identifier names a binding, not a member or a key that happens to be spelled alike.
function isBindingReference(node) {
  const { parent } = node
  if (parent.type === 'FunctionDeclaration' && parent.id === node) return false
  if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) {
    return false
  }
  return !(parent.type === 'Property' && parent.key === node && !parent.shorthand)
}

// Whether a line count is short enough to be written where it is used.
function isShort({ start, end }) {
  return end.line - start.line < WRAPPER_MAX_LINES
}

/**
 * Whether a top-level statement is a private function whose body, down to the value it returns,
 * is short. A type guard narrows only as a function, and an Effect program is a named function
 * by `effect-gen-return`.
 */
function isShortWrapper(statement) {
  if (statement.type !== 'FunctionDeclaration' || !statement.id) return false
  const { body } = statement.body
  const last = body.at(-1)
  if (last?.type !== 'ReturnStatement' || !last.argument) return false
  if (!isShort({ start: body[0].loc.start, end: last.loc.end })) return false
  if (statement.returnType?.typeAnnotation?.type === 'TSTypePredicate') return false
  const source = pipeSource(last.argument)
  return !(source.type === 'CallExpression' && effectMember(source.callee) === 'gen')
}

// The import a member chain starts from: `NodeFileSystem.layer` is `NodeFileSystem`.
function memberRoot(node) {
  return node?.type === 'MemberExpression' && !node.computed ? memberRoot(node.object) : node
}

// A function whose every `return` yields a boolean literal or a comparison — the shape a
// predicate has before anyone gives it a name.
function returnsBoolean(node) {
  if (node.type === 'ArrowFunctionExpression' && node.body.type !== 'BlockStatement') {
    return isBooleanExpression(node.body)
  }
  const { body } = node
  if (body?.type !== 'BlockStatement') return false
  const returns = body.body.filter((statement) => statement.type === 'ReturnStatement')
  return returns.length > 0 && returns.every((statement) => isBooleanExpression(statement.argument))
}

function isBooleanExpression(node) {
  if (!node) return false
  if (node.type === 'Literal') return typeof node.value === 'boolean'
  if (node.type === 'UnaryExpression') return node.operator === '!'
  if (node.type === 'BinaryExpression') {
    return ['===', '!==', '==', '!=', '<', '<=', '>', '>=', 'instanceof', 'in'].includes(
      node.operator,
    )
  }
  if (node.type === 'LogicalExpression') {
    return isBooleanExpression(node.left) && isBooleanExpression(node.right)
  }
  return false
}

const plugin = {
  meta: { name: 'custom' },
  rules: {
    'effect-gen-return': {
      meta: {
        docs: {
          description:
            'Effect.gen is written as `function name() { return Effect.gen(function* () { ... }) }`',
        },
      },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          CallExpression(node) {
            if (effectMember(node.callee) !== 'gen') return
            const [body] = node.arguments
            if (body?.type !== 'FunctionExpression' || !body.generator || body.id) {
              context.report({
                node,
                message:
                  'Write the generator inline and anonymous: `Effect.gen(function* () { ... })`.',
              })
              return
            }
            const outer = outermostPipe(node)
            const owner =
              outer.parent?.type === 'ReturnStatement' ? enclosingFunction(outer.parent) : null
            if (
              owner !== null &&
              (owner.type === 'FunctionDeclaration' || owner.type === 'FunctionExpression')
            ) {
              return
            }
            context.report({
              node,
              message:
                'An Effect program is the return value of a `function`: `export function name(input) { return Effect.gen(function* () { ... }) }`. Neither a const-bound arrow nor an inline argument — the declaration names the program, and the reader finds every step under one `return`.',
            })
          },
        }
      },
    },
    'no-effect-fn': {
      meta: { docs: { description: 'Effect.fn / Effect.fnUntraced never appear' } },
      create(context) {
        return {
          MemberExpression(node) {
            const name = effectMember(node)
            if (name === 'fn' || name === 'fnUntraced') {
              context.report({
                node,
                message: `\`Effect.${name}\` hides the function behind a factory call. Write \`export function name(input) { return Effect.gen(function* () { ... }) }\` instead.`,
              })
            }
          },
        }
      },
    },
    // Purpose: `src/context` is the one place a `Context` service is declared. Anywhere else a
    //          function is given what it needs as an argument, or reads a service of that layer.
    // NG:      import { Context, Effect } from 'effect'             // outside src/context
    // NG:      import * as Context from 'effect/Context'
    // OK:      function fmt(input: string, config: FormatConfig) { ... }
    // OK:      const write = yield* WriteOptions                    // from '../context/index.js'
    'no-effect-context': {
      meta: { docs: { description: '`Context` of effect is imported only in `src/context`' } },
      create(context) {
        return {
          ImportDeclaration(node) {
            const source = node.source.value
            const named =
              source === 'effect' &&
              node.specifiers.some(
                (specifier) =>
                  specifier.type === 'ImportSpecifier' && specifier.imported.name === 'Context',
              )
            if (named || source === 'effect/Context') {
              context.report({
                node,
                message:
                  'A `Context` service is declared in `src/context` only. Take the value as a parameter, or read a service of that layer.',
              })
            }
          },
        }
      },
    },
    // Purpose: a function of `utils` stands alone, so it can be read and tested by itself: the
    //          module imports nothing, declares nothing but exported functions, and none of
    //          them calls another. A function that needs a constant or another function is a
    //          `helper`.
    // NG:      import { parseSync } from 'oxc-parser'
    // NG:      const CACHE = new Map<string, string>()
    // NG:      export function makeRouterName(path: string) { return words(path).map(capitalize).join('') }
    // OK:      export function capitalize(text: string) { return `${text.charAt(0).toUpperCase()}${text.slice(1)}` }
    'standalone-function': {
      meta: { docs: { description: 'a function of `utils` depends on nothing of the project' } },
      create(context) {
        const names = new Set()
        return {
          Program(node) {
            for (const statement of node.body) {
              if (statement.type === 'ImportDeclaration') {
                context.report({
                  node: statement,
                  message:
                    '`utils` imports nothing: a function that needs a constant or another module belongs in `helper`.',
                })
              } else if (
                statement.type === 'ExportNamedDeclaration' &&
                statement.declaration?.type === 'FunctionDeclaration'
              ) {
                names.add(statement.declaration.id.name)
              } else {
                context.report({
                  node: statement,
                  message:
                    '`utils` declares only exported functions: a function that needs a module-level constant or a private function belongs in `helper`.',
                })
              }
            }
          },
          Identifier(node) {
            if (!names.has(node.name)) return
            const { parent } = node
            if (parent.type === 'FunctionDeclaration' && parent.id === node) return
            if (
              parent.type === 'MemberExpression' &&
              parent.property === node &&
              !parent.computed
            ) {
              return
            }
            if (parent.type === 'Property' && parent.key === node && !parent.shorthand) return
            const owner = context.sourceCode
              .getAncestors(node)
              .find(
                (ancestor) =>
                  ancestor.type === 'FunctionDeclaration' &&
                  ancestor.parent.type !== 'BlockStatement',
              )
            // A function may call itself: that is still one function.
            if (owner?.id.name === node.name) return
            context.report({
              node,
              message: `\`${node.name}\` is another function of \`utils\`: a function that calls one belongs in \`helper\`.`,
            })
          },
        }
      },
    },
    // Purpose: what stands alone is tested alone. A module of `utils` or `helper` is reached
    //          by every generator, so a test through one of them covers the path that one takes.
    // NG:      src/helper/syntax.ts               <- no src/helper/syntax.test.ts
    // OK:      src/utils/index.ts, src/utils/index.test.ts
    'require-test-file': {
      meta: { docs: { description: 'a module has its test file beside it' } },
      create(context) {
        const filename = filenameOf(context)
        if (isTestPath(filename) || !filename.endsWith('.ts')) return {}
        return {
          Program(node) {
            const test = filename.replace(/\.ts$/u, '.test.ts')
            // oxlint-disable-next-line node/no-sync -- a rule visitor is synchronous; oxlint cannot await it
            if (existsSync(test)) return
            context.report({
              node,
              message: `\`${path.basename(filename)}\` has no test: write \`${path.basename(test)}\` beside it.`,
            })
          },
        }
      },
    },
    // Purpose: an exported function says what it answers. Its name is what a caller types, the
    //          block above it is what a caller relies on.
    // NG:      export function makeRouter(router: string, procedures: readonly string[]) { ... }
    // OK:      /** The router file of `router`: `t` and the router of its procedures. */
    //          export function makeRouter(router: string, procedures: readonly string[]) { ... }
    'documented-export': {
      meta: { docs: { description: 'an exported function has a JSDoc block' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          ExportNamedDeclaration(node) {
            const { declaration } = node
            if (declaration?.type !== 'FunctionDeclaration') return
            const documented = context.sourceCode
              .getCommentsBefore(node)
              .some((comment) => comment.type === 'Block' && comment.value.startsWith('*'))
            if (documented) return
            context.report({
              node: declaration.id ?? node,
              message: `\`${declaration.id?.name}\` is exported without a JSDoc block: say what it returns, and what a caller must know to call it.`,
            })
          },
        }
      },
    },
    'no-effect-flatmap': {
      meta: {
        docs: {
          description: 'Effect.flatMap/andThen never appear — write straight-line Effect.gen',
        },
      },
      create(context) {
        return {
          MemberExpression(node) {
            const name = effectMember(node)
            if (name === 'flatMap' || name === 'andThen') {
              context.report({
                node,
                message: `\`Effect.${name}\` buries the control flow one closure deep. Write the step as a plain \`yield*\` inside \`Effect.gen\`, with failures as early-return guards.`,
              })
            }
          },
        }
      },
    },
    'function-declaration': {
      meta: { docs: { description: 'module-level functions are function declarations' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          Program(node) {
            const declarators = node.body
              .map((statement) => declarationOf(statement))
              .filter((declaration) => declaration?.type === 'VariableDeclaration')
              .flatMap((declaration) => declaration.declarations)
              .filter(
                (declarator) =>
                  declarator.id.type === 'Identifier' &&
                  !declarator.id.typeAnnotation &&
                  (declarator.init?.type === 'ArrowFunctionExpression' ||
                    declarator.init?.type === 'FunctionExpression'),
              )
            for (const declarator of declarators) {
              context.report({
                node: declarator.id,
                message: `Declare \`${declarator.id.name}\` as \`function ${declarator.id.name}(...) { ... }\`. A named declaration reads as what it is, hoists, and shows up by name in stack traces; an anonymous function bound to a const is only warranted when the const carries a contextual type annotation.`,
              })
            }
          },
        }
      },
    },
    // Purpose: keep a short step where it is used. A private function whose body is three
    //          lines or fewer and that is named in one place gives the reader a jump and
    //          nothing else, whether it is one expression or a statement and a return. What a
    //          comment above it said is said above the expression. A type guard narrows only as
    //          a function, and an Effect program is a named function by `effect-gen-return`.
    // NG:      function makeFullPath(base: string, path: string) { return `${base}${path}` }
    //          const fullPath = makeFullPath(options.basePath, samplePath)
    // NG:      /** Headers curl sets by itself. */
    //          function isReservedHeader(name: string) { return RESERVED.includes(name) }
    //          headers.filter(isReservedHeader)
    // OK:      const fullPath = `${options.basePath}${samplePath}`
    // OK:      // Headers curl sets by itself.
    //          headers.filter((name) => RESERVED.includes(name))
    // OK:      function isParameter(value: unknown): value is Parameter { return isRecord(value) }
    // OK:      function load(path: string) { return Effect.gen(function* () { ... }) }
    'no-single-use-wrapper': {
      meta: {
        docs: {
          description: 'a short private function used once is written inline',
        },
      },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        const wrappers = new Map()
        const uses = new Map()
        return {
          Program(node) {
            for (const statement of node.body) {
              if (isShortWrapper(statement)) {
                wrappers.set(statement.id.name, statement.id)
              }
            }
          },
          Identifier(node) {
            if (!isBindingReference(node)) return
            uses.set(node.name, (uses.get(node.name) ?? 0) + 1)
          },
          'Program:exit'() {
            for (const [name, id] of wrappers) {
              if (uses.get(name) === 1) {
                context.report({
                  node: id,
                  message: `\`${name}\` is short and is used in one place: write it there. What the name or its comment says goes in a comment above the expression.`,
                })
              }
            }
          },
        }
      },
    },
    // Purpose: keep a type that is one short line where it is used, as `no-single-use-wrapper`
    //          keeps an expression. A private alias named in one place gives the reader a
    //          jump and nothing else, with or without a comment above it.
    // NG:      type Style = { readonly fullySpecified: boolean }
    //          function writeFile(path: string, style: Style) { ... }
    // OK:      function writeFile(path: string, style: { readonly fullySpecified: boolean }) { ... }
    'no-single-use-type': {
      meta: { docs: { description: 'a short private type used once is written inline' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        const aliases = new Map()
        const uses = new Map()
        return {
          Program(node) {
            const short = node.body.filter(
              (statement) =>
                statement.type === 'TSTypeAliasDeclaration' &&
                !statement.typeParameters &&
                isShort(statement.typeAnnotation.loc),
            )
            for (const statement of short) aliases.set(statement.id.name, statement.id)
          },
          Identifier(node) {
            if (node.parent.type === 'TSTypeAliasDeclaration' && node.parent.id === node) return
            if (!isBindingReference(node)) return
            uses.set(node.name, (uses.get(node.name) ?? 0) + 1)
          },
          'Program:exit'() {
            for (const [name, id] of aliases) {
              if (uses.get(name) === 1) {
                context.report({
                  node: id,
                  message: `\`${name}\` is one short type and is used in one place: write the type there.`,
                })
              }
            }
          },
        }
      },
    },
    // Purpose: keep a short value where it is used, as `no-single-use-wrapper` keeps a step. A
    //          private constant of three lines or fewer that is named in one place gives the
    //          reader a jump and nothing else; what its comment said goes above the expression.
    //          A number keeps its name: a bare one says nothing (`no-magic-numbers`).
    // NG:      const METHODS = ['get', 'put', 'post', 'delete', 'patch']
    //          METHODS.flatMap((method) => ...)
    // OK:      ['get', 'put', 'post', 'delete', 'patch'].flatMap((method) => ...)
    // OK:      const MAX_FILES = 256
    'no-single-use-constant': {
      meta: { docs: { description: 'a short private constant used once is written inline' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        const constants = new Map()
        const uses = new Map()
        return {
          Program(node) {
            const short = node.body.filter(
              (statement) =>
                statement.type === 'VariableDeclaration' &&
                statement.declarations.length === 1 &&
                statement.declarations[0].id.type === 'Identifier' &&
                statement.declarations[0].init &&
                typeof statement.declarations[0].init.value !== 'number' &&
                isShort(statement.loc),
            )
            for (const { declarations } of short) {
              constants.set(declarations[0].id.name, declarations[0].id)
            }
          },
          Identifier(node) {
            if (node.parent.type === 'VariableDeclarator' && node.parent.id === node) return
            if (!isBindingReference(node)) return
            uses.set(node.name, (uses.get(node.name) ?? 0) + 1)
          },
          'Program:exit'() {
            for (const [name, id] of constants) {
              if (uses.get(name) === 1) {
                context.report({
                  node: id,
                  message: `\`${name}\` is short and is used in one place: write the value there. What the name or its comment says goes in a comment above the expression.`,
                })
              }
            }
          },
        }
      },
    },
    // Purpose: keep a value a value. A private function that takes nothing returns the same
    //          thing every time it is called: it is a const, or the expression where it is used.
    //          An Effect program is a named function by `effect-gen-return`.
    // NG:      function makeSplitFilter() { return Schema.makeFilter(...) }
    //          Schema.Struct(fields).check(makeSplitFilter())
    // OK:      const splitFilter = Schema.makeFilter(...)
    // OK:      function load() { return Effect.gen(function* () { ... }) }
    'no-constant-function': {
      meta: { docs: { description: 'a private function that takes nothing is a const' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          Program(node) {
            const constants = node.body.filter((statement) => {
              if (statement.type !== 'FunctionDeclaration' || statement.params.length > 0) {
                return false
              }
              const last = statement.body.body.at(-1)
              if (last?.type !== 'ReturnStatement' || !last.argument) return true
              const source = pipeSource(last.argument)
              return !(source.type === 'CallExpression' && effectMember(source.callee) === 'gen')
            })
            for (const statement of constants) {
              context.report({
                node: statement.id,
                message: `\`${statement.id.name}\` takes nothing, so it is a value: declare it as a const, or write the expression where it is used.`,
              })
            }
          },
        }
      },
    },
    // Purpose: name a value of a package where it is used. A module-level constant that only
    //          renames an import is one more name for the same thing.
    // NG:      export const fileSystemLayer = NodeFileSystem.layer
    // OK:      Effect.provide(NodeFileSystem.layer)
    'no-import-alias': {
      meta: { docs: { description: 'a module-level constant does not rename an import' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          Program(node) {
            const imported = new Set(
              node.body.flatMap((statement) =>
                statement.type === 'ImportDeclaration'
                  ? statement.specifiers.map((specifier) => specifier.local.name)
                  : [],
              ),
            )
            const renames = node.body
              .map((statement) => declarationOf(statement))
              .filter((declaration) => declaration?.type === 'VariableDeclaration')
              .flatMap((declaration) => declaration.declarations)
              .filter((declarator) => {
                if (declarator.id.type !== 'Identifier' || declarator.id.typeAnnotation) {
                  return false
                }
                const root = memberRoot(declarator.init)
                return root?.type === 'Identifier' && imported.has(root.name)
              })
            for (const declarator of renames) {
              context.report({
                node: declarator.id,
                message: `\`${declarator.id.name}\` only renames \`${context.sourceCode.getText(declarator.init)}\`: write that where it is used.`,
              })
            }
          },
        }
      },
    },
    // Purpose: keep a missing value missing. An empty string in its place hands the question
    //          to whoever reads it next, who can no longer tell the two apart.
    // NG:      const basePath = config.basePath ?? ''
    // OK:      const { basePath } = config   // and ask `basePath !== undefined` where it is read
    'no-empty-string-fallback': {
      meta: { docs: { description: 'a missing value is not turned into an empty string' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          LogicalExpression(node) {
            if (node.operator !== '??') return
            if (node.right.type !== 'Literal' || node.right.value !== '') return
            context.report({
              node: node.right,
              message:
                "Do not replace a missing value with `''`. Ask for it where it is read (`value !== undefined`), or pass it on as it is so the receiver handles it by type.",
            })
          },
        }
      },
    },
    'no-effect-run': {
      meta: { docs: { description: 'Effect runners appear only at a boundary' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          MemberExpression(node) {
            const name = effectMember(node)
            if (name === null || !EFFECT_RUNNERS.has(name)) return
            context.report({
              node,
              message: `\`Effect.${name}\` ends the program here. Return the Effect instead and let the caller run it — the only places that may run one are where an Effect meets something that is not one (the tests), and those are exempted by path.`,
            })
          },
        }
      },
    },
    'effect-promise-import': {
      meta: { docs: { description: '`Effect.promise` only wraps a dynamic import' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          CallExpression(node) {
            if (effectMember(node.callee) !== 'promise') return
            const [thunk] = node.arguments
            const body = FUNCTION_TYPES.has(thunk?.type) ? thunk.body : null
            if (isDynamicImport(body)) return
            context.report({
              node,
              message:
                '`Effect.promise` promises the promise cannot reject: a rejection becomes a defect, which `orElse`, `catch` and `mapError` all walk straight past. Only a dynamic `import()` of a bundled sibling is that safe. Use `Effect.tryPromise` so the failure lands in the error channel.',
            })
          },
        }
      },
    },
    'type-pascal-case': {
      meta: { docs: { description: 'a type alias is PascalCase' } },
      create(context) {
        return {
          TSTypeAliasDeclaration(node) {
            if (!node.id || /^[A-Z][A-Za-z0-9]*$/u.test(node.id.name)) return
            context.report({
              node: node.id,
              message: `Name the type \`${node.id.name}\` in PascalCase, the way every other type here is written.`,
            })
          },
        }
      },
    },
    // Purpose: keep one casing for bindings: no snake_case and no stray underscores.
    // NG:      const schema_name = toName(ref)
    // NG:      function load(path_: string) { ... }
    // OK:      const schemaName = toName(ref)
    // OK:      const UserSchema = z.object({})   // PascalCase for a schema or a class
    // OK:      const MAX_DEPTH = 10              // UPPER_SNAKE_CASE for a module constant
    'identifier-case': {
      meta: { docs: { description: 'bindings are camelCase, PascalCase or UPPER_SNAKE_CASE' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        function check(identifiers) {
          // camelCase, PascalCase or UPPER_SNAKE_CASE. A leading `_` marks a binding that is
          // taken out of a rest pattern and not read, and a leading `$` is how OpenAPI spells
          // `$ref`.
          const cased =
            /^[_$]?(?:[a-z][A-Za-z0-9]*|[A-Z][A-Za-z0-9]*|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)?$/u
          for (const identifier of identifiers.filter(({ name }) => !cased.test(name))) {
            context.report({
              node: identifier,
              message: `Name \`${identifier.name}\` in camelCase (PascalCase for a schema or a class, UPPER_SNAKE_CASE for a module constant). An underscore inside a name is the casing of another language, and one at either end promises a privacy JavaScript does not keep.`,
            })
          }
        }
        function checkFunction(node) {
          check([...(node.id ? [node.id] : []), ...node.params.flatMap(bindingsOf)])
        }
        return {
          VariableDeclarator(node) {
            check(bindingsOf(node.id))
          },
          FunctionDeclaration: checkFunction,
          FunctionExpression: checkFunction,
          ArrowFunctionExpression: checkFunction,
          CatchClause(node) {
            check(bindingsOf(node.param))
          },
        }
      },
    },
    // Purpose: make shipped code import only what a consumer has installed.
    // NG:      import { describe } from 'vite-plus/test'   // a devDependency, missing at the consumer
    // NG:      import fs from 'fs'                         // a Node built-in without `node:`
    // OK:      import { Effect } from 'effect'             // a dependency in package.json
    // OK:      import fs from 'node:fs'
    'no-undeclared-dependency': {
      meta: { docs: { description: 'shipped code imports only declared dependencies' } },
      create(context) {
        const filename = filenameOf(context)
        if (isTestPath(filename) || !/(?:^|\/)src\//u.test(filename.replaceAll('\\', '/'))) {
          return {}
        }
        function check(source) {
          if (source?.type !== 'Literal' || typeof source.value !== 'string') return
          if (['.', '/', 'node:'].some((prefix) => source.value.startsWith(prefix))) return
          // The package a bare specifier names: `@scope/name/sub` is `@scope/name`.
          const segments = source.value.split('/')
          const name = source.value.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0]
          if (DECLARED.has(name)) return
          context.report({
            node: source,
            message: builtinModules.includes(name)
              ? `Import the Node built-in as \`node:${source.value}\`.`
              : `\`${name}\` is not a \`dependency\` or \`peerDependency\` of package.json, so it is not installed where this package is. Declare it, or keep the import out of \`src\`.`,
          })
        }
        return {
          ImportDeclaration(node) {
            check(node.source)
          },
          ExportNamedDeclaration(node) {
            check(node.source)
          },
          ExportAllDeclaration(node) {
            check(node.source)
          },
          ImportExpression(node) {
            check(node.source)
          },
        }
      },
    },
    // Purpose: make a test compare the whole value, so a regression in the rest cannot pass.
    // NG:      expect(code.includes('z.string()')).toBe(true)
    // NG:      expect(result).toStrictEqual(expect.objectContaining({ ok: true }))
    // OK:      expect(code).toBe("export const NameSchema = z.string()")
    'no-partial-assertion': {
      meta: { docs: { description: 'a test compares the whole value' } },
      create(context) {
        if (!isTestPath(filenameOf(context))) return {}
        return {
          CallExpression(node) {
            if (node.callee.type === 'Identifier' && node.callee.name === 'expect') {
              const question = partialQuestionOf(node.arguments[0])
              if (question) {
                context.report({
                  node,
                  message: `\`expect(value.${question}(...))\` checks one part of the value and lets a regression in the rest pass. Compare the whole value with toBe / toStrictEqual.`,
                })
              }
              return
            }
            const name =
              node.callee.type === 'MemberExpression' &&
              node.callee.object.type === 'Identifier' &&
              node.callee.object.name === 'expect' &&
              node.callee.property.type === 'Identifier'
                ? node.callee.property.name
                : null
            if (name && ASYMMETRIC_MATCHERS.has(name)) {
              context.report({
                node,
                message: `\`expect.${name}(...)\` matches a value it has only partly seen. Write the whole expected value out.`,
              })
            }
          },
        }
      },
    },
    // Purpose: keep a comment from pointing at a Markdown file that does not exist.
    // oxlint-disable-next-line custom/no-dangling-doc-reference -- the NG example names a missing file on purpose
    // NG:      // `as OpenAPI` is allowed (CLAUDE.md type safety #1).   <- no CLAUDE.md
    // OK:      // `as OpenAPI` is the single sanctioned cast in `src`.
    'no-dangling-doc-reference': {
      meta: { docs: { description: 'a comment names only Markdown files that exist' } },
      create(context) {
        const filename = filenameOf(context)
        return {
          Program() {
            const directories = searchDirectoriesOf(filename)
            for (const comment of context.sourceCode.getAllComments()) {
              // A Markdown file named in prose: `README.md`, `../../README.md`,
              // `apps/todo/README.md`. URLs are taken out first: the page a link names is not
              // a file of this repository.
              const text = comment.value.replaceAll(/\bhttps?:\/\/\S+/gu, '')
              const missing = text
                .match(/(?<![\w./-])(?:\.{1,2}\/)?[\w-]+(?:\/[\w.-]+)*\.md(?![\w-])/gu)
                ?.filter(
                  (reference) =>
                    // oxlint-disable-next-line node/no-sync -- a rule visitor is synchronous; oxlint cannot await it
                    !directories.some((directory) => existsSync(path.join(directory, reference))),
                )
              for (const reference of missing ?? []) {
                context.report({
                  loc: comment.loc,
                  message: `\`${reference}\` does not exist beside this file or in any directory above it. Write the reason out here, or name the document that holds it.`,
                })
              }
            }
          },
        }
      },
    },
    'predicate-is-name': {
      meta: { docs: { description: 'a pure boolean predicate reads as a question' } },
      create(context) {
        if (isTestPath(filenameOf(context))) return {}
        return {
          FunctionDeclaration(node) {
            if (!node.id || /^(?:is|has|can)[A-Z]/u.test(node.id.name) || !returnsBoolean(node)) {
              return
            }
            context.report({
              node: node.id,
              message: `\`${node.id.name}\` answers a yes/no question, so name it \`is\`/\`has\`/\`can\` — e.g. \`is${node.id.name[0].toUpperCase()}${node.id.name.slice(1)}\` — and the call site reads as the question it asks.`,
            })
          },
        }
      },
    },
  },
}

// oxlint-disable-next-line import/no-default-export -- oxlint loads a plugin through its default export
export default plugin
