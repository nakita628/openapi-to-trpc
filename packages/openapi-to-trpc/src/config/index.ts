import { posix, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { Effect, FileSystem, Schema, SchemaIssue, SchemaTransformation } from 'effect'
import type { FormatConfig } from 'oxfmt'

/**
 * The document to generate from: a file by its extension, or an `http(s)` URL whatever its path
 * ends in, as `parseOpenAPI` of oas-truth takes them (`https://api.example.com/v1-json`).
 *
 * `Schema.TemplateLiteral` carries the literal type but its rejection reads "Expected a string
 * matching template literal parts"; `Schema.declare` over the same guard keeps the type on both
 * sides — so `defineConfig` still rejects a wrong extension while you type — and lets the
 * message say what is meant.
 */
const DocumentPathSchema = Schema.declare<
  | `${string}.yaml`
  | `${string}.yml`
  | `${string}.json`
  | `${string}.tsp`
  | `http://${string}`
  | `https://${string}`
>(
  Schema.is(
    Schema.Union([
      Schema.TemplateLiteral([Schema.String, Schema.Literals(['.yaml', '.yml', '.json', '.tsp'])]),
      Schema.TemplateLiteral([Schema.Literals(['http://', 'https://']), Schema.String]),
    ]),
  ),
  { message: 'must be .yaml | .yml | .json | .tsp, or an http(s) URL' },
)

/** A path constrained to the `.ts` extension, declared for the same reasons. */
const TypeScriptPathSchema = Schema.declare<`${string}.ts`>(
  Schema.is(Schema.TemplateLiteral([Schema.String, '.ts'])),
  { message: 'must be .ts file' },
)

const DirectorySchema = Schema.String.check(
  Schema.isPattern(/^(?!.*\.ts$).+/u, { message: 'must be a directory, not a .ts file' }),
)

const FileOutputSchema = Schema.String.pipe(
  Schema.decodeTo(
    Schema.String,
    SchemaTransformation.transform({
      decode: (v: string) => (v.endsWith('.ts') ? v : `${v}/index.ts`),
      encode: (v: string) => v,
    }),
  ),
).annotate({
  title: 'Output file',
  description:
    'Single file that receives every entry. A directory is normalized to `<dir>/index.ts`.',
  examples: ['./src/components.ts', './src/components'],
})

/** A JavaScript identifier: the name of an export the generated code imports. */
const IDENTIFIER_PATTERN = /^[A-Za-z_$][\w$]*$/u

/** A module specifier written into generated code as it stands. */
const ModuleSpecifierSchema = Schema.String.check(
  Schema.isPattern(/^[^\s'"`\\]+$/u, {
    message: 'must be a module specifier, with no whitespace or quotes',
  }),
)

/** The name of the package an output is written into, which another package imports it by. */
const PackageNameSchema = ModuleSpecifierSchema.annotate({
  title: 'Package name',
  description:
    'Module the generated files of other packages import `output` from: the name of the package it is written into. Files in the same package import it relatively, or under `pathAlias`.',
  examples: ['@packages/components'],
})

/**
 * One component section's output target, the shape hono-takibi gives it: `output` is a `.ts`
 * file, or a directory — one file per entry plus an index.ts barrel when `split` is true, its
 * `index.ts` when not.
 */
function makeComponentFields() {
  return {
    output: Schema.String.annotate({
      title: 'Output target',
      description:
        'A `.ts` file, or a directory — which takes one file per entry when `split` is true, and its `index.ts` when not.',
    }),
    split: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))).annotate({
      description: 'Write one file per entry into `output` rather than a single file.',
    }),
    import: Schema.optionalKey(
      Schema.Never.annotate({
        message:
          'import is not taken: a generated file imports another one relatively, under pathAlias inside the directory that holds the router directory, or by package from another package.',
      }),
    ),
    package: Schema.optionalKey(PackageNameSchema),
  }
}

function makeSplitFilter() {
  return Schema.makeFilter(
    (v: { readonly split: boolean; readonly output: string }) =>
      !(v.split && v.output.endsWith('.ts')),
    { message: 'split mode requires directory, not .ts file' },
  )
}

/** A section whose entries are data (responses, examples, ...): no inferred types to export. */
function makeComponentOutput(title: string, section: string, example: string) {
  return Schema.Struct(makeComponentFields())
    .check(makeSplitFilter())
    .annotate({
      title,
      description: `Destination for \`components.${section}\`.`,
      examples: [{ output: example, split: false }],
    })
}

