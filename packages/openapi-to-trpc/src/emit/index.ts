import path from 'node:path'

import { Effect } from 'effect'
import type { FileSystem, PlatformError } from 'effect'

import { WriteOptions } from '../context/index.js'
import { mkdir, writeFile } from '../file/index.js'
import { fmt } from '../format/index.js'
import type { FormatError } from '../format/index.js'

/**
 * Formats generated source and writes it to `output`, creating its directory on the way, as the
 * `WriteOptions` of the run ask.
 */
export function emit(
  code: string,
  output: string,
): Effect.Effect<void, FormatError | PlatformError.PlatformError, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const write = yield* WriteOptions
    const [formatted] = yield* Effect.all([fmt(code, write.format), mkdir(path.dirname(output))], {
      concurrency: 'unbounded',
    })
    yield* writeFile(output, formatted)
  })
}
