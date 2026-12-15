import path from 'node:path'

import { Data, Effect, FileSystem } from 'effect'
import type { PlatformError } from 'effect'
import { parseOpenAPI } from 'oas-truth'
import { format } from 'oxfmt'
import type { FormatConfig } from 'oxfmt'

import type { Config } from '../config/index.js'
import { mergeRouter } from '../merge/index.js'
import { makeFiles, makeTargets } from './files.js'
import type { GeneratedFile, PackageRoot } from './files.js'

/** Parsing the document, generating from it or formatting the result failed. */
export class GenerateError extends Data.TaggedError('GenerateError')<{
  readonly message: string
}> {}

function toGenerateError(error: unknown) {
  return new GenerateError({ message: error instanceof Error ? error.message : String(error) })
}

/**
 * Parses `config.input`, generates every file and writes them concurrently through the
 * `FileSystem` the caller provides. Router files are merged into what is already there.
 */
export function openapiToTrpc(
  config: Config,
): Effect.Effect<string, GenerateError | PlatformError.PlatformError, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const parsed = yield* Effect.tryPromise({
      try: () => parseOpenAPI(config.input),
      catch: toGenerateError,
    })
    if (!parsed.ok) return yield* new GenerateError({ message: parsed.error })
    const packageRoot = yield* packageRoots(config)
    const existing = yield* routerDirectory(config)
    const files = yield* Effect.try({
      try: () => makeFiles(parsed.value, config, packageRoot, existing),
      catch: toGenerateError,
    })
    yield* Effect.all(
      files.map((file) => emit(file, config.format)),
      { concurrency: 'unbounded' },
    )
    return `openapi-to-trpc: ${config.input} (${config.schema})`
  })
}

/**
 * The `.ts` files already in the router directory with their code; none when it is not there
 * yet. A directory that is there and cannot be listed fails the run: taken for empty, every
 * router would be written to a new file.
 */
function routerDirectory(config: Config) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const directory = path.resolve(config.output)
    const found = yield* fs
      .exists(directory)
      .pipe(Effect.catchTag('PlatformError', () => Effect.succeed(false)))
    if (!found) return new Map<string, string>()
    const entries = yield* fs.readDirectory(directory)
    const names = entries.filter(isRouterFileName).toSorted()
    // A directory named `x.ts` is no router file; a file that cannot be read fails the run.
    const stats = yield* Effect.forEach(names, (name) => fs.stat(path.join(directory, name)), {
      concurrency: 'unbounded',
    })
    const files = names.filter((_, index) => stats[index]?.type === 'File')
    const codes = yield* Effect.forEach(
      files,
      (name) => fs.readFileString(path.join(directory, name)),
      { concurrency: 'unbounded' },
    )
    return new Map(files.map((name, index) => [name, codes[index] ?? ''] as const))
  })
}

/** Whether a file of the router directory can be a router file: no declaration file, no test. */
function isRouterFileName(entry: string) {
  return entry.endsWith('.ts') && !/\.(?:d|test|spec)\.ts$/u.test(entry)
}

/**
 * The package each generated file is written into, as `makeFiles` wants it: a file imports
 * another one of its package relatively, and one of another package by that one's `package`.
 * A package is what the nearest `package.json` above an output delimits.
 */
function packageRoots(config: Config) {
  return Effect.gen(function* () {
    const directories = outputDirectories(config)
    const roots = yield* Effect.forEach(directories, packageRootOf)
    const known = new Map(directories.map((dir, index) => [dir, roots[index]]))
    const packageRoot: PackageRoot = (file) => known.get(path.dirname(path.resolve(file)))
    return packageRoot
  })
}

/** The directory of the nearest `package.json` at or above `directory`. */
function packageRootOf(directory: string) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const directories: string[] = []
    for (let dir = directory; ; dir = path.dirname(dir)) {
      directories.push(dir)
      if (path.dirname(dir) === dir) break
    }
    // A directory that is not there yet holds no package.json.
    const found = yield* Effect.forEach(directories, (dir) =>
      fs
        .exists(path.join(dir, 'package.json'))
        .pipe(Effect.catchTag('PlatformError', () => Effect.succeed(false))),
    )
    return directories.find((_, index) => found[index])
  })
}

/** Every directory a generated file is written into: a split target is a directory of its own. */
function outputDirectories(config: Config) {
  return [
    ...new Set([
      path.resolve(config.output),
      ...makeTargets(config).map((target) =>
        target.split ? target.output : path.dirname(target.output),
      ),
      ...[config.type?.output, config.client?.output].flatMap((output) =>
        output === undefined ? [] : [path.dirname(path.resolve(output))],
      ),
    ]),
  ]
}

/** Merge (router files), format and write one file. */
function emit(file: GeneratedFile, options: FormatConfig | undefined) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const existing = file.merge
      ? yield* fs
          .readFileString(file.path)
          .pipe(Effect.catchTag('PlatformError', () => Effect.succeed(undefined)))
      : undefined
    const code =
      existing === undefined
        ? file.code
        : mergeRouter(existing, file.code, file.merge?.components ?? [])
    const formatted = yield* Effect.tryPromise({
      try: () =>
        format(file.path, code, { printWidth: 100, singleQuote: true, semi: false, ...options }),
      catch: toGenerateError,
    })
    if (formatted.errors.length > 0) {
      return yield* new GenerateError({
        message: formatted.errors.map((error) => `${file.path}: ${error.message}`).join('\n'),
      })
    }
    yield* fs.makeDirectory(path.dirname(file.path), { recursive: true })
    return yield* fs.writeFileString(file.path, formatted.code)
  })
}
