import type {
  Expression,
  ImportDeclaration,
  Node,
  ObjectExpression,
  ObjectProperty,
} from 'oxc-parser'

import { HTTP_METHODS } from '../constants/index.js'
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

/** The procedure calls the generator owns: they come from the OpenAPI document. */
const CONTRACT = ['input', 'output'] as const

/**
 * The comment the generator writes above a procedure: the operation it is, by the method and the
 * path of the document (`/** GET /users/{id} *\/`). The path is one word, as the generator spells
 * it, so a sentence of the user's that starts with a method is not taken for one. A formatter
 * may spread it over lines (`/**\n * GET /users/{id}\n *\/`): that is the same comment.
 */
const OPERATION = new RegExp(
  String.raw`^/\*\*\s*(?:\*\s+)?(?<operation>(?:${HTTP_METHODS.join('|').toUpperCase()}) /\S*?)\s*\*/$`,
  'u',
)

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
  /** The comment above the procedure that names its operation, when one does. */
  readonly comment: Edit | undefined
  /** The operation that comment names: `GET /users/{id}`. */
  readonly operation: string | undefined
  /**
   * Whether the procedure sits in a type-only wrapper (`….query(…) satisfies T`) and names no
   * operation: the user's, kept when no generated procedure pairs with it.
   */
  readonly owned: boolean
}

/**
 * Regenerate a router file without losing hand-written code. The existing file is edited in
 * place, the way hono-takibi merges its handler files:
 *
 * - Procedures in both: the `.input()` / `.output()` calls are replaced by the generated ones;
 *   the resolver, the procedure it builds on (`t.procedure` or one with middleware), `.use()`,
 *   `.meta()` and comments are kept. A procedure is the generated one of the same operation, by
 *   the comment above each that names it (`/** GET /users/{id} *\/`), and takes its name: the
 *   numbering of a name that operations share follows their order in the document, so a
 *   resolver stays with its operation when that order changes. A procedure whose comment names
 *   no operation of the document, or that has none, is the generated one of the same name, and
 *   is given the comment
 * - Procedures only in the generated router: added with the `NOT_IMPLEMENTED` stub
 * - Procedures only in the existing router: removed when the comment above names an operation
 *   (the operation left the document). A procedure without that comment (a hand-written query or
 *   subscription) and any other entry of the router object (a nested router, a spread) are the
 *   user's, and kept; one whose name a procedure takes now fails the merge
 * - Imports of a generated component module (`components`): replaced by the generated imports, so
 *   a schema that left the document does not stay behind as an import of a name the module no
 *   longer exports
 * - Imports of any other module the generator imports (a library: `@trpc/server`, `zod`,
 *   `effect`): the generated imports, plus the names the file imports from it itself
 *   (`Effect`, `TRPCError`)
 * - A type-only wrapper around a procedure (`….query(…) satisfies T`) is kept, and the procedure
 *   inside it updated when it pairs with a generated one; a wrapped procedure that names no
 *   operation and pairs with none is kept as it is
 * - Everything else: kept. A file without the generated router gets the generated declarations it
 *   does not already have appended.
 *
 * The trees are read for positions and names only; every piece of text that is kept or moved is
 * sliced from the source, so comments and formatting survive. A file that does not parse has an
 * empty tree, in which the router and every import look missing: it is returned exactly as it
 * is, and merged on the run after the edit that broke it is fixed.
 *
 * `shared` are the generated procedures whose name more than one operation spells. Such a name
 * says nothing about the operation, so a procedure of the file that would take one by its name
 * alone, without a comment, is refused: the merge throws a sentence that says what to write.
 */
export function mergeRouter(
  existing: string,
  generated: string,
  components: readonly string[],
  shared: readonly string[] = [],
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
      : mergeProcedures(prevRouter, nextRouter, new Set(shared))),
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

/**
 * The expression a type-only wrapper holds — `satisfies`, `as`, `<T>`, `!` and parentheses —
 * unwrapped to the first node that is none of them. The wrappers stay in the file: the merge
 * edits only what is inside.
 */
