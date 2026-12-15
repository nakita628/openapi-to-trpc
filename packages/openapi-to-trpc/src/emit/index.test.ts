import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import { WriteOptions } from '../context/index.js'
import { emit } from './index.js'

describe('emit', () => {
  let dir = ''

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openapi-to-trpc-emit-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('formats the code and writes it, creating the directory', async () => {
    const file = path.join(dir, 'a', 'b', 'out.ts')

    await Effect.runPromise(Effect.provide(emit('const x = "1";', file), NodeFileSystem.layer))

    expect(fs.readFileSync(file, 'utf8')).toBe("const x = '1'\n")
  })

  it('formats with the `format` of the WriteOptions of the run', async () => {
    const file = path.join(dir, 'out.ts')

    await Effect.runPromise(
      Effect.provide(
        emit('const x = "1"', file).pipe(
          Effect.provideService(WriteOptions, { format: { semi: true } }),
        ),
        NodeFileSystem.layer,
      ),
    )

    expect(fs.readFileSync(file, 'utf8')).toBe("const x = '1';\n")
  })

  it('fails with FormatError and writes nothing for invalid code', async () => {
    const file = path.join(dir, 'out.ts')

    const error = await Effect.runPromise(
      Effect.flip(Effect.provide(emit('const = ;', file), NodeFileSystem.layer)),
    )

    expect({ _tag: error._tag, message: error.message }).toStrictEqual({
      _tag: 'FormatError',
      message: 'Unexpected token',
    })
    expect(fs.existsSync(file)).toBe(false)
  })
})
