// Every generated file, byte for byte.
//
// setup.ts (the suite's global setup) writes __generated__: every layout of specs/openapi.yaml,
// merged into the router file a user already wrote, and specs/recursive.yaml for every library.
// This file holds that tree to the golden copy committed as expected/: the same set of files,
// and the same contents, formatting included. A change in generated output — a different
// import order, a renamed identifier, a resolver the merge dropped — fails here, in the file
// that changed, with a diff of the generated source.
//
// To accept a change on purpose, read the diff, decide the new output is right, and run
// `pnpm --filter ./test update-expected`, which regenerates and copies __generated__ over
// expected/. The commit then shows the generator's change as a change in its output.
import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vite-plus/test'

import { EXPECTED, OUT } from './setup.js'

/** Every file under `dir`, as POSIX paths relative to it, in the order the directory lists them. */
function listFiles(dir: string): readonly string[] {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(dir, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'),
    )
}

describe('generated output', () => {
  const files = listFiles(EXPECTED)

  it('is the expected set of files', () => {
    // As sets: the two directories need not list their files in the same order.
    expect(new Set(listFiles(OUT))).toStrictEqual(new Set(files))
  })

  it.each(files)('%s', (file) => {
    expect(fs.readFileSync(path.join(OUT, file), 'utf8')).toBe(
      fs.readFileSync(path.join(EXPECTED, file), 'utf8'),
    )
  })
})
