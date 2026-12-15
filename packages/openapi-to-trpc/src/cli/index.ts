import { Console, Effect, Option, Schema } from 'effect'
import { Argument, CliError, Command, Flag } from 'effect/cli'

import manifest from '../../package.json' with { type: 'json' }
import { DEFAULT_CONFIG_FILE, INPUT_EXTENSIONS } from '../constants/index.js'

const COMMAND_NAME = 'openapi-to-trpc'

// `Schema.refine` both rejects the value at runtime and narrows the parsed type. The template
// literal alone would do the same check but reports "Expected a string matching template literal
// parts"; wrapping it in `Schema.is` and refining with it is what buys the sentence below.
const DocumentPathSchema = Schema.String.pipe(
  Schema.refine(
    Schema.is(Schema.TemplateLiteral([Schema.String, Schema.Literals(INPUT_EXTENSIONS)])),
    { message: 'an OpenAPI (.yaml, .json) or TypeSpec (.tsp) document' },
  ),
)

/**
 * The command line itself: what `openapi-to-trpc` accepts, what each piece means, and the schema
 * every value is decoded through before {@link generate} ever sees it.
 */
const commandLine = {
  input: Argument.File('input', { mustExist: true }).pipe(
    Argument.withSchema(DocumentPathSchema),
    Argument.withDescription('OpenAPI (.yaml, .json) or TypeSpec (.tsp) document to generate from'),
    Argument.withMetavar('input.{yaml,json,tsp}'),
    Argument.optional,
  ),
  output: Flag.String('output').pipe(
    Flag.withAlias('o'),
    Flag.withDescription('Router directory for <input> (default: src/routes)'),
    Flag.withMetavar('dir'),
    Flag.optional,
  ),
  schema: Flag.Literals('schema', ['zod', 'valibot', 'arktype', 'effect']).pipe(
    Flag.withAlias('s'),
    Flag.withDescription('Validator library for <input> (default: zod)'),
    Flag.withMetavar('library'),
    Flag.optional,
  ),
  config: Flag.File('config', { mustExist: true }).pipe(
    Flag.withAlias('c'),
    Flag.withDescription(`Config file to run (default: ./${DEFAULT_CONFIG_FILE})`),
    Flag.withMetavar('file'),
    Flag.optional,
  ),
} as const

/** A failure that leaves the caller without a command to run: answered with the help. */
function showHelp(message: string) {
  return new CliError.ShowHelp({
    commandPath: [COMMAND_NAME],
    errors: [new CliError.UserError({ cause: new Error(message), userMessage: message })],
  })
}

/**
 * Everything the command does once the command line has parsed. It resolves to one of two
 * modes: an `<input>` document (with `--output` / `--schema`), or a config file — `--config`
 * or `./openapi-to-trpc.config.ts`. The two are mutually exclusive.
 *
 * The generator pipeline pulls in the OpenAPI parser, the TypeSpec compiler and oxc-parser.
 * `--help`, `--version`, `--completions` and every rejected command line must not pay for
 * that, so it is loaded past the guard clauses rather than at module scope.
 */
function generate(args: Command.Command.Config.Infer<typeof commandLine>) {
  return Effect.gen(function* () {
    const input = Option.getOrUndefined(args.input)
    const output = Option.getOrUndefined(args.output)
    const schema = Option.getOrUndefined(args.schema)
    const configPath = Option.getOrUndefined(args.config)

    if (configPath !== undefined && (input ?? output ?? schema) !== undefined) {
      return yield* showHelp(
        '--config cannot be combined with <input>, --output or --schema. A config file already names its own input and outputs.',
      )
    }
    if (input === undefined && (output ?? schema) !== undefined) {
      return yield* showHelp('--output and --schema describe an <input> document.')
    }
    // Past the guards, so `--help`, `--version` and a rejected command line never load the
    // OpenAPI parser, the TypeSpec compiler and oxc-parser.
    const [{ parseConfig, readConfig }, { openapiToTrpc }] = yield* Effect.promise(() =>
      Promise.all([import('../config/index.js'), import('../core/index.js')]),
    )
    const config =
      input === undefined
        ? yield* readConfig(configPath).pipe(
            // A config that is absent and was never asked for is the "ran `openapi-to-trpc`
            // with nothing" case, the one place where the usage block is the answer. A config
            // that is present and wrong already names the field, and the usage only buries it.
            Effect.mapError((error) =>
              configPath === undefined && error.notFound === true ? showHelp(error.message) : error,
            ),
          )
        : yield* parseConfig({ input, output, schema })
    return yield* Console.log(yield* openapiToTrpc(config))
  }).pipe(
    // A `CliError` is already something the runner renders — `ShowHelp` with the generated
    // help. Everything else is a config, generator or filesystem failure carrying a sentence.
    Effect.mapError((error) =>
      CliError.isCliError(error)
        ? error
        : new CliError.UserError({ cause: error, userMessage: error.message }),
    ),
  )
}

/**
 * The `openapi-to-trpc` command: parsing, validation, `--help`, `--version` and shell
 * completions are owned by `effect/cli`, {@link generate} is the rest.
 */
const command = Command.make(COMMAND_NAME, commandLine, generate).pipe(
  Command.withDescription('Generate tRPC routers from OpenAPI or TypeSpec'),
  Command.withExamples([
    {
      command: `${COMMAND_NAME} openapi.yaml`,
      description: 'Generate routers into src/routes and schemas into src/components',
    },
    {
      command: `${COMMAND_NAME} openapi.yaml -s valibot -o server/routers`,
      description: 'Pick the validator library and the router directory',
    },
    {
      command: COMMAND_NAME,
      description: `Run ./${DEFAULT_CONFIG_FILE}`,
    },
    {
      command: `${COMMAND_NAME} --config config/trpc.config.ts`,
      description: 'Run a config file from another location',
    },
  ]),
)

/**
 * Runs `openapi-to-trpc` against the arguments the `Stdio` service supplies — the process's own
 * on Node, a fixed list under `Stdio.layerTest`. `--version` is the manifest's, bundled in at
 * build time.
 */
export function cli(): Effect.Effect<void, CliError.CliError, Command.Environment> {
  return Command.run(command, { version: manifest.version })
}
