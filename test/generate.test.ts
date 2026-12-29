import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { fetchRequestHandler } from '@trpc/server/adapters/fetch'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

import { OUT } from './setup.js'

describe('generated routers', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each(['zod', 'valibot', 'arktype', 'effect'])(
    'validate at runtime with %s',
    async (schema) => {
      const { appRouter } = await import(`./__generated__/${schema}/routes/index.ts`)
      const caller = appRouter.createCaller({})
      await expect(caller.posts.getPostsPostId({ postId: 0 })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      })
      await expect(
        caller.posts.putPostsPostId({ postId: 1, body: { title: 'a' } }),
      ).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' })
    },
  )

  it.each(['zod', 'valibot', 'arktype', 'effect'])(
    'put an optional body that requires a field under body, and leave it out, with %s',
    async (schema) => {
      const { appRouter } = await import(`./__generated__/${schema}/routes/index.ts`)
      const caller = appRouter.createCaller({})
      await expect(caller.posts.putPostsPostId({ postId: 1 })).rejects.toMatchObject({
        code: 'NOT_IMPLEMENTED',
      })
      await expect(caller.posts.putPostsPostId({ postId: 1, body: {} })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      })
    },
  )

  it.each(['zod', 'valibot', 'arktype', 'effect'])(
    'leave out an optional body that is all the input, and check it when given, with %s',
    async (schema) => {
      const { appRouter } = await import(`./__generated__/${schema}/routes/index.ts`)
      const caller = appRouter.createCaller({})
      await expect(caller.posts.postPostsImport()).rejects.toMatchObject({
        code: 'NOT_IMPLEMENTED',
      })
      await expect(caller.posts.postPostsImport([{ title: 'a' }])).rejects.toMatchObject({
        code: 'NOT_IMPLEMENTED',
      })
      await expect(caller.posts.postPostsImport([{ title: '' }])).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      })
    },
  )

  it.each(['zod', 'valibot', 'arktype', 'effect'])(
    'check a query parameter given by JSON content with %s',
    async (schema) => {
      const { appRouter } = await import(`./__generated__/${schema}/routes/index.ts`)
      const caller = appRouter.createCaller({})
      await expect(caller.posts.getPostsSearch({ limit: 1 })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      })
      await expect(caller.posts.getPostsSearch({ filter: { q: '' } })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      })
      await expect(
        caller.posts.getPostsSearch({ filter: { q: 'ok' }, limit: 0 }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
      await expect(
        caller.posts.getPostsSearch({ filter: { q: 'ok' }, limit: 1 }),
      ).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' })
    },
  )

  it.each(['zod', 'valibot', 'arktype', 'effect'])(
    'keep every field of a body flattened next to a parameter with %s',
    async (schema) => {
      const { appRouter } = await import(`./__generated__/${schema}/routes/index.ts`)
      const caller = appRouter.createCaller({})
      const label = { postId: 1, name: 'n', toString: 'x', valueOf: null }
      // The resolver answers what the validator handed it.
      await expect(caller.posts.postPostsPostIdLabels(label)).resolves.toStrictEqual(label)
      await expect(
        caller.posts.postPostsPostIdLabels({ ...label, valueOf: 'y' }),
      ).resolves.toStrictEqual({ ...label, valueOf: 'y' })
      const invalid: readonly object[] = [
        { postId: 1, toString: 'x', valueOf: null },
        { ...label, name: '' },
        { postId: 1, name: 'n', valueOf: null },
        { postId: 1, name: 'n', toString: 'x' },
        { ...label, postId: 0 },
      ]
      await Promise.all(
        invalid.map((input) =>
          expect(caller.posts.postPostsPostIdLabels(input)).rejects.toMatchObject({
            code: 'BAD_REQUEST',
          }),
        ),
      )
    },
  )

  it.each(['zod', 'valibot', 'arktype', 'effect'])(
    'leave out an optional body under body and check it when given with %s',
    async (schema) => {
      const { appRouter } = await import(`./__generated__/${schema}/routes/index.ts`)
      const caller = appRouter.createCaller({})
      await expect(caller.posts.postPostsPostIdNotes({ postId: 1 })).rejects.toMatchObject({
        code: 'NOT_IMPLEMENTED',
      })
      await expect(
        caller.posts.postPostsPostIdNotes({ postId: 1, body: ['a'] }),
      ).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' })
      await expect(
        caller.posts.postPostsPostIdNotes({ postId: 1, body: [''] }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    },
  )

  it.each(['zod', 'valibot', 'arktype', 'effect'])(
    'let a request leave out a read-only property and a response a write-only one with %s',
    async (schema) => {
      const { appRouter } = await import(`./__generated__/${schema}/routes/index.ts`)
      const caller = appRouter.createCaller({})
      const account = { email: 'a@example.com', password: 'secret12' }
      // The resolver answers the account without its password, which only a request carries.
      await expect(caller.accounts.postAccounts(account)).resolves.toStrictEqual({
        id: 1,
        email: 'a@example.com',
      })
      // A read-only property that is sent is still checked, and the other required ones stay so.
      await expect(caller.accounts.postAccounts({ ...account, id: 0 })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      })
      await expect(caller.accounts.postAccounts({ email: 'a@example.com' })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      })
    },
  )

  it.each(['zod', 'valibot', 'arktype', 'effect'])(
    'check a parameter whose schema is a boolean with %s',
    async (schema) => {
      const { appRouter } = await import(`./__generated__/${schema}/routes/index.ts`)
      const caller = appRouter.createCaller({})
      // true takes any value, and the resolver is handed it as it was sent.
      await expect(
        caller.accounts.getAccountsLookup({ include: { any: ['value'] } }),
      ).resolves.toStrictEqual({ include: { any: ['value'] } })
      await expect(caller.accounts.getAccountsLookup({})).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      })
      // false takes no value, so the optional legacy may only be left out.
      await expect(
        caller.accounts.getAccountsLookup({ include: 1, legacy: 1 }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    },
  )

  it.each(['zod', 'valibot', 'arktype', 'effect'])(
    'load recursive schemas with %s',
    async (schema) => {
      const { appRouter } = await import(`./__generated__/recursive/${schema}/routes/index.ts`)
      await expect(appRouter.createCaller({}).categories.getCategories()).rejects.toMatchObject({
        code: 'NOT_IMPLEMENTED',
      })
    },
  )

  it('calls the router over HTTP through the generated client', async () => {
    const { appRouter } = await import('./__generated__/zod/routes/index.ts')
    const requests: RequestInit[] = []
    // The client's link calls the global fetch; it is answered by the generated router behind
    // tRPC's fetch adapter, mounted where API_URL points.
    vi.stubEnv('API_URL', 'http://localhost/trpc')
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
      requests.push(init)
      return fetchRequestHandler({
        endpoint: '/trpc',
        req: new Request(input, init),
        router: appRouter,
        createContext: () => ({}),
      })
    })
    const { client } = await import('./__generated__/zod/client.ts')
    await expect(client.posts.getPostsPostId.query({ postId: 0 })).rejects.toMatchObject({
      data: { code: 'BAD_REQUEST' },
    })
    await expect(
      client.posts.putPostsPostId.mutate({ postId: 1, body: { title: 'a' } }),
    ).rejects.toMatchObject({ data: { code: 'NOT_IMPLEMENTED' } })
    // An input a call may leave out is sent as nothing at all.
    await expect(client.posts.postPostsImport.mutate()).rejects.toMatchObject({
      data: { code: 'NOT_IMPLEMENTED' },
    })
    // An input that holds itself is sent as it is, less its undefined keys; zod drops the
    // key the schema does not know.
    const input: { limit: undefined; self?: object } = { limit: undefined }
    input.self = input
    await expect(client.posts.getPosts.query(input)).rejects.toMatchObject({
      data: { code: 'NOT_IMPLEMENTED' },
    })
    expect(requests.map((request) => request.credentials)).toStrictEqual([
      'include',
      'include',
      'include',
      'include',
    ])
  })

  // Where each layout's client sends its requests (see LAYOUTS in setup.ts), and so where the
  // router is mounted: the zod and effect clients read it from the environment, the arktype one
  // from its env module, and the valibot one is left on the default, the same-origin `/`.
  it.each([
    ['zod', '/trpc'],
    ['valibot', '/'],
    ['arktype', '/trpc'],
    ['effect', '/trpc'],
  ])('sends an int64 a resolver returns to the %s client as a bigint', async (schema, endpoint) => {
    const { appRouter } = await import(`./__generated__/${schema}/routes/index.ts`)
    vi.stubEnv('API_URL', 'http://localhost/trpc')
    vi.stubEnv('VITE_API_URL', 'http://localhost/trpc')
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) =>
      fetchRequestHandler({
        endpoint,
        // The valibot client asks for a same-origin path, which a page resolves on its origin.
        req: new Request(
          new URL(input instanceof Request ? input.url : input, 'http://localhost'),
          init,
        ),
        router: appRouter,
        createContext: () => ({}),
      }),
    )
    const { client } = await import(`./__generated__/${schema}/client.ts`)
    // The output validator decodes `views` into a bigint, which JSON alone cannot carry.
    await expect(client.posts.getPostsPostId.query({ postId: 1 })).resolves.toStrictEqual({
      id: 1,
      title: 'a',
      author: { id: '00000000-0000-4000-8000-000000000000', name: 'n' },
      views: 5n,
    })
    // The client leaves out an optional key passed as `undefined`, as JSON alone did: superjson
    // would send it, and the validators of an optional key refuse one that is there and undefined.
    await expect(client.posts.getPosts.query({ limit: undefined })).rejects.toMatchObject({
      data: { code: 'NOT_IMPLEMENTED' },
    })
  })

  it('does not annotate effect recursive schemas as Codec<any>', () => {
    const code = fs.readFileSync(path.join(OUT, 'recursive/effect/components.ts'), 'utf8')
    expect(
      Array.from(code.matchAll(/Schema\.Codec<(?<type>[^>]+)>/gu), (match) => match.groups?.type),
    ).toStrictEqual(['Comment, unknown', 'Category, unknown', 'CategoryRef, unknown'])
  })

  it('type-check with tsc', () => {
    const dir = import.meta.dirname
    const output = (() => {
      try {
        return execFileSync(path.join(dir, 'node_modules/.bin/tsc'), ['-p', dir], {
          encoding: 'utf8',
        })
      } catch (error) {
        return error instanceof Error && 'stdout' in error ? String(error.stdout) : String(error)
      }
    })()
    expect(output).toBe('')
  })
})