function unwrap(node: Expression | undefined): Expression | undefined {
  if (
    node?.type === 'TSSatisfiesExpression' ||
    node?.type === 'TSAsExpression' ||
    node?.type === 'TSTypeAssertion' ||
    node?.type === 'TSNonNullExpression' ||
    node?.type === 'ParenthesizedExpression'
  ) {
    return unwrap(node.expression)
  }
  return node
}

/**
 * The object literal passed to `t.router(...)` by the `name` declaration, through a type-only
 * wrapper (`t.router({...}) satisfies T`).
 */
function findRouter(source: Source, name: string): Router | undefined {
  const call = unwrap(initializerOf(source, name))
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
function nameOf(source: Source, property: Pick<ObjectProperty, 'key' | 'computed'>) {
  const key = textOf(source, property.key)
  return property.computed ? `[${key}]` : key
}

/** Where the comma that follows `property` ends, if one does. */
function commaEnd({ source }: Router, property: Node) {
  const next = skipTrivia(source.code, property.end)
  return source.code.charAt(next) === ',' ? next + 1 : undefined
}

/**
 * Where the trivia before `property` begins — the end of the comma before it, or of the brace
 * that opens the object — so that its comments are read, and go, with it.
 */
function triviaStart(router: Router, property: ObjectExpression['properties'][number]) {
  const { properties } = router.object
  const previous = properties[properties.indexOf(property) - 1]
  const opened = router.object.start + 1
  return previous === undefined ? opened : (commaEnd(router, previous) ?? opened)
}

function mergeProcedures(prev: Router, next: Router, shared: ReadonlySet<string>): readonly Edit[] {
  const generated = findProcedures(next)
  const procedures = findProcedures(prev)
  const isLegacy = !hasOperationComment(prev)
  const pairs = pairProcedures(procedures, generated, shared)
  const removed = new Set<ObjectExpression['properties'][number]>(
    leavingProcedures(procedures, pairs, isLegacy).map((procedure) => procedure.property),
  )
  const names = keptNames(prev, removed, pairs)
  const taken = new Set(pairs.values())
  const added = generated
    .filter((procedure) => !taken.has(procedure) && !names.has(procedure.name))
    .map((procedure) =>
      textOf(next.source, {
        start: procedure.comment?.start ?? procedure.property.start,
        end: procedure.property.end,
      }),
    )
  const last = prev.object.properties.findLast((property) => !removed.has(property))
  const separator = last !== undefined && commaEnd(prev, last) === undefined ? ',' : ''
  const close = prev.object.end - 1
  // Each on a line of its own: a comment that follows a comma on its line is taken for the
  // entry before it. The line the brace closes on is one already.
  const lead =
    separator === '' && /\n[ \t]*$/u.test(prev.source.code.slice(0, close)) ? '' : `${separator}\n`
  return [
    ...Array.from(removed, (property) => ({
      start: triviaStart(prev, property),
      end: commaEnd(prev, property) ?? property.end,
      text: '',
    })),
    ...Array.from(pairs, ([procedure, update]) => [
      ...updateOperation(procedure, update),
      ...updateContract(procedure, update),
    ]).flat(),
    ...(added.length > 0
      ? [{ start: close, end: close, text: `${lead}${added.join(',\n')}` }]
      : []),
  ]
}

/**
 * Whether a comment above an entry of the router names an operation: a file written before 0.5.2
 * has none, and the generator writes one above every procedure it adds, whatever form the user
 * gives the entries.
 */
function hasOperationComment(router: Router) {
  const { source, object } = router
  return object.properties.some((property) => {
    const from = triviaStart(router, property)
    return source.comments.some(
      (span) =>
        span.start >= from && span.end <= property.start && OPERATION.test(textOf(source, span)),
    )
  })
}

/**
 * The procedures of the file that go: those no generated procedure pairs with and whose comment
 * names an operation. One without the comment is the user's (a query or a subscription of their
 * own), and stays. In a router where no entry has the comment (written before 0.5.2) the comment
 * tells nothing, so an unpaired procedure without one fails the merge rather than be removed or
 * kept on a guess. A wrapped procedure without the comment is always the user's.
 */
function leavingProcedures(
  procedures: readonly Procedure[],
  pairs: ReadonlyMap<Procedure, Procedure>,
  isLegacy: boolean,
): readonly Procedure[] {
  const unpaired = procedures.filter((procedure) => !pairs.has(procedure) && !procedure.owned)
  const unsure = unpaired.filter((procedure) => procedure.operation === undefined)
  if (isLegacy && unsure.length > 0) {
    const names = unsure.map((procedure) => procedure.name).join(', ')
    throw new Error(
      `the router has no comment that names an operation (a file written before 0.5.2), so ${names}, which no operation of the document takes, cannot be told apart from a procedure whose operation left the document. Delete the ones whose operation is gone, or write the operation above each generated procedure as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again: a procedure without the comment is kept as yours once the router has them.`,
    )
  }
  return unpaired.filter((procedure) => procedure.operation !== undefined)
}

/**
 * The names that stay as they are: every entry of the router but a removed procedure, and but a
 * kept one, which has the name of its generated procedure from here on. A kept entry of the user
 * that has the name a procedure takes now fails the merge: the object would hold two properties
 * of one name.
 */
function keptNames(
  prev: Router,
  removed: ReadonlySet<ObjectExpression['properties'][number]>,
  pairs: ReadonlyMap<Procedure, Procedure>,
): ReadonlySet<string> {
  const kept = new Set<ObjectExpression['properties'][number]>(
    Array.from(pairs.keys(), (procedure) => procedure.property),
  )
  // Every property counts, a shorthand (`{ getUsers }`) and a method (`getUsers() {}`) too.
  const entries = prev.object.properties.filter(
    (property) => property.type === 'Property' && !removed.has(property) && !kept.has(property),
  )
  // A key also counts by the name it gives the entry: `'getUsers'` is `getUsers`.
  const names = new Set(
    entries.flatMap((property) => {
      if (property.type !== 'Property') return []
      const name = nameOf(prev.source, property)
      return property.key.type === 'Literal' ? [name, String(property.key.value)] : [name]
    }),
  )
  // A computed key keeps its name (`updateOperation`), so it takes no other.
  const clash = [...pairs]
    .filter(([procedure]) => !procedure.property.computed)
    .map(([, update]) => update)
    .find((update) => names.has(update.name))
  if (clash !== undefined) {
    const operation = clash.operation === undefined ? '' : ` (${clash.operation})`
    throw new Error(
      `the router already has an entry ${clash.name} that the merge keeps as it is (it names no operation, or it is not a procedure the merge updates), and the procedure of an operation${operation} is now named ${clash.name} too: a router cannot hold two entries of one name. Rename or remove that entry, or make it a procedure with the operation it implements written above it as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again.`,
    )
  }
  return names
}

/**
 * The generated procedure each procedure of the file is, if it is one. The operation decides
 * first; what is left on both sides is paired by name, as a file written before the comments
 * were is, and as a path that is spelled anew under the same name is. A shared name pairs
 * nothing that names an operation: there only the operation counts.
 *
 * A procedure without a comment is refused when its name does not tell its operation: when the
 * generated procedure of that name shares it, or when the file has a numbered procedure of
 * that name (`getUsers2` beside `getUsers`) that is about to go — the operations of the name
 * may have been renumbered, and the resolver would move to another operation without a word.
 */
function pairProcedures(
  procedures: readonly Procedure[],
  generated: readonly Procedure[],
  shared: ReadonlySet<string>,
): ReadonlyMap<Procedure, Procedure> {
  const operations = new Map(
    generated.flatMap((procedure) =>
      procedure.operation === undefined ? [] : [[procedure.operation, procedure] as const],
    ),
  )
  // Two procedures of the file that name one operation: the first is that operation.
  const known = procedures.reduce((pairs, procedure) => {
    const update =
      procedure.operation === undefined ? undefined : operations.get(procedure.operation)
    return update === undefined || [...pairs.values()].includes(update)
      ? pairs
      : pairs.set(procedure, update)
  }, new Map<Procedure, Procedure>())
  const taken = new Set(known.values())
  const free = new Map(
    generated
      .filter((procedure) => !taken.has(procedure))
      .map((procedure) => [procedure.name, procedure]),
  )
  const named = procedures.flatMap((procedure) => {
    const update = known.has(procedure) ? undefined : free.get(procedure.name)
    return update === undefined || (procedure.operation !== undefined && shared.has(update.name))
      ? []
      : [[procedure, update] as const]
  })
  const pairs = new Map([...known, ...named])
  const leaving = procedures.filter(
    (procedure) => procedure.operation === undefined && !pairs.has(procedure),
  )
  const unsure = named.find(
    ([procedure, update]) =>
      procedure.operation === undefined &&
      (shared.has(update.name) ||
        leaving.some(
          (other) =>
            other.name.startsWith(procedure.name) &&
            /^\d+$/u.test(other.name.slice(procedure.name.length)),
        )),
  )
  if (unsure !== undefined) throw new Error(describeUnsure(...unsure))
  return pairs
}

/** What to tell the user about a procedure whose operation its name does not tell. */
function describeUnsure(procedure: Procedure, update: Procedure) {
  const now =
    update.operation === undefined
      ? ''
      : ` In the document as it is now, ${update.name} is ${update.operation}.`
  return `the procedure ${procedure.name} does not say which operation it implements, and ${procedure.name} is a name that more than one operation has been given: they are numbered in document order (${procedure.name}, ${procedure.name}2), so after a change to the document the name alone may belong to another operation, and its resolver would be given to that one. Write the operation above the procedure, and above every procedure numbered with it, as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again.${now}`
}

/**
 * The name and the comment of an existing procedure, as its generated procedure has them. The
 * comment is written above a procedure that has none. A computed key keeps its name.
 */
function updateOperation(prev: Procedure, next: Procedure): readonly Edit[] {
  const { key, computed, start } = prev.property
  const comment = next.comment?.text
  const renamed = !computed && prev.name !== next.name
  const name = renamed ? [{ start: key.start, end: key.end, text: next.name }] : []
  if (comment === undefined || prev.comment?.text === comment) return name
  if (prev.comment !== undefined) return [...name, { ...prev.comment, text: comment }]
  // One edit where the name begins: two at one position would be applied in either order.
  return renamed
    ? [{ start: key.start, end: key.end, text: `${comment}\n${next.name}` }]
    : [{ start, end: start, text: `${comment}\n` }]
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
function findProcedures(router: Router): readonly Procedure[] {
  const { source, object } = router
  return object.properties.flatMap((property) => {
    // A procedure wrapped in a type-only expression (`….query(…) satisfies T`) is the call inside:
    // the wrapper stays in the file.
    if (!isPropertyAssignment(property)) return []
    const value = unwrap(property.value)
    if (!isMethodCall(value)) return []
    const { callee } = value
    if (!['query', 'mutation', 'subscription'].includes(callee.property.name)) return []
    const from = triviaStart(router, property)
    // The comment nearest the procedure, among those above it that name an operation.
    const comment = source.comments.findLast(
      (span) =>
        span.start >= from && span.end <= property.start && OPERATION.test(textOf(source, span)),
    )
    const text = comment === undefined ? undefined : textOf(source, comment)
    return [
      {
        name: nameOf(source, property),
        property,
        resolverStart: callee.object.end,
        contract: findContract(source, callee.object),
        comment:
          comment === undefined || text === undefined
            ? undefined
            : { start: comment.start, end: comment.end, text },
        operation: text === undefined ? undefined : OPERATION.exec(text)?.groups?.operation,
        owned: value !== property.value && text === undefined,
      },
    ]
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
