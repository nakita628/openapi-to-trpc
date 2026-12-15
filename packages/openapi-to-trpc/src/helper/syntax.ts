import { parseSync } from 'oxc-parser'
import type {
  CallExpression,
  Expression,
  ImportDeclaration,
  Node,
  ObjectExpression,
  ObjectProperty,
  Program,
  Span,
  StaticMemberExpression,
  VariableDeclaration,
} from 'oxc-parser'

/**
 * A parsed TypeScript module. The tree is read for positions, names and kinds only: the text of
 * a node is sliced from `code` by its position, so what is written back is the source as it
 * was, comments and formatting included.
 *
 * `errors` is what stopped the parser. A module that does not parse has an empty tree, as the
 * parser recovers nothing past a syntax error; a caller that reads a file a hand edit may have
 * broken asks for the errors, and leaves such a file alone.
 */
export type Source = {
  readonly code: string
  readonly program: Program
  readonly errors: readonly string[]
  /** The block comments of the module, in source order: a line comment is not one. */
  readonly comments: readonly Span[]
}

/** Parses a TypeScript module; one that does not parse comes back with its `errors`. */
export function parseSource(code: string): Source {
  // oxlint-disable-next-line node/no-sync -- parses a string in memory; nothing is read or awaited
  const { program, errors, comments } = parseSync('module.ts', code, {
    lang: 'ts',
    sourceType: 'module',
  })
  return {
    code,
    program,
    errors: errors.map((error) => error.message),
    comments: comments.filter((comment) => comment.type === 'Block'),
  }
}

/** The text of a node as its source has it, sliced by position. */
export function textOf(source: Source, node: Span): string {
  return source.code.slice(node.start, node.end)
}

/**
 * A top-level `const` / `let` / `var` statement, exported or not. The `export` keyword belongs
 * to the statement, so `text` covers it.
 */
export type VariableStatement = {
  readonly declaration: VariableDeclaration
  readonly text: string
}

function variableDeclarationOf(statement: Program['body'][number]): VariableDeclaration | null {
  if (statement.type === 'VariableDeclaration') return statement
  if (
    statement.type === 'ExportNamedDeclaration' &&
    statement.declaration?.type === 'VariableDeclaration'
  ) {
    return statement.declaration
  }
  return null
}

/** The top-level variable statements of a module, in source order. */
export function variableStatements(source: Source): readonly VariableStatement[] {
  return source.program.body.flatMap((statement) => {
    const declaration = variableDeclarationOf(statement)
    return declaration === null ? [] : [{ declaration, text: textOf(source, statement) }]
  })
}

/**
 * The name each declarator of a statement binds, as its source spells it: the identifier, or
 * the whole pattern of a destructuring, without the type annotation.
 */
export function bindingNames(source: Source, declaration: VariableDeclaration): readonly string[] {
  return declaration.declarations.map(({ id }) =>
    id.type === 'Identifier'
      ? id.name
      : source.code.slice(id.start, id.typeAnnotation?.start ?? id.end).trimEnd(),
  )
}

/** The names the top-level variable declarations of a module bind, in source order. */
export function variableNames(source: Source): readonly string[] {
  return variableStatements(source).flatMap(({ declaration }) => bindingNames(source, declaration))
}

/** The initializer of the top-level variable `name`, if it is declared with one. */
export function initializerOf(source: Source, name: string): Expression | undefined {
  return (
    variableStatements(source)
      .flatMap(({ declaration }) => declaration.declarations)
      .find(({ id }) => id.type === 'Identifier' && id.name === name)?.init ?? undefined
  )
}

/** The import declarations of a module, in source order. */
export function importDeclarations(source: Source): readonly ImportDeclaration[] {
  return source.program.body.filter((statement) => isImportDeclaration(statement))
}

function isImportDeclaration(node: Node): node is ImportDeclaration {
  return node.type === 'ImportDeclaration'
}

/** Whether `node` is an object literal. */
export function isObjectExpression(node: Node | undefined): node is ObjectExpression {
  return node?.type === 'ObjectExpression'
}

/** `key: value` of an object literal: no shorthand, no method, no accessor and no spread. */
export function isPropertyAssignment(node: Node): node is ObjectProperty {
  return node.type === 'Property' && node.kind === 'init' && !node.method && !node.shorthand
}

/** `object.name(…)`, a call of a member read by name. */
export type MethodCall = CallExpression & { readonly callee: StaticMemberExpression }

/** Whether `node` is `object.name(…)`: neither `object[name](…)` nor `object?.name(…)`. */
export function isMethodCall(node: Node | undefined): node is MethodCall {
  return (
    node?.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    !node.callee.computed &&
    node.callee.property.type === 'Identifier'
  )
}
