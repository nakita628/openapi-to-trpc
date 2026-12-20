import path from 'node:path'

import type { Components, OpenAPI } from 'oas-truth'

import type { Config } from '../config/index.js'
import { COMPONENT_NAMES } from '../constants/index.js'
import { makeClient } from '../generator/client.js'
import {
  makeContext,
  makeDeclarations,
  makeModule,
  schemaImportPath,
} from '../generator/components.js'
import type { Context, Kind } from '../generator/components.js'
import {
  makeAppRouter,
  makeProcedures,
  makeRouter,
  makeRouterFileNames,
  makeRouterTypes,
} from '../generator/router.js'
import type { Procedure } from '../generator/router.js'
import { declaredNames } from '../merge/index.js'
import { matchRouterFiles } from './match.js'

export type GeneratedFile = {
  readonly path: string
  readonly code: string
  /**
   * Router files keep the hand-written parts of an existing file (see `mergeRouter`).
   * `components` are the generated component modules the file imports, as it names them, and
   * `shared` the procedures whose name more than one operation of the router spells.
   */
  readonly merge?: { readonly components: readonly string[]; readonly shared: readonly string[] }
}

type Target = {
  /** The field of the config the target is, `components.schemas` or `components.output`. */
  readonly name: string
  readonly kinds: readonly Kind[]
  readonly output: string
  readonly split: boolean
  readonly exportTypes: boolean
  readonly package: string | undefined
}

/** The package root of a generated file, when it is known. */
export type PackageRoot = (file: string) => string | undefined

/** What a generated file imports: a component target, or the `appRouter`. */
type ImportTarget = {
  /** The field of the config the target is, for the message of an import that cannot be written. */
  readonly name: string
  readonly output: string
  readonly package: string | undefined
}

/** The specifier `file`, a file of the config field `from`, imports `target` by. */
type ImportOf = (from: string, file: string, target: ImportTarget, relative?: boolean) => string

/** The specifier of the schemas module for one file, resolved when the file names a schema. */
type SchemasImport = (from: string, file: string) => () => string

/** A router of the document: its name, the file it is in (without `.ts`) and its procedures. */
type Router = {
  readonly router: string
  readonly file: string
  readonly list: readonly Procedure[]
}

/**
 * Every file to write, as unformatted code keyed by absolute path. `packageRoot` tells which
 * package a file is written into; left out, every file is taken to be in one package.
 * `existing` is the code of the `.ts` files already in the router directory by file name, by
 * which a router keeps the file it is in (see `matchRouterFiles`); left out, every router file
 * is taken to be new.
 */
export function makeFiles(
  openapi: OpenAPI,
  config: Config,
  packageRoot: PackageRoot = () => undefined,
  existing: ReadonlyMap<string, string> = new Map(),
): readonly GeneratedFile[] {
  const components = openapi.components ?? {}
  // Schemas export their inferred types unless their own target turns it off; a single
  // components file always carries them.
  const context = makeContext(
    config.schema,
    config.readonly,
    components.schemas,
    config.components?.schemas?.exportTypes ?? true,
  )
  const importOf = makeImport(config, packageRoot)
  const targets = makeTargets(config)
  const toSchemas = makeSchemasImport(targets, importOf)
  const componentFiles = targets.flatMap((target) =>
    makeComponentFiles(target, components, context, toSchemas),
  )
  const routesDir = path.resolve(config.output)
  const appRouter = { name: 'output', output: path.join(routesDir, 'index.ts'), package: undefined }
  // The router types module and the client module, when the config asks for them: none or one.
  const typeFiles = config.type === undefined ? [] : [path.resolve(config.type.output)]
  const extras = [
    ...typeFiles.map((file) => ({
      path: file,
      code: makeRouterTypes(importOf('type', file, appRouter, true)),
    })),
    ...(config.client === undefined ? [] : [config.client]).map((client) => {
      const file = path.resolve(client.output)
      const router = client.import ?? importOf('client', file, appRouter, true)
      return { path: file, code: makeClient(router, client.baseUrl, client.credentials) }
    }),
  ]
  const procedures = makeProcedures(openapi, context)
  const { reserved, componentOutputs } = reservedFiles(routesDir, {
    targets,
    componentFiles,
    others: [appRouter.output, ...extras.map((file) => file.path)],
  })
  assertNoRouterAtComponentOutput(routesDir, componentOutputs, existing, procedures.keys())
  const routers = assignRouterFiles(procedures, config.fileNameCase, existing, reserved)
  return [
    ...componentFiles,
    ...routers.map((router) => makeRouterFile(router, routesDir, context, toSchemas)),
    { path: appRouter.output, code: makeAppRouter(routers) },
    ...extras,
  ]
}

