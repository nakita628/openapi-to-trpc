import { posix, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { Effect, FileSystem, Schema, SchemaIssue, SchemaTransformation } from 'effect'
import type { FormatConfig } from 'oxfmt'

import { COMPONENT_NAMES, DEFAULT_CONFIG_FILE, INPUT_EXTENSIONS } from '../constants/index.js'

/**
 * A path constrained to the `.ts` extension.
 *
 * `Schema.TemplateLiteral` carries the literal type but its rejection reads "Expected a string
 * matching template literal parts"; `Schema.declare` over the same guard keeps the type on both
 * sides — so `defineConfig` still rejects a wrong extension while you type — and lets the
 * message say what is meant.
 */
const TypeScriptPathSchema = Schema.declare<`${string}.ts`>(
  Schema.is(Schema.TemplateLiteral([Schema.NonEmptyString, '.ts'])),
  { message: 'must be .ts file' },
)

/**
 * A path to write to. The empty string is refused by name: as a directory it would be read as
 * the root of the filesystem (`/index.ts`), and as a file it names nothing.
 */
const PathSchema = Schema.String.check(Schema.isNonEmpty({ message: 'must not be empty' }))

/**
 * What is spliced into a generated `'...'` literal — a module specifier, a path alias — has to
 * survive the trip as one token. The generators do not quote what they interpolate, so a value
 * with a quote, a backslash or a newline would close the literal early and the failure would
 * land on oxfmt as a syntax error in the generated file. Refusing it here names the field.
 */
const SAFE_IN_STRING_LITERAL = /^[^\s'"`\\]+$/u

/** A module specifier written into generated code as it stands. */
const ModuleSpecifierSchema = Schema.String.check(
  Schema.isPattern(SAFE_IN_STRING_LITERAL, {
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

/** Reported on `output`, the field to change: `split` says what the user wants. */
const splitFilter = Schema.makeFilter((v: { readonly split: boolean; readonly output: string }) =>
  v.split && v.output.endsWith('.ts')
    ? { path: ['output'], issue: 'split mode requires directory, not .ts file' }
    : true,
)

/**
 * One component section's output target, the shape hono-takibi gives it: `output` is a `.ts`
 * file, or a directory — one file per entry plus an index.ts barrel when `split` is true, its
 * `index.ts` when not. This one is a section whose entries are data (responses, examples, ...):
 * no inferred types to export.
 */
const ComponentOutputSchema = Schema.Struct({
  output: PathSchema.annotate({
    title: 'Output target',
    description:
      'A `.ts` file, or a directory — which takes one file per entry when `split` is true, and its `index.ts` when not.',
  }),
  split: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))).annotate({
    title: 'Split mode',
    description:
      'Write one file per entry into `output`, plus an index.ts that re-exports them, rather than a single file (default false).',
  }),
  package: Schema.optionalKey(PackageNameSchema),
})
  .check(splitFilter)
  .annotate({
    title: 'Component output',
    description: 'Destination for one section of `components`.',
    examples: [{ output: './src/components/responses.ts', split: false }],
  })

/**
 * A section whose entries are validators (parameters, headers, mediaTypes), which can also
 * export the type each one infers.
 */
const TypedComponentOutputSchema = Schema.Struct({
  ...ComponentOutputSchema.fields,
  exportTypes: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))).annotate({
    title: 'Export inferred types',
    description:
      'Also export the TypeScript type inferred from each generated schema (default false).',
  }),
})
  .check(splitFilter)
  .annotate({
    title: 'Component output with type exports',
    description: 'Destination for one section of `components` whose entries are validators.',
    examples: [{ output: './src/components/parameters.ts', split: false, exportTypes: false }],
  })

/**
 * The names the client file binds itself. The environment object a module of yours exports is
 * imported under its own name, so it cannot be one of them: the file would declare it twice.
 */
const CLIENT_OWN_NAMES = [
  'client',
  'appRouter',
  'createTRPCClient',
  'httpBatchLink',
  'serialize',
  'deserialize',
  'withoutUndefined',
  'transformer',
]

