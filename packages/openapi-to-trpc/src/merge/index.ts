import type { ImportDeclaration, Node, ObjectExpression, ObjectProperty } from 'oxc-parser'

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
} from '../helper/syntax.js'
import type { Source } from '../helper/syntax.js'
import { applyEdits, skipTrivia } from '../utils/index.js'

const RESOLVERS = new Set(['query', 'mutation', 'subscription'])

/** The procedure calls the generator owns: they come from the OpenAPI document. */
const CONTRACT = ['input', 'output'] as const

type Edit = { readonly start: number; readonly end: number; readonly text: string }

/** The object literal passed to `t.router(...)`, and the file it is in. */
type Router = { readonly source: Source; readonly object: ObjectExpression }

type Procedure = {
  readonly name: string
  readonly property: ObjectProperty
  /** Where a missing `.input()` / `.output()` goes: right before `.query(…)`. */
  readonly resolverStart: number
  /** The `.input(…)` / `.output(…)` links of the chain and their ranges in the file. */
  readonly contract: ReadonlyMap<string, Edit>
}

/**
 * Regenerate a router file without losing hand-written code. The existing file is edited in
 * place, the way hono-takibi merges its handler files:
 *
 * - Procedures in both: the `.input()` / `.output()` calls are replaced by the generated ones;
 *   the resolver, the procedure it builds on (`t.procedure` or one with middleware), `.use()`,
 *   `.meta()` and comments are kept
 * - Procedures only in the generated router: added with the `NOT_IMPLEMENTED` stub
 * - Procedures only in the existing router: removed (the operation left the document); any other
 *   entry of the router object (a nested router, a spread) is kept
 * - Imports of a generated component module (`components`): replaced by the generated imports, so
 *   a schema that left the document does not stay behind as an import of a name the module no
 *   longer exports
 * - Imports of any other module the generator imports (a library: `@trpc/server`, `zod`,
 *   `effect`): the generated imports, plus the names the file imports from it itself
 *   (`Effect`, `TRPCError`)
 * - Everything else: kept. A file without the generated router gets the generated declarations it
 *   does not already have appended.
 *
 * The trees are read for positions and names only; every piece of text that is kept or moved is
 * sliced from the source, so comments and formatting survive. A file that does not parse has an
 * empty tree, in which the router and every import look missing: it is returned exactly as it
 * is, and merged on the run after the edit that broke it is fixed.
 */
export function mergeRouter(
  existing: string,
  generated: string,
  components: readonly string[],
): string {
  const next = parseSource(generated)
  const name = variableNames(next).find((declared) => declared.endsWith('Router'))
  const nextRouter = name === undefined ? undefined : findRouter(next, name)
  if (name === undefined || nextRouter === undefined) return generated
  const prev = parseSource(existing)
  if (prev.errors.length > 0) return existing
  const prevRouter = findRouter(prev, name)
  const managed = new Set(importDeclarations(next).map((decl) => decl.source.value))
  const body = applyEdits(existing, [
    ...importDeclarations(prev)
      .filter((decl) => managed.has(decl.source.value))
      .map((decl) => ({ start: decl.start, end: decl.end, text: '' })),
    ...(prevRouter === undefined
      ? [appendMissing(prev, next)]
      : mergeProcedures(prevRouter, nextRouter)),
  ])
  return `${mergeImports(prev, next, components).join('\n')}\n${body}`
}

/**
 * The import lines of the merged file: the generated imports, with the names the existing file
 * imports itself from a library listed beside the generated ones, and a line for each default
 * or namespace import of its own.
 */