/**
 * A section whose entries are validators (schemas, parameters, headers, mediaTypes), which can
 * also export the type each one infers. Schemas export theirs unless told not to.
 */
function makeTypedComponentOutput(
  title: string,
  section: string,
  example: string,
  exportTypes: boolean,
) {
  return Schema.Struct({
    ...makeComponentFields(),
    exportTypes: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(exportTypes)),
    ).annotate({
      description: `Also export the TypeScript type inferred from each generated schema (default ${String(exportTypes)}).`,
    }),
  })
    .check(makeSplitFilter())
    .annotate({
      title,
      description: `Destination for \`components.${section}\`.`,
      examples: [{ output: example, split: false, exportTypes }],
    })
}

/** Component sections that each take their own output target, in hono-takibi's order. */
const COMPONENT_KINDS = [
  'schemas',
  'responses',
  'parameters',
  'examples',
  'requestBodies',
  'headers',
  'securitySchemes',
  'links',
  'callbacks',
  'pathItems',
  'mediaTypes',
] as const

/** Where the client finds the tRPC endpoint: a same-origin path, or the environment. */
const BaseUrlSchema = Schema.Union([
  // An absolute URL differs between environments, so it is read from the environment instead;
  // a path is the same everywhere the client is served from the origin of the API.
  Schema.String.check(
    Schema.isPattern(/^\/[^\s'"`\\]*$/u, {
      message:
        "must be a same-origin path such as '/trpc': read an absolute URL from the environment with { env } or { env, import }",
    }),
  ),
  // An object that names a module is read as one: the member that takes `import` stands
  // first, since the other would take the object as well and leave `import` out.
  Schema.Struct({
    env: Schema.String.check(
      Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]*$/u, {
        message: 'must be the name of an environment variable',
      }),
    ).annotate({
      title: 'Environment variable',
      description:
        'The property of the imported environment object that holds the endpoint URL: `API_URL` for `env.API_URL`.',
      examples: ['API_URL'],
    }),
    import: ModuleSpecifierSchema.annotate({
      title: 'Import specifier',
      description:
        'The module of yours that exports the environment object, written into the client file as it stands: `@/env`, `../env`. Such a module validates its exports, so no fallback is written.',
      examples: ['@/env', '../env'],
    }),
    name: Schema.String.check(
      Schema.isPattern(IDENTIFIER_PATTERN, { message: 'must be a JavaScript identifier' }),
    )
      .pipe(Schema.withDecodingDefault(Effect.succeed('env')))
      .annotate({
        title: 'Environment export name',
        description:
          'The named export of `import` that is the environment object, `env` when left out.',
        examples: ['env'],
      }),
  }),
  Schema.Struct({
    env: Schema.String.check(
      Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]*$/u, {
        message: 'must be the name of an environment variable',
      }),
    ).annotate({
      title: 'Environment variable',
      description:
        'The environment variable the endpoint URL is read from when the client is created, asserted present with `!`: `VITE_API_URL` for a Vite build, `API_URL` for Node.js.',
      examples: ['VITE_API_URL', 'API_URL'],
    }),
    source: Schema.Literals(['import.meta.env', 'process.env'])
      .pipe(Schema.withDecodingDefault(Effect.succeed('import.meta.env')))
      .annotate({
        title: 'Where the variable is read from',
        description:
          '`import.meta.env` (the default) for code a bundler such as Vite builds, `process.env` for code Node.js runs.',
        examples: ['import.meta.env', 'process.env'],
      }),
  }),
])
  .pipe(Schema.withDecodingDefault(Effect.succeed('/')))
  .annotate({
    title: 'Base URL',
    description:
      "The `url` of the client's `httpBatchLink`: where the tRPC handler is mounted. A same-origin path (`/` by default, `/trpc`, `/api/trpc`) is written into the file. `{ env }` reads an environment variable when the client is created, `import.meta.env.VITE_API_URL!` or `process.env.API_URL!` with `source: 'process.env'`; `{ env, import }` reads a property of an environment object a module of yours exports. Neither has a fallback.",
    examples: [
      '/trpc',
      { env: 'VITE_API_URL', source: 'import.meta.env' },
      { env: 'API_URL', import: '@/env', name: 'env' },
    ],
  })

