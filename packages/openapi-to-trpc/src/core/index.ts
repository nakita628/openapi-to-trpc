import path from 'node:path'

import { Data, Effect } from 'effect'
import type { FileSystem, PlatformError } from 'effect'

import type { Config } from '../config/index.js'
import { WriteOptions } from '../context/index.js'
import { emit } from '../emit/index.js'
import { isFile, readdir, readFile } from '../file/index.js'
import type { FormatError } from '../format/index.js'
import { mergeRouter } from '../merge/index.js'
import { parseOpenAPI } from '../openapi/index.js'
import type { OpenAPIError } from '../openapi/index.js'
import { makeFiles } from './files.js'
import type { GeneratedFile } from './files.js'
import { resolvePackageRoots } from './packages.js'

/** The document holds what the generators cannot write: the message says what, and where. */
export class GenerateError extends Data.TaggedError('GenerateError')<{
  readonly message: string
}> {}

/**
 * Parses `config.input`, generates every file and writes them one at a time, stopping at the
 * first failure, formatted with the `format` block of the config. Router files are merged into
 * what is already there. The `FileSystem` everything writes through comes from the caller's
 * environment.
 */
export function openapiToTrpc(
  config: Config,
): Effect.Effect<
  string,
  OpenAPIError | GenerateError | FormatError | PlatformError.PlatformError,
  FileSystem.FileSystem
> {
  return Effect.gen(function* () {
    const openapi = yield* parseOpenAPI(config.input)
    const packageRoot = yield* resolvePackageRoots(config)
    const existing = yield* readRouterFiles(path.resolve(config.output))
    // The generators are plain functions: what they cannot write, they throw a sentence about.
    const files = yield* Effect.try({
      try: () => makeFiles(openapi, config, packageRoot, existing),
      catch: (cause) =>
        new GenerateError({ message: cause instanceof Error ? cause.message : String(cause) }),
    })
    yield* Effect.forEach(files, writeFile, { discard: true })
    return `openapi-to-trpc: ${config.input} (${config.schema})`
  }).pipe(Effect.provideService(WriteOptions, { format: config.format ?? {} }))
}

/**
 * The `.ts` files already in the router directory with their code; none when it is not there
 * yet. A directory that is there and cannot be listed fails the run: taken for empty, every
 * router would be written to a new file.
 */
function readRouterFiles(directory: string) {
  return Effect.gen(function* () {
    const entries = yield* readdir(directory)
    // A directory named `x.ts` is no router file; a file that cannot be read fails the run.
    const candidates = yield* Effect.forEach(
      entries.filter(isRouterFileName).toSorted(),
      (name) => Effect.map(isFile(path.join(directory, name)), (found) => ({ name, found })),
      { concurrency: 'unbounded' },
    )
    const files = yield* Effect.forEach(
      candidates.filter((candidate) => candidate.found),
      ({ name }) => Effect.map(readFile(path.join(directory, name)), (code) => ({ name, code })),
      { concurrency: 'unbounded' },
    )
    // A file that went away between the listing and the read is not there.
    return new Map(
      files.flatMap(({ name, code }) => (code === null ? [] : [[name, code] as const])),
    )
  })
}

/** Whether a file of the router directory can be a router file: no declaration file, no test. */
function isRouterFileName(entry: string) {
  return entry.endsWith('.ts') && !/\.(?:d|test|spec)\.ts$/u.test(entry)
}

/**
 * Writes one file. A router file is first merged into what is already there, so the
 * hand-written parts of it survive; one that cannot be read fails the run rather than being
 * overwritten.
 */
function writeFile(file: GeneratedFile) {
  return Effect.gen(function* () {
    if (file.merge === undefined) return yield* emit(file.code, file.path)
    const existing = yield* readFile(file.path)
    const code =
      existing === null ? file.code : mergeRouter(existing, file.code, file.merge.components)
    return yield* emit(code, file.path)
  })
}