function mergeImports(prev: Source, next: Source, components: readonly string[]) {
  const imports = importDeclarations(next)
  const generatedModules = new Set(components)
  const kept = [...new Set(imports.map((decl) => decl.source.value))]
    .filter((module) => !generatedModules.has(module))
    .map((module) => [module, findOwnImports(prev, next, module)] as const)
  const own = new Map(kept)
  // The names go into the first generated import of the module that lists names.
  const extended = new Set(
    kept.flatMap(([module]) => {
      const first = imports.find((decl) => isNamedImportOf(decl, module))
      return first === undefined ? [] : [first]
    }),
  )
  return [
    ...imports.map((decl) => {
      const names = own.get(decl.source.value)?.names ?? []
      return extended.has(decl) && names.length > 0
        ? addNames(next, decl, names)
        : textOf(next, decl)
    }),
    ...kept.flatMap(([module, { names }]) =>
      names.length > 0 && !imports.some((decl) => isNamedImportOf(decl, module))
        ? [`import {${names.join(',')}} from '${module}'`]
        : [],
    ),
    ...kept.flatMap(([, { lines }]) => lines),
  ]
}

function isTypeOnly(node: { readonly importKind?: 'value' | 'type' }) {
  return node.importKind === 'type'
}

/** Whether `decl` imports names (`import {a,b} from`) from `module`, and not as types only. */
function isNamedImportOf(decl: ImportDeclaration, module: string) {
  return (
    decl.source.value === module &&
    !isTypeOnly(decl) &&
    decl.specifiers.some((spec) => spec.type === 'ImportSpecifier')
  )
}

/**
 * What the existing file imports from `module` on its own, beyond the generated imports: the
 * names to list next to the generated ones (`type` kept), and a line for each default or
 * namespace import. A name the generated imports bind already is theirs.
 */
function findOwnImports(prev: Source, next: Source, module: string) {
  const generated = new Set(
    importDeclarations(next)
      .filter((decl) => decl.source.value === module)
      .flatMap((decl) => decl.specifiers.map((spec) => spec.local.name)),
  )
  const own = importDeclarations(prev)
    .filter((decl) => decl.source.value === module)
    .flatMap((decl) => decl.specifiers.map((spec) => ({ decl, spec })))
    .filter(({ spec }) => !generated.has(spec.local.name))
  const names = new Map(
    own.flatMap(({ decl, spec }) => {
      if (spec.type !== 'ImportSpecifier') return []
      const text = textOf(prev, spec)
      return [[spec.local.name, isTypeOnly(decl) && !isTypeOnly(spec) ? `type ${text}` : text]]
    }),
  )
  const lines = new Map(
    own.flatMap(({ decl, spec }) => {
      if (spec.type === 'ImportSpecifier') return []
      const type = isTypeOnly(decl) ? 'type ' : ''
      const binding =
        spec.type === 'ImportNamespaceSpecifier' ? `* as ${spec.local.name}` : spec.local.name
      return [[spec.local.name, `import ${type}${binding} from '${module}'`]]
    }),
  )
  return { names: [...names.values()], lines: [...lines.values()] }
}

/** The text of a generated named import with `names` listed after its own. */
function addNames(source: Source, decl: ImportDeclaration, names: readonly string[]) {
  const text = textOf(source, decl)
  const last = decl.specifiers.findLast((spec) => spec.type === 'ImportSpecifier')
  if (last === undefined) return text
  const at = last.end - decl.start
  return `${text.slice(0, at)},${names.join(',')}${text.slice(at)}`
}

/**
 * The names a router file declares at its top level, where `mergeRouter` looks for the router:
 * a name in a comment, a string or a nested scope is not one.
 */
export function declaredNames(code: string): readonly string[] {
  return variableNames(parseSource(code))
}

/** The object literal passed to `t.router(...)` by the `name` declaration. */
function findRouter(source: Source, name: string): Router | undefined {
  const call = initializerOf(source, name)
  const [object] = call?.type === 'CallExpression' ? call.arguments : []
  return isObjectExpression(object) ? { source, object } : undefined
}

/** The generated statements (`t`, the router) whose names the existing file does not declare. */
function appendMissing(prev: Source, next: Source): Edit {
  const declared = new Set(variableNames(prev))
  const missing = variableStatements(next)
    .filter(({ declaration }) =>
      bindingNames(next, declaration).some((name) => !declared.has(name)),
    )
    .map(({ text }) => `\n\n${text}`)
  const end = prev.code.length
  return { start: end, end, text: missing.join('') }
}