const ConfigSchema = Schema.Struct({
  input: DocumentPathSchema.annotate({
    title: 'Input document',
    description:
      'OpenAPI or TypeSpec document the routers are generated from: a `.yaml`, `.yml`, `.json` or `.tsp` file, or the `http(s)` URL of an OpenAPI document.',
    examples: [
      'openapi.yaml',
      './spec/openapi.json',
      './spec/main.tsp',
      'https://api.example.com/v1-json',
    ],
  }),
  schema: Schema.Literals(['zod', 'valibot', 'arktype', 'effect'])
    .pipe(Schema.withDecodingDefault(Effect.succeed('zod')))
    .annotate({
      title: 'Validator library',
      description: 'Library the component schemas and procedure inputs/outputs are written in.',
    }),
  output: DirectorySchema.pipe(Schema.withDecodingDefault(Effect.succeed('src/routes'))).annotate({
    title: 'Router directory',
    description: 'One router file per resource, plus the `appRouter` in index.ts.',
    examples: ['src/routes', './server/routers'],
  }),
  fileNameCase: Schema.Literals(['kebab-case', 'camelCase'])
    .pipe(Schema.withDecodingDefault(Effect.succeed('kebab-case')))
    .annotate({
      title: 'Router file name case',
      description:
        'How each router file is named: `kebab-case` (the default) writes the `realTimeEvents` router of `/real-time-events` to `real-time-events.ts`, `camelCase` to `realTimeEvents.ts`. Only the file name changes: the export (`realTimeEventsRouter`) and the key in the `appRouter` (`realTimeEvents`) stay camelCase. Either way a router stays in the existing file that declares it (`const realTimeEventsRouter`) and that file keeps its name, so switching this renames no file. A name that is taken is numbered (`users-2.ts`).',
      examples: ['kebab-case', 'camelCase'],
    }),
  readonly: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))).annotate({
    description: '`as const` on the data components (responses, examples, links, ...).',
  }),
  pathAlias: Schema.optionalKey(
    Schema.String.check(
      Schema.isPattern(/^[^\s'"`\\]+$/u, {
        message: 'must be an import prefix, with no whitespace or quotes',
      }),
    ).annotate({
      title: 'Path alias',
      description:
        'Import prefix the generated files use for one another instead of relative paths: `@/` where the tsconfig maps `@/*` to the directory that holds the router directory (`src` for `src/routes`). It is the alias of the package this config belongs to, so only files written into that package use it; a file written into another package imports by `package`.',
      examples: ['@/', '~/'],
    }),
  ),
  format: Schema.optionalKey(
    Schema.declare<FormatConfig>(
      (input): input is FormatConfig => typeof input === 'object' && input !== null,
      {
        title: 'Formatter options',
        description:
          'oxfmt `FormatConfig` applied to every generated file. Defaults to printWidth 100, single quotes, no semicolons.',
        examples: [{ printWidth: 80, semi: true }],
      },
    ),
  ),
  components: Schema.optionalKey(
    Schema.Struct({
      output: Schema.optionalKey(
        FileOutputSchema.annotate({
          title: 'Single-file components output',
          description:
            'Every component section in one file. Mutually exclusive with the per-type fields below. A directory is normalized to `<dir>/index.ts`.',
        }),
      ),
      package: Schema.optionalKey(
        PackageNameSchema.annotate({
          description:
            'Module the generated files of other packages import `output` from: the name of the package it is written into. Goes with `output`; a per-type output names its own.',
        }),
      ),
      schemas: Schema.optionalKey(
        makeTypedComponentOutput('Schemas output', 'schemas', './src/components/schemas', true),
      ),
      responses: Schema.optionalKey(
        makeComponentOutput('Responses output', 'responses', './src/components/responses.ts'),
      ),
      parameters: Schema.optionalKey(
        makeTypedComponentOutput(
          'Parameters output',
          'parameters',
          './src/components/parameters.ts',
          false,
        ),
      ),
      examples: Schema.optionalKey(
        makeComponentOutput('Examples output', 'examples', './src/components/examples.ts'),
      ),
      requestBodies: Schema.optionalKey(
        makeComponentOutput(
          'Request bodies output',
          'requestBodies',
          './src/components/requestBodies.ts',
        ),
      ),
      headers: Schema.optionalKey(
        makeTypedComponentOutput('Headers output', 'headers', './src/components/headers.ts', false),
      ),
      securitySchemes: Schema.optionalKey(
        makeComponentOutput(
          'Security schemes output',
          'securitySchemes',
          './src/components/securitySchemes.ts',
        ),
      ),
      links: Schema.optionalKey(
        makeComponentOutput('Links output', 'links', './src/components/links.ts'),
      ),
      callbacks: Schema.optionalKey(
        makeComponentOutput('Callbacks output', 'callbacks', './src/components/callbacks.ts'),
      ),
      pathItems: Schema.optionalKey(
        makeComponentOutput('Path items output', 'pathItems', './src/components/pathItems.ts'),
      ),
      mediaTypes: Schema.optionalKey(
        makeTypedComponentOutput(
          'Media types output',
          'mediaTypes',
          './src/components/mediaTypes.ts',
          false,
        ),
      ),
    })
      .check(
        Schema.makeFilter(
          (v) => v.output === undefined || !COMPONENT_KINDS.some((k) => v[k] !== undefined),
          {
            message:
              'components.output is mutually exclusive with per-type component outputs (schemas, responses, ...). Use output for single-file mode, or per-type fields for split mode.',
          },
        ),
        Schema.makeFilter((v) => v.package === undefined || v.output !== undefined, {
          message:
            'components.package goes with components.output: a per-type output names its package in its own block.',
        }),
      )
      .annotate({
        title: 'Components output',
        description:
          'Destination for `components`. Either `output` for one file, or per-type fields that each get their own target. Schemas default to components/index.ts next to the router directory; the other sections are only written when configured.',
      }),
  ),
  type: Schema.optionalKey(
    Schema.Struct({
      output: TypeScriptPathSchema.annotate({
        title: 'Types output file',
        examples: ['./src/types.ts'],
      }),
    }).annotate({
      title: 'Router type helpers',
      description: '`RouterInputs` / `RouterOutputs` inferred from the `appRouter`.',
    }),
  ),
  client: Schema.optionalKey(
    Schema.Struct({
      output: TypeScriptPathSchema.annotate({
        title: 'Client output file',
        examples: ['./src/client.ts'],
      }),
      baseUrl: BaseUrlSchema,
      import: Schema.optionalKey(
        ModuleSpecifierSchema.annotate({
          title: 'App router import specifier',
          description:
            'Module the client imports the type of the `appRouter` from. Left out, the router directory is imported relatively. Name the package of the server when the client is written into another package: `@packages/server`.',
          examples: ['@packages/server', '../server/routes'],
        }),
      ),
      credentials: Schema.optionalKey(
        Schema.Literals(['include', 'same-origin', 'omit']).annotate({
          title: 'Credentials',
          description:
            "The `credentials` of every request the client sends, written as a `fetch` of the `httpBatchLink` that passes them on: the `RequestCredentials` of `fetch`. `include` sends the cookies to any origin, which a client of an API on another origin needs for a session cookie; `same-origin`, the browser's default, sends them to the origin of the page alone; `omit` sends none. Left out, nothing is written.",
          examples: ['include'],
        }),
      ),
    }).annotate({
      title: 'Typed client',
      description:
        'The tRPC client of the generated `appRouter`: `createTRPCClient<typeof appRouter>` with an `httpBatchLink`. Only the type of the router is imported, so no server code reaches the client bundle. The file is rewritten on every run.',
      examples: [
        { output: './src/client.ts', baseUrl: '/trpc' },
        {
          output: './src/client.ts',
          baseUrl: { env: 'VITE_API_URL', source: 'import.meta.env' },
          credentials: 'include',
        },
      ],
    }),
  ),
})
  .check(
    // Two outputs aimed at one path is silent data loss, not a merge: every file is written
    // concurrently, so whichever finishes last survives. A component directory that is not
    // split is compared as its `index.ts`, and `./a.ts` and `a.ts` are the same path. The
    // router directory claims its index.ts, where the `appRouter` goes. The
    // filter takes no `message` annotation: since effect 4.0.6 one replaces the sentence
    // returned here, which names the two fields.
    Schema.makeFilter((v) => {
      const declared: readonly (readonly [string, string | undefined])[] = [
        ['output', posix.join(v.output, 'index.ts')],
        ['components.output', v.components?.output],
        ...COMPONENT_KINDS.map(
          (kind) => [`components.${kind}.output`, componentFile(v.components?.[kind])] as const,
        ),
        ['type.output', v.type?.output],
        ['client.output', v.client?.output],
      ]
      const seen = new Map<string, string>()
      for (const [field, output] of declared.filter(isWritten)) {
        const key = posix.normalize(output).replace(/\/+$/u, '')
        const first = seen.get(key)
        if (first !== undefined) {
          return `${field} and ${first} both write to ${output}. Give each its own output path.`
        }
        seen.set(key, field)
      }
      return true
    }),
  )
  .annotate({
    title: 'openapi-to-trpc config',
    description:
      'Everything `openapi-to-trpc` generates from one OpenAPI or TypeSpec document. Only `input` is required.',
  })

