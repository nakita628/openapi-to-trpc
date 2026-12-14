import { describe, expect, it } from 'vite-plus/test'

import {
  bindingNames,
  importDeclarations,
  initializerOf,
  isMethodCall,
  isObjectExpression,
  isPropertyAssignment,
  parseSource,
  textOf,
  variableNames,
  variableStatements,
} from './syntax.js'

const code = `import { initTRPC } from '@trpc/server'
import type { Post } from '../components'

const t = initTRPC.create()
// const commented = 1
export const { a, b: renamed }: Pair = pair, [first] = list
export const postsRouter = t.router({ getPosts: t.procedure.query(() => []) })
function helper() {
  const nested = 'const inString = 1'
  return nested
}
`

describe('parseSource', () => {
  it('reads a module into a tree, with the code it was read from', () => {
    const source = parseSource(code)
    expect(source.code).toBe(code)
    expect(source.errors).toStrictEqual([])
    expect(source.program.body.map((statement) => statement.type)).toStrictEqual([
      'ImportDeclaration',
      'ImportDeclaration',
      'VariableDeclaration',
      'ExportNamedDeclaration',
      'ExportNamedDeclaration',
      'FunctionDeclaration',
    ])
  })

  it('reads TypeScript syntax', () => {
    const source = parseSource('const x = <T,>(value: T) => value satisfies unknown as T')
    expect(source.errors).toStrictEqual([])
    expect(variableNames(source)).toStrictEqual(['x'])
  })

  it('answers a module that does not parse with its errors and an empty tree', () => {
    const source = parseSource('export const postsRouter = t.router({ getPosts: ')
    expect(source.errors).toHaveLength(1)
    expect(source.program.body).toStrictEqual([])
  })
})

describe('textOf', () => {
  it('slices the text of a node, formatting and comments included', () => {
    const source = parseSource('const a = { /* kept */ b:   1 }\nconst c = 2')
    expect(source.program.body.map((statement) => textOf(source, statement))).toStrictEqual([
      'const a = { /* kept */ b:   1 }',
      'const c = 2',
    ])
  })
})

describe('variableStatements', () => {
  it('lists the top-level variable statements, the export keyword in their text', () => {
    expect(variableStatements(parseSource(code)).map(({ text }) => text)).toStrictEqual([
      'const t = initTRPC.create()',
      'export const { a, b: renamed }: Pair = pair, [first] = list',
      'export const postsRouter = t.router({ getPosts: t.procedure.query(() => []) })',
    ])
  })
})

describe('bindingNames', () => {
  it('names a destructuring by its pattern, without the type annotation', () => {
    const source = parseSource(code)
    expect(
      variableStatements(source).map(({ declaration }) => bindingNames(source, declaration)),
    ).toStrictEqual([['t'], ['{ a, b: renamed }', '[first]'], ['postsRouter']])
  })
})

describe('variableNames', () => {
  it('lists what the top level declares: nothing of a comment, a string or a nested scope', () => {
    expect(variableNames(parseSource(code))).toStrictEqual([
      't',
      '{ a, b: renamed }',
      '[first]',
      'postsRouter',
    ])
  })
})

describe('initializerOf', () => {
  it('answers the initializer of a top-level variable', () => {
    const source = parseSource(code)
    const initializer = initializerOf(source, 'postsRouter')
    expect(initializer === undefined ? undefined : textOf(source, initializer)).toBe(
      't.router({ getPosts: t.procedure.query(() => []) })',
    )
  })

  it.each(['nested', 'commented', 'missing', 'helper'])(
    'answers nothing for %j, which is no top-level variable',
    (name) => {
      expect(initializerOf(parseSource(code), name)).toBeUndefined()
    },
  )

  it('answers nothing for a variable declared without an initializer', () => {
    expect(initializerOf(parseSource('let later: string'), 'later')).toBeUndefined()
  })
})

describe('importDeclarations', () => {
  it('lists the import declarations in source order', () => {
    const source = parseSource(code)
    expect(importDeclarations(source).map((decl) => textOf(source, decl))).toStrictEqual([
      "import { initTRPC } from '@trpc/server'",
      "import type { Post } from '../components'",
    ])
  })
})

/** The initializer of `const x = …`, to ask a predicate about. */
function expression(text: string) {
  return initializerOf(parseSource(`const x = ${text}`), 'x')
}

describe('isObjectExpression', () => {
  it.each([
    ['{}', true],
    ['{ a: 1 }', true],
    ['[]', false],
    ['({})', false],
    ['f({})', false],
  ])('answers for %j: %j', (text, expected) => {
    expect(isObjectExpression(expression(text))).toBe(expected)
  })

  it('answers false for no node', () => {
    expect(isObjectExpression(undefined)).toBe(false)
  })
})

describe('isPropertyAssignment', () => {
  it('takes `key: value` alone: no shorthand, method, accessor or spread', () => {
    const object = expression("{ a: 1, 'b': 2, [c]: 3, d, e() {}, get f() { return 1 }, ...g }")
    expect(
      isObjectExpression(object)
        ? object.properties.map((property) => isPropertyAssignment(property))
        : [],
    ).toStrictEqual([true, true, true, false, false, false, false])
  })
})

describe('isMethodCall', () => {
  it.each([
    ['t.procedure.query(() => [])', true],
    ['t.procedure.input<Input>(schema)', true],
    ['query()', false],
    ['t.procedure[method]()', false],
    ['t.procedure?.query()', false],
    ['t.procedure.query', false],
    ['(t.procedure.query())', false],
    ['new t.Procedure()', false],
  ])('answers for %j: %j', (text, expected) => {
    expect(isMethodCall(expression(text))).toBe(expected)
  })

  it('answers false for no node', () => {
    expect(isMethodCall(undefined)).toBe(false)
  })
})
