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
 * what is already there, all of them before anything is written. The `FileSystem` everything writes through comes from the caller's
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
    // Every router file is merged before the first file is written: a merge that is refused
    // leaves the output as it was.
    const merged = yield* Effect.forEach(files, mergeFile)
    yield* Effect.forEach(merged, (file) => emit(file.code, file.path), { discard: true })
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
    // No declaration file and no test is a router file, and neither is a directory named
    // `x.ts`; a file that cannot be read fails the run.
    const candidates = yield* Effect.forEach(
      entries
        .filter((entry) => entry.endsWith('.ts') && !/\.(?:d|test|spec)\.ts$/u.test(entry))
        .toSorted(),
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

/**
 * The code to write for one file. A router file is merged into what is already there, so the
 * hand-written parts of it survive; one that cannot be read fails the run rather than being
 * overwritten, and so does one the merge refuses, with the sentence the merge says why in.
 */
function mergeFile(file: GeneratedFile) {
  return Effect.gen(function* () {
    const { merge } = file
    if (merge === undefined) return file
    const existing = yield* readFile(file.path)
    if (existing === null) return file
    const code = yield* Effect.try({
      try: () => mergeRouter(existing, file.code, merge.components, merge.shared),
      catch: (cause) =>
        new GenerateError({
          message: `${path.relative(process.cwd(), file.path)}: ${cause instanceof Error ? cause.message : String(cause)}`,
        }),
    })
    return { path: file.path, code }
  })
}