/** An output of the config that is set: one left out writes nothing. */
function isWritten(
  declared: readonly [string, string | undefined],
): declared is readonly [string, string] {
  return declared[1] !== undefined
}

/**
 * The file a component target writes, or for a split one its directory: an unsplit directory
 * is its `index.ts`.
 */
function componentFile(target: { readonly output: string; readonly split: boolean } | undefined) {
  if (target === undefined || target.split || target.output.endsWith('.ts')) return target?.output
  return posix.join(target.output, 'index.ts')
}

/** A validated config: every default filled in. */
export type Config = typeof ConfigSchema.Type

/**
 * The config file is missing, is not a module with a default export, or does not validate.
 *
 * `notFound` separates "there is no config here" from "the config here is wrong": only the
 * first is the caller who ran `openapi-to-trpc` with nothing and needs to be told what the
 * command accepts. Everything else already names the field that is wrong.
 */
// oxlint-disable-next-line unicorn/throw-new-error -- `Schema.TaggedError()` is the class factory, not a throw
export class ConfigError extends Schema.TaggedError<ConfigError>()('ConfigError', {
  message: Schema.String,
  notFound: Schema.optionalKey(Schema.Boolean),
}) {}

// Built once and reused at the edge, rather than rebuilt per call.
const decodeConfig = Schema.decodeUnknownEffect(ConfigSchema)
const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1()