/** Component paths in the router directory and all reserved names without their .ts extension. */
function reservedFiles(
  routesDir: string,
  files: {
    readonly targets: readonly Target[]
    readonly componentFiles: readonly GeneratedFile[]
    readonly others: readonly string[]
  },
) {
  // A single-file target owns its name even before its first component is added.
  const componentOutputs = [
    ...files.targets.filter((target) => !target.split).map((target) => target.output),
    ...files.componentFiles.map((file) => file.path),
  ].filter((file) => path.dirname(file) === routesDir)
  const reserved = new Set(
    [...componentOutputs, ...files.others.filter((file) => path.dirname(file) === routesDir)].map(
      (file) => path.basename(file, '.ts'),
    ),
  )
  return { reserved, componentOutputs }
}

function assertNoRouterAtComponentOutput(
  routesDir: string,
  outputs: readonly string[],
  existing: ReadonlyMap<string, string>,
  routers: Iterable<string>,
) {
  // Earlier versions could place a live router at a component destination. Refuse the
  // whole plan before matching excludes that file and leaves its resolver behind.
  const componentsHere = new Set(outputs.map((file) => path.basename(file).toLowerCase()))
  const names = new Set(Array.from(routers, (router) => `${router}Router`))
  for (const [file, code] of existing) {
    if (componentsHere.has(file.toLowerCase())) {
      const router = declaredNames(code).find((name) => names.has(name))
      if (router !== undefined) {
        throw new Error(
          `${path.join(routesDir, file)} declares ${router}: move the router or choose another component output before generating`,
        )
      }
    }
  }
}

/**
 * How a file imports the schemas module, asked for when the file turns out to name a schema:
 * a split target is imported by its `index.ts`, and a document without schemas has no module.
 */
function makeSchemasImport(targets: readonly Target[], importOf: ImportOf): SchemasImport {
  const schemas = targets.find((target) => target.kinds.includes('schemas'))
  const schemasModule =
    schemas === undefined
      ? undefined
      : {
          ...schemas,
          output: schemas.split ? path.join(schemas.output, 'index.ts') : schemas.output,
        }
  return (from, file) => () =>
    schemasModule === undefined ? '.' : importOf(from, file, schemasModule)
}

/** Each router with its procedures and the file it is in (see `matchRouterFiles`). */
function assignRouterFiles(
  procedures: ReadonlyMap<string, readonly Procedure[]>,
  fileNameCase: Config['fileNameCase'],
  existing: ReadonlyMap<string, string>,
  reserved: ReadonlySet<string>,
): readonly Router[] {
  const fileOf = matchRouterFiles(
    makeRouterFileNames([...procedures.keys()], fileNameCase),
    new Map(
      Array.from(
        existing,
        ([entry, code]) => [entry.slice(0, -'.ts'.length), code] as const,
      ).filter(([name]) => !reserved.has(name)),
    ),
    reserved,
  )
  return Array.from(procedures, ([router, list]) => ({
    router,
    file: fileOf.get(router) ?? router,
    list,
  }))
}

/** The file of one router: merged into what is already there, by the components it imports. */
function makeRouterFile(
  { router, file: name, list }: Router,
  routesDir: string,
  context: Context,
  toSchemas: SchemasImport,
): GeneratedFile {
  const file = path.join(routesDir, `${name}.ts`)
  const from = toSchemas('output', file)
  const code = makeModule(makeRouter(router, list), context, from, [
    "import {initTRPC,TRPCError} from '@trpc/server'",
  ])
  const shared = list.filter((procedure) => procedure.shared).map((procedure) => procedure.name)
  return { path: file, code, merge: { components: [from()], shared } }
}

