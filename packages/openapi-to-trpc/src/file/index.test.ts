import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { Effect } from 'effect'
import type { FileSystem } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import { exists, isFile, mkdir, readdir, readFile, writeFile } from './index.js'

let dir = ''

function useTmpDir() {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openapi-to-trpc-file-'))
}

function removeTmpDir() {
  fs.rmSync(dir, { recursive: true, force: true })
}

/** Runs a program of the file layer against the real filesystem. */
function run<A, E>(program: Effect.Effect<A, E, FileSystem.FileSystem>) {
  return Effect.runPromise(Effect.provide(program, NodeFileSystem.layer))
}

describe('mkdir', () => {
  beforeEach(useTmpDir)

  afterEach(removeTmpDir)

  it('creates nested directories and accepts an existing one', async () => {
    const deep = path.join(dir, 'a', 'b')

    await run(mkdir(deep))
    await run(mkdir(deep))

    expect(fs.statSync(deep).isDirectory()).toBe(true)
  })

  it('fails when a file is in the way', async () => {
    fs.writeFileSync(path.join(dir, 'file'), '')

    const error = await run(Effect.flip(mkdir(path.join(dir, 'file', 'sub'))))

    expect(error._tag).toBe('PlatformError')
  })
})

describe('exists', () => {
  beforeEach(useTmpDir)

  afterEach(removeTmpDir)

  it('answers whether a path is there', async () => {
    fs.writeFileSync(path.join(dir, 'a.ts'), '')

    await expect(run(exists(path.join(dir, 'a.ts')))).resolves.toBe(true)
    await expect(run(exists(path.join(dir, 'missing.ts')))).resolves.toBe(false)
  })

  it('takes a path under a file as absent', async () => {
    fs.writeFileSync(path.join(dir, 'a.ts'), '')

    await expect(run(exists(path.join(dir, 'a.ts', 'package.json')))).resolves.toBe(false)
  })
})

describe('isFile', () => {
  beforeEach(useTmpDir)

  afterEach(removeTmpDir)

  it('tells a file from a directory named as one', async () => {
    fs.writeFileSync(path.join(dir, 'a.ts'), '')
    fs.mkdirSync(path.join(dir, 'b.ts'))

    await expect(run(isFile(path.join(dir, 'a.ts')))).resolves.toBe(true)
    await expect(run(isFile(path.join(dir, 'b.ts')))).resolves.toBe(false)
  })

  it('fails on a path that is not there', async () => {
    const error = await run(Effect.flip(isFile(path.join(dir, 'missing.ts'))))

    expect(error._tag).toBe('PlatformError')
  })
})

describe('readdir', () => {
  beforeEach(useTmpDir)

  afterEach(removeTmpDir)

  it('lists entry names', async () => {
    fs.writeFileSync(path.join(dir, 'a.ts'), '')
    fs.writeFileSync(path.join(dir, 'b.ts'), '')

    const entries = await run(readdir(dir))

    expect([...entries].sort()).toStrictEqual(['a.ts', 'b.ts'])
  })

  // The router directory that is not there yet holds no router file.
  it('reads a missing directory as empty', async () => {
    await expect(run(readdir(path.join(dir, 'missing')))).resolves.toStrictEqual([])
  })

  it('fails on a file', async () => {
    fs.writeFileSync(path.join(dir, 'a.ts'), '')

    const error = await run(Effect.flip(readdir(path.join(dir, 'a.ts'))))

    expect(error._tag).toBe('PlatformError')
  })
})

describe('readFile', () => {
  beforeEach(useTmpDir)

  afterEach(removeTmpDir)

  it('reads UTF-8 contents', async () => {
    fs.writeFileSync(path.join(dir, 'a.ts'), 'const a = 1\n')

    await expect(run(readFile(path.join(dir, 'a.ts')))).resolves.toBe('const a = 1\n')
  })

  it('reads a missing file as null', async () => {
    await expect(run(readFile(path.join(dir, 'missing.ts')))).resolves.toBeNull()
  })

  it('fails on a directory', async () => {
    const error = await run(Effect.flip(readFile(dir)))

    expect(error._tag).toBe('PlatformError')
  })
})

describe('writeFile', () => {
  beforeEach(useTmpDir)

  afterEach(removeTmpDir)

  it('writes the contents', async () => {
    const file = path.join(dir, 'out.ts')

    await run(writeFile(file, 'x'))

    expect(fs.readFileSync(file, 'utf8')).toBe('x')
  })

  // An identical write is skipped so a watcher does not see a change that is none.
  it('leaves an identical file untouched', async () => {
    const file = path.join(dir, 'out.ts')
    fs.writeFileSync(file, 'x')
    const past = new Date('2020-01-01')
    fs.utimesSync(file, past, past)

    await run(writeFile(file, 'x'))

    expect(fs.statSync(file).mtime.getTime()).toBe(past.getTime())
  })
})
