import path from 'node:path'

import { Effect } from 'effect'
import type { FileSystem } from 'effect'

import type { Config } from '../config/index.js'
import { exists } from '../file/index.js'
import { makeTargets } from './files.js'
import type { PackageRoot } from './files.js'

/** The directories from `dir` up to the root, closest first. */
function ancestors(dir: string): readonly string[] {
  const parent = path.dirname(dir)
  return parent === dir ? [dir] : [dir, ...ancestors(parent)]
}

/**
 * The directory of the nearest `package.json` at or above `dir`, or `undefined` when there
 * is none. `dir` need not exist yet: a directory that is not there holds no `package.json`.
 */
function packageRootOf(dir: string) {
  return Effect.gen(function* () {
    const candidates = ancestors(dir)
    const found = yield* Effect.forEach(
      candidates,
      (candidate) => exists(path.join(candidate, 'package.json')),
      { concurrency: 'unbounded' },
    )
    return candidates.find((_, index) => found[index] === true)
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

/**
 * The package each generated file is written into, as `makeFiles` wants it: a file imports
 * another one of its package relatively, and one of another package by that one's `package`.
 * A package is what the nearest `package.json` above an output delimits.
 */
export function resolvePackageRoots(
  config: Config,
): Effect.Effect<PackageRoot, never, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    const directories = outputDirectories(config)
    const roots = yield* Effect.forEach(directories, packageRootOf, { concurrency: 'unbounded' })
    const known = new Map(directories.map((dir, index) => [dir, roots[index]]))
    const packageRoot: PackageRoot = (file) => known.get(path.dirname(path.resolve(file)))
    return packageRoot
  })
}
