import { describe, expect, it } from 'vite-plus/test'

import { declaredNames, mergeRouter } from './index.js'

const generated = `import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'

const t=initTRPC.create()

export const postsRouter=t.router({getPosts:t.procedure.output(z.array(PostSchema)).query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})}),postPosts:t.procedure.input(PostSchema).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`

describe('mergeRouter', () => {
  it('keeps the code of a file without the router and appends the generated declarations it lacks', () => {
    const existing = `import { db } from '../db'

const t = initTRPC.create()

export const helper = () => db.posts.count()
`
    expect(mergeRouter(existing, generated, ['../components']))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'
import { db } from '../db'

const t = initTRPC.create()

export const helper = () => db.posts.count()


export const postsRouter=t.router({getPosts:t.procedure.output(z.array(PostSchema)).query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})}),postPosts:t.procedure.input(PostSchema).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`)
  })

  it('keeps hand-written code and resolvers, regenerating imports and the input and output', () => {
    const existing = `import { initTRPC } from '@trpc/server'
import { OldSchema } from '../components'
import { db } from '../db'

const t = initTRPC.context<{ userId: string }>().create()

const take = 10

export const postsRouter = t.router({
  getPosts: t.procedure.output(OldSchema).query(async () => db.posts.findMany({ take })),
  deletePosts: t.procedure.mutation(async () => db.posts.deleteMany()),
})
`
    expect(mergeRouter(existing, generated, ['../components']))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'


import { db } from '../db'

const t = initTRPC.context<{ userId: string }>().create()

const take = 10

export const postsRouter = t.router({
  getPosts: t.procedure.output(z.array(PostSchema)).query(async () => db.posts.findMany({ take })),
postPosts:t.procedure.input(PostSchema).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})
`)
  })

  it('keeps the procedure a resolver builds on, its middleware, its metadata and comments', () => {
    const existing = `export const postsRouter = t.router({
  // Signed-in users only
  getPosts: authed.use(audit).meta({ cache: true }).output(OldSchema).query(async () => []),
  postPosts: authed.input(OldSchema).mutation(async ({ input }) => db.posts.create(input)),
})
`
    expect(mergeRouter(existing, generated, ['../components']))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'
export const postsRouter = t.router({
  // Signed-in users only
  getPosts: authed.use(audit).meta({ cache: true }).output(z.array(PostSchema)).query(async () => []),
  postPosts: authed.input(PostSchema).mutation(async ({ input }) => db.posts.create(input)),
})
`)
  })

  it('adds the input and output the document declares and drops the ones it no longer does', () => {
    const existing = `export const postsRouter = t.router({
  getPosts: t.procedure.input(OldSchema).query(async () => []),
  postPosts: t.procedure.mutation(async () => null),
})
`
    expect(mergeRouter(existing, generated, ['../components']))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'
export const postsRouter = t.router({
  getPosts: t.procedure.output(z.array(PostSchema)).query(async () => []),
  postPosts: t.procedure.input(PostSchema).mutation(async () => null),
})
`)
  })

  it('keeps the names the file imports itself from a library the generator imports', () => {
    const next = `import {initTRPC,TRPCError} from '@trpc/server'
import { Schema } from 'effect'
import {PostSchema} from '../components'

const t=initTRPC.create()

export const postsRouter=t.router({getPosts:t.procedure.output(Schema.toStandardSchemaV1(PostSchema)).query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`
    const existing = `import { initTRPC, TRPCError, type inferRouterOutputs } from '@trpc/server'
import type { AnyRouter } from '@trpc/server'
import * as trpc from '@trpc/server'
import { Effect, Schema } from 'effect'
import { Effect as Fx, Layer } from 'effect'
import { OldSchema, PostSchema } from '../components'

export const postsRouter = t.router({
  getPosts: t.procedure.output(OldSchema).query(() => Effect.runPromise(Effect.succeed([]))),
})
`
    const lines = mergeRouter(existing, next, ['../components']).split('\n')
    expect(lines.filter((line) => line !== '')).toStrictEqual([
      "import {initTRPC,TRPCError,type inferRouterOutputs,type AnyRouter} from '@trpc/server'",
      "import { Schema,Effect,Effect as Fx,Layer } from 'effect'",
      "import {PostSchema} from '../components'",
      "import * as trpc from '@trpc/server'",
      'export const postsRouter = t.router({',
      '  getPosts: t.procedure.output(Schema.toStandardSchemaV1(PostSchema)).query(() => Effect.runPromise(Effect.succeed([]))),',
      '})',
    ])
  })

  it('lists the names beside a generated namespace import of the same library', () => {
    const existing = `import { ZodError } from 'zod'
import * as z from 'zod'

export const postsRouter = t.router({})
`
    expect(
      mergeRouter(existing, generated, ['../components']).split('\n').slice(0, 4),
    ).toStrictEqual([
      "import {initTRPC,TRPCError} from '@trpc/server'",
      "import * as z from 'zod'",
      "import {PostSchema} from '../components'",
      "import {ZodError} from 'zod'",
    ])
  })

  it('keeps router entries that are not procedures', () => {
    const existing = `export const postsRouter = t.router({
  ...shared,
  admin: adminRouter,
  getPosts: getPostsProcedure
})
`
    expect(mergeRouter(existing, generated, ['../components']))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'
export const postsRouter = t.router({
  ...shared,
  admin: adminRouter,
  getPosts: getPostsProcedure
,postPosts:t.procedure.input(PostSchema).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})
`)
  })

  it('removes a procedure that left the document with its comments, and not the comma in one', () => {
    const existing = `export const postsRouter = t.router({
  getPosts: t.procedure.output(OldSchema).query(async () => []),
  // Gone, with this comment
  deletePosts: t.procedure.mutation(async () => null) /* a comma, in a comment */ ,
  postPosts: t.procedure.input(OldSchema).mutation(async () => null), // kept, as is
})
`
    expect(mergeRouter(existing, generated, ['../components']))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'
export const postsRouter = t.router({
  getPosts: t.procedure.output(z.array(PostSchema)).query(async () => []),
  postPosts: t.procedure.input(PostSchema).mutation(async () => null), // kept, as is
})
`)
  })

  it('keeps a procedure whose resolver is not called by name', () => {
    const existing = `export const postsRouter = t.router({
  getPosts: (t.procedure.output(OldSchema).query(async () => [])),
  'postPosts': t.procedure.input(OldSchema)['mutation'](async () => null),
})
`
    expect(mergeRouter(existing, generated, ['../components']))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'
export const postsRouter = t.router({
  getPosts: (t.procedure.output(OldSchema).query(async () => [])),
  'postPosts': t.procedure.input(OldSchema)['mutation'](async () => null),
postPosts:t.procedure.input(PostSchema).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})
`)
  })

  it('leaves a file that does not parse exactly as it is', () => {
    const existing = `import { OldSchema } from '../components'

export const postsRouter = t.router({
  getPosts: t.procedure.output(OldSchema).query(async () => [
})
`
    expect(mergeRouter(existing, generated, ['../components'])).toBe(existing)
  })

  it('answers the generated file when it declares no router', () => {
    expect(mergeRouter('export const kept = 1\n', 'export const other = 2', [])).toBe(
      'export const other = 2',
    )
  })
})

describe('declaredNames', () => {
  it('lists the top-level variables of a router file', () => {
    expect(
      declaredNames(`const t = initTRPC.create()
// const commentedRouter = 1
export const postsRouter = t.router({})
function make() {
  const nestedRouter = 'const stringRouter = 1'
  return nestedRouter
}
`),
    ).toStrictEqual(['t', 'postsRouter'])
  })

  it('lists nothing for a file that does not parse', () => {
    expect(declaredNames('export const postsRouter = t.router({')).toStrictEqual([])
  })
})
