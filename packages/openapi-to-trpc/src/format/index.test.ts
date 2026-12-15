import { Effect } from 'effect'
import { describe, expect, it } from 'vite-plus/test'

import { fmt } from './index.js'

describe('fmt', () => {
  it('formats with the defaults (printWidth 100, single quotes, no semicolons)', async () => {
    await expect(Effect.runPromise(fmt('const x = "hello";'))).resolves.toBe("const x = 'hello'\n")
  })

  it('formats with the config it is given over the defaults', async () => {
    await expect(Effect.runPromise(fmt('const x = "hello"', { semi: true }))).resolves.toBe(
      "const x = 'hello';\n",
    )
  })

  it('fails with FormatError on source oxfmt cannot parse', async () => {
    const error = await Effect.runPromise(Effect.flip(fmt('const = ;')))

    expect({ _tag: error._tag, message: error.message }).toStrictEqual({
      _tag: 'FormatError',
      message: 'Unexpected token',
    })
  })
})