const ConfigSchema = Schema.Struct({
  // A file by its extension, or an `http(s)` URL whatever its path ends in, as `parseOpenAPI`
  // of oas-truth takes them (`https://api.example.com/v1-json`). Declared for the reasons
  // `TypeScriptPathSchema` is.
  input: Schema.declare<
    | `${string}.yaml`
    | `${string}.yml`
    | `${string}.json`
    | `${string}.tsp`
    | `http://${string}`
    | `https://${string}`
  >(
    Schema.is(
      Schema.Union([
        Schema.TemplateLiteral([Schema.NonEmptyString, Schema.Literals(INPUT_EXTENSIONS)]),
        Schema.TemplateLiteral([Schema.Literals(['http://', 'https://']), Schema.String]),
      ]),
    ),
    {
      message: 'must be .yaml | .yml | .json | .tsp, or an http(s) URL',
      title: 'Input document',
      description:
        'OpenAPI or TypeSpec document the routers are generated from: a `.yaml`, `.yml`, `.json` or `.tsp` file, or the `http(s)` URL of an OpenAPI document.',
      examples: [
        'openapi.yaml',
        './spec/openapi.json',
        './spec/main.tsp',
        'https://api.example.com/v1-json',
      ],
    },
  ),
  schema: Schema.Literals(['zod', 'valibot', 'arktype', 'effect'])
    .pipe(Schema.withDecodingDefault(Effect.succeed('zod')))
    .annotate({
      title: 'Validator library',
      description: 'Library the component schemas and procedure inputs/outputs are written in.',
    }),
  output: PathSchema.check(
    Schema.isPattern(/^(?!.*\.ts$).+/u, { message: 'must be a directory, not a .ts file' }),
  )
    .pipe(Schema.withDecodingDefault(Effect.succeed('src/routes')))
    .annotate({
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
    title: 'Readonly components',
    description:
      '`as const` on the data components (responses, examples, links, ...), default false.',
  }),
  pathAlias: Schema.optionalKey(
    Schema.String.check(
      Schema.isPattern(SAFE_IN_STRING_LITERAL, {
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
      (input): input is FormatConfig =>
        typeof input === 'object' && input !== null && !Array.isArray(input),
      {
        message: 'must be an oxfmt FormatConfig object',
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
        PathSchema.pipe(
          Schema.decodeTo(
            Schema.String,
            SchemaTransformation.transform({
              decode: (v: string) => (v.endsWith('.ts') ? v : `${v}/index.ts`),
              encode: (v: string) => v,
            }),
          ),
        ).annotate({
          title: 'Single-file components output',
          description:
            'Every component section in one file. Mutually exclusive with the per-type fields below. A directory is normalized to `<dir>/index.ts`.',
          examples: ['./src/components.ts', './src/components'],
        }),
      ),
      package: Schema.optionalKey(
        PackageNameSchema.annotate({
          description:
            'Module the generated files of other packages import `output` from: the name of the package it is written into. Goes with `output`; a per-type output names its own.',
        }),
      ),
      // The schemas are the one section that exports its inferred types unless told not to.
      schemas: Schema.optionalKey(
        Schema.Struct({
          ...ComponentOutputSchema.fields,
          exportTypes: Schema.Boolean.pipe(
            Schema.withDecodingDefault(Effect.succeed(true)),
          ).annotate({
            title: 'Export inferred types',
            description:
              'Also export the TypeScript type inferred from each generated schema (default true).',
          }),
        })
          .check(splitFilter)
          .annotate({
            title: 'Schemas output',
            description: 'Destination for `components.schemas`.',
            examples: [{ output: './src/components/schemas', split: true, exportTypes: true }],
          }),
      ),
      responses: Schema.optionalKey(ComponentOutputSchema),
      parameters: Schema.optionalKey(TypedComponentOutputSchema),
      examples: Schema.optionalKey(ComponentOutputSchema),
      requestBodies: Schema.optionalKey(ComponentOutputSchema),
      headers: Schema.optionalKey(TypedComponentOutputSchema),
      securitySchemes: Schema.optionalKey(ComponentOutputSchema),
      links: Schema.optionalKey(ComponentOutputSchema),
      callbacks: Schema.optionalKey(ComponentOutputSchema),
      pathItems: Schema.optionalKey(ComponentOutputSchema),
      mediaTypes: Schema.optionalKey(TypedComponentOutputSchema),
    })
      .check(
        Schema.makeFilter(
          (v) => v.output === undefined || !COMPONENT_NAMES.some((k) => v[k] !== undefined),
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
        description: 'The `.ts` file the two types are written to. It is rewritten on every run.',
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
        description: 'The `.ts` file the client is written to. It is rewritten on every run.',
        examples: ['./src/client.ts'],
      }),
      // Where the client finds the tRPC endpoint: a same-origin path, or the environment.
      baseUrl: Schema.Union([
        // An absolute URL differs between environments, so it is read from the environment
        // instead; a path is the same everywhere the client is served from the origin of the API.
        Schema.String.check(
          Schema.isPattern(/^\/[^\s'"`\\]*$/u, {
            message:
              "must be a same-origin path such as '/trpc': read an absolute URL from the environment with { env } or { env, import }",
          }),
        ),
        // The endpoint read from the environment: one object for both forms, told apart by
        // `import`. As two union members a mistake in one (`source: 'window'`) was reported as
        // an excess key of the other; here each field answers for itself, and the two filters
        // say which field belongs to which form.
        Schema.Struct({
          env: Schema.String.check(
            Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]*$/u, {
              message: 'must be the name of an environment variable',
            }),
          ).annotate({
            title: 'Environment variable',
            description:
              'The environment variable the endpoint URL is read from when the client is created, asserted present with `!`: `VITE_API_URL` for a Vite build, `API_URL` for Node.js. With `import`, the property of the imported environment object: `API_URL` for `env.API_URL`.',
            examples: ['VITE_API_URL', 'API_URL'],
          }),
          source: Schema.optionalKey(
            Schema.Literals(['import.meta.env', 'process.env']).annotate({
              title: 'Where the variable is read from',
              description:
                '`import.meta.env` (the default) for code a bundler such as Vite builds, `process.env` for code Node.js runs. Not with `import`.',
              examples: ['import.meta.env', 'process.env'],
            }),
          ),
          import: Schema.optionalKey(
            ModuleSpecifierSchema.annotate({
              title: 'Import specifier',
              description:
                'The module of yours that exports the environment object, written into the client file as it stands: `@/env`, `../env`. Such a module validates its exports, so no fallback is written.',
              examples: ['@/env', '../env'],
            }),
          ),
          name: Schema.optionalKey(
            Schema.String.check(
              Schema.isPattern(/^[A-Za-z_$][\w$]*$/u, {
                message: 'must be a JavaScript identifier',
              }),
              Schema.makeFilter((name) => !CLIENT_OWN_NAMES.includes(name), {
                message: `must not be a name the client file binds itself (${CLIENT_OWN_NAMES.join(', ')})`,
              }),
            ).annotate({
              title: 'Environment export name',
              description:
                'The named export of `import` that is the environment object, `env` when left out. Only with `import`.',
              examples: ['env'],
            }),
          ),
        })
          .check(
            Schema.makeFilter((url) =>
              url.import !== undefined && url.source !== undefined
                ? {
                    path: ['source'],
                    issue: 'not with import: env is read from the object it exports',
                  }
                : true,
            ),
            Schema.makeFilter((url) =>
              url.import === undefined && url.name !== undefined
                ? { path: ['name'], issue: 'goes with import: the export env is read from' }
                : true,
            ),
          )
          // What the generator reads: one form or the other, its default filled in.
          .pipe(
            Schema.decodeTo(
              Schema.Union([
                Schema.Struct({ env: Schema.String, import: Schema.String, name: Schema.String }),
                Schema.Struct({
                  env: Schema.String,
                  source: Schema.Literals(['import.meta.env', 'process.env']),
                }),
              ]),
              SchemaTransformation.transform({
                decode: (url) =>
                  url.import === undefined
                    ? { env: url.env, source: url.source ?? ('import.meta.env' as const) }
                    : { env: url.env, import: url.import, name: url.name ?? 'env' },
                encode: (url) => url,
              }),
            ),
          ),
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
        }),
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
    // Two outputs aimed at one path is silent data loss, not a merge: the file written last
    // survives. `./a.ts` and `a.ts` are the same path, and the router directory claims its
    // index.ts, where the `appRouter` goes. The filter takes no `message` annotation: since
    // effect 4.0.6 one replaces the sentence returned here, which names the two fields.
    Schema.makeFilter((v) => {
      // An output left out writes nothing.
      const written = [
        ['output', posix.join(v.output, 'index.ts')] as const,
        ['components.output', v.components?.output] as const,
        ...COMPONENT_NAMES.map((kind) => {
          const target = v.components?.[kind]
          // A split target is compared as its directory, an unsplit directory as its `index.ts`.
          const file =
            target === undefined || target.split || target.output.endsWith('.ts')
              ? target?.output
              : posix.join(target.output, 'index.ts')
          return [`components.${kind}.output`, file] as const
        }),
        ['type.output', v.type?.output] as const,
        ['client.output', v.client?.output] as const,
      ].flatMap(([name, file]) => (file === undefined ? [] : [[name, file] as const]))
      const seen = new Map<string, string>()
      for (const [field, output] of written) {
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

// Built once and reused at the edge rather than per call. Unknown keys are rejected: a
// misspelled field would otherwise be dropped silently and what it asks for never written.
const decodeConfig = Schema.decodeUnknownEffect(ConfigSchema, { onExcessProperty: 'error' })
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
      if (issue === undefined) return new ConfigError({ message: 'Invalid config' })
      const path = (issue.path ?? [])
        .map((segment) => String(typeof segment === 'object' ? segment.key : segment))
        .join('.')
      const prefix = path === '' ? '' : `${path}: `
      return new ConfigError({ message: `Invalid config: ${prefix}${issue.message}` })
    }),
  )
}

/** Loads and validates a config file (default `./openapi-to-trpc.config.ts`) from the cwd. */
export function readConfig(
  configPath = DEFAULT_CONFIG_FILE,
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