/**
 * Validates an already-loaded config object. The first issue is reported as
 * `<a.b.c>: <message>`: a config file is written by hand, so naming the field that is wrong
 * matters more than listing every consequence of it.
 */
export function parseConfig(config: unknown): Effect.Effect<Config, ConfigError> {
  return decodeConfig(config).pipe(
    Effect.mapError((error) => {
      const [issue] = formatIssue(error.issue).issues
      const path = (issue?.path ?? [])
        .map((segment) => String(typeof segment === 'object' ? segment.key : segment))
        .join('.')
      const prefix = path === '' ? '' : `${path}: `
      return new ConfigError({ message: `Invalid config: ${prefix}${issue?.message ?? ''}` })
    }),
  )
}

/** Loads and validates a config file (default `./openapi-to-trpc.config.ts`) from the cwd. */
export function readConfig(
  configPath = 'openapi-to-trpc.config.ts',
): Effect.Effect<Config, ConfigError, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const abs = resolve(process.cwd(), configPath)
    // Checked before importing so a missing file reads as "no config here" rather than as
    // whatever the module loader throws.
    const found = yield* fs
      .exists(abs)
      .pipe(Effect.catchTag('PlatformError', () => Effect.succeed(false)))
    if (!found) {
      return yield* new ConfigError({ message: `Config not found: ${abs}`, notFound: true })
    }
    const mod: unknown = yield* Effect.tryPromise({
      try: () => import(pathToFileURL(abs).href),
      catch: (error) =>
        new ConfigError({ message: error instanceof Error ? error.message : String(error) }),
    })
    // `'default' in mod` is what narrows `mod` for TypeScript; `export default undefined`
    // leaves the key present, which is why both halves are here.
    if (
      typeof mod !== 'object' ||
      mod === null ||
      !('default' in mod) ||
      mod.default === undefined
    ) {
      return yield* new ConfigError({ message: `Config must export a default object: ${abs}` })
    }
    return yield* parseConfig(mod.default)
  })
}

/**
 * Type-checks a config file's default export. The CLI validates the object when it loads the
 * file; this helper is identity at runtime so editors see `ConfigSchema.Encoded` while you type.
 */
export function defineConfig(config: typeof ConfigSchema.Encoded): typeof ConfigSchema.Encoded {
  return config
}