/** The name of a property as its source spells it: `getPosts`, `'get-posts'`, `[key]`. */
function nameOf(source: Source, property: ObjectProperty) {
  const key = textOf(source, property.key)
  return property.computed ? `[${key}]` : key
}

/** Where the comma that follows `property` ends, if one does. */
function commaEnd({ source }: Router, property: Node) {
  const next = skipTrivia(source.code, property.end)
  return source.code.charAt(next) === ',' ? next + 1 : undefined
}

/**
 * Where the trivia before `property` begins: the end of the comma before it, or of the brace
 * that opens the object, so that removing the property takes its comments with it.
 */
function fullStart(router: Router, property: ObjectExpression['properties'][number]) {
  const previous = router.object.properties[router.object.properties.indexOf(property) - 1]
  const opened = router.object.start + 1
  return previous === undefined ? opened : (commaEnd(router, previous) ?? opened)
}

function mergeProcedures(prev: Router, next: Router): readonly Edit[] {
  const generated = new Map(findProcedures(next).map((procedure) => [procedure.name, procedure]))
  const procedures = findProcedures(prev)
  const removed = new Set<ObjectExpression['properties'][number]>(
    procedures
      .filter((procedure) => !generated.has(procedure.name))
      .map((procedure) => procedure.property),
  )
  const names = new Set(
    prev.object.properties.flatMap((property) =>
      isPropertyAssignment(property) ? [nameOf(prev.source, property)] : [],
    ),
  )
  const added = [...generated.values()]
    .filter((procedure) => !names.has(procedure.name))
    .map((procedure) => textOf(next.source, procedure.property))
  const last = prev.object.properties.findLast((property) => !removed.has(property))
  const separator = last !== undefined && commaEnd(prev, last) === undefined ? ',' : ''
  const close = prev.object.end - 1
  return [
    ...Array.from(removed, (property) => ({
      start: fullStart(prev, property),
      end: commaEnd(prev, property) ?? property.end,
      text: '',
    })),
    ...procedures.flatMap((procedure) => {
      const update = generated.get(procedure.name)
      return update === undefined ? [] : updateContract(procedure, update)
    }),
    ...(added.length > 0
      ? [{ start: close, end: close, text: `${separator}${added.join(',')}` }]
      : []),
  ]
}

/** Replace, remove or add the `.input()` / `.output()` links of an existing procedure. */
function updateContract(prev: Procedure, next: Procedure): readonly Edit[] {
  // A link the generated procedure no longer has is replaced by nothing.
  const replaced = CONTRACT.flatMap((method) => {
    const link = prev.contract.get(method)
    const update = next.contract.get(method)
    return link === undefined ? [] : [{ ...link, text: update === undefined ? '' : update.text }]
  })
  const missing = CONTRACT.flatMap((method) => {
    const link = next.contract.get(method)
    return prev.contract.has(method) || link === undefined ? [] : [link.text]
  }).join('')
  return missing === ''
    ? replaced
    : [...replaced, { start: prev.resolverStart, end: prev.resolverStart, text: missing }]
}

/** Each `name: <procedure>….query(resolver)` property of a router object. */
function findProcedures({ source, object }: Router): readonly Procedure[] {
  return object.properties.flatMap((property) => {
    if (!isPropertyAssignment(property) || !isMethodCall(property.value)) return []
    const { callee } = property.value
    return RESOLVERS.has(callee.property.name)
      ? [
          {
            name: nameOf(source, property),
            property,
            resolverStart: callee.object.end,
            contract: findContract(source, callee.object),
          },
        ]
      : []
  })
}

/**
 * Walks a procedure chain from the resolver down to the procedure it starts from, collecting the
 * contract calls. When a call repeats, the one nearest the start wins: that is where the generator
 * writes it.
 */
function findContract(source: Source, node: Node): ReadonlyMap<string, Edit> {
  if (!isMethodCall(node)) return new Map()
  const nearer = findContract(source, node.callee.object)
  const method = node.callee.property.name
  if (nearer.has(method) || !CONTRACT.some((name) => name === method)) return nearer
  const span = { start: node.callee.object.end, end: node.end }
  return new Map([...nearer, [method, { ...span, text: textOf(source, span) }]])
}
