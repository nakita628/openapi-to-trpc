import { Effect, FileSystem } from 'effect'
import type { PlatformError } from 'effect'

// Every function below reads `FileSystem` out of the environment, so a program that uses
// them provides Node's once at its boundary: the CLI through `NodeServices.layer`.

/** Creates the directory and its parents. An existing directory is not an error. */
export function mkdir(
  dir: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory(dir, { recursive: true })
  })
}

/**
 * Whether a path exists. A path that cannot be checked — under a file, say — is taken as
 * absent rather than failing the caller.
 */
export function exists(path: string): Effect.Effect<boolean, never, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return yield* fs.exists(path).pipe(Effect.orElseSucceed(() => false))
  })
}

/** Whether a path is a file: a directory named `users.ts` is not one. */
export function isFile(
  path: string,
): Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const info = yield* fs.stat(path)
    return info.type === 'File'
  })
}

/** Entry names of a directory. A directory that does not exist reads as empty. */
export function readdir(
  dir: string,
): Effect.Effect<readonly string[], PlatformError.PlatformError, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const entries: readonly string[] = yield* fs.readDirectory(dir).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === 'NotFound',
        () => Effect.succeed<string[]>([]),
      ),
    )
    return entries
  })
}

/** Contents of a UTF-8 file, or `null` when the file does not exist. */
export function readFile(
  path: string,
): Effect.Effect<string | null, PlatformError.PlatformError, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return yield* fs.readFileString(path).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === 'NotFound',
        () => Effect.succeed(null),
      ),
    )
  })
}

/**
 * Writes a UTF-8 file, leaving it untouched when the contents already match.
 *
 * Skipping the identical write is what keeps a watcher (a dev server, `tsc --watch`) from
 * seeing a change in a file a run did not change, so it is part of the contract, not an
 * optimization. An unreadable existing file falls through to the write rather than failing here.
 */
export function writeFile(
  path: string,
  content: string,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const existing = yield* fs.readFileString(path).pipe(Effect.orElseSucceed(() => null))
    if (existing === content) return
    yield* fs.writeFileString(path, content)
  })
}