/** One file per target, or for a split target one file per entry plus an index.ts barrel. */
function makeComponentFiles(
  { name, kinds, output, split, exportTypes }: Target,
  components: Components,
  context: Context,
  toSchemas: SchemasImport,
): readonly GeneratedFile[] {
  const declarations = kinds.flatMap((kind) =>
    makeDeclarations(kind, components, context, exportTypes),
  )
  if (declarations.length === 0) return []
  if (!split) {
    const code = declarations.map((declaration) => declaration.code).join('\n\n')
    return [{ path: output, code: makeModule(code, context, toSchemas(name, output)) }]
  }
  return [
    ...declarations.map(({ code, fileName }) => {
      const file = path.join(output, `${fileName}.ts`)
      // A split target holds one kind. Split schemas import each other file by file; the
      // other kinds import the schemas module.
      const from = kinds.includes('schemas')
        ? (id: string) => schemaImportPath(context, id)
        : toSchemas(name, file)
      return { path: file, code: makeModule(code, context, from) }
    }),
    {
      path: path.join(output, 'index.ts'),
      code: declarations
        .map(({ fileName }) => `export * from './${fileName}'`)
        .toSorted()
        .join('\n'),
    },
  ]
}

/**
 * Where each component kind goes: every kind into `components.output`, or each configured kind
 * into its own output — schemas always, by default into `components/index.ts` next to the router
 * directory (`src/components/index.ts` for the default `src/routes`). A directory that is not
 * split is its `index.ts`; `exportTypes` is only taken by the kinds whose entries are
 * validators.
 */
export function makeTargets(config: Config): readonly Target[] {
  const { output, ...kinds } = config.components ?? {}
  if (output !== undefined) {
    return [
      {
        name: 'components.output',
        kinds: COMPONENT_NAMES,
        output: path.resolve(output),
        split: false,
        exportTypes: false,
        package: kinds.package,
      },
    ]
  }
  return COMPONENT_NAMES.flatMap((kind) => {
    const target =
      kinds[kind] ??
      (kind === 'schemas'
        ? { output: path.join(path.dirname(config.output), 'components', 'index.ts'), split: false }
        : undefined)
    if (target === undefined) return []
    const file =
      target.split || target.output.endsWith('.ts')
        ? target.output
        : path.join(target.output, 'index.ts')
    return [
      {
        name: `components.${kind}`,
        kinds: [kind],
        output: path.resolve(file),
        split: target.split,
        exportTypes: 'exportTypes' in target && target.exportTypes === true,
        package: 'package' in target ? target.package : undefined,
      },
    ]
  })
}

/**
 * How a generated file imports a target, the way hono-takibi does: by the target's `package`
 * from another package, under `pathAlias` when the target is in the directory that holds the
 * router directory, and relatively otherwise. A target of another package that names no
 * `package` could not be imported, unless `relative` lets the import cross into it as a path.
 */
function makeImport(config: Config, packageRoot: PackageRoot): ImportOf {
  const aliasRoot = path.dirname(path.resolve(config.output))
  const alias = config.pathAlias?.replace(/\/$/u, '')
  return (from: string, file: string, target: ImportTarget, relative = false) => {
    // A barrel is imported by its directory.
    const module = target.output.replace(/(?:\/index)?\.ts$/u, '')
    if (packageRoot(file) !== packageRoot(target.output)) {
      if (target.package !== undefined) return target.package
      if (!relative) {
        const field =
          target.name === 'components.output' ? 'components.package' : `${target.name}.package`
        throw new Error(
          `${from} imports ${target.name} from another package: set ${field} to the name of the package ${path.relative(process.cwd(), target.output)} is written into.`,
        )
      }
    } else if (alias !== undefined) {
      const inside = path.relative(aliasRoot, module).replaceAll('\\', '/')
      if (inside !== '' && !inside.startsWith('..')) return `${alias}/${inside}`
    }
    const specifier = path.relative(path.dirname(file), module).replaceAll('\\', '/') || '.'
    return specifier.startsWith('.') ? specifier : `./${specifier}`
  }
}
