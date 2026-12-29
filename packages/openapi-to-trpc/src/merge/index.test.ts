import { describe, expect, it } from 'vite-plus/test'

import { declaredNames, mergeRouter } from './index.js'

const generated = `import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'

const t=initTRPC.create()

export const postsRouter=t.router({getPosts:t.procedure.output(z.array(PostSchema)).query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})}),postPosts:t.procedure.input(PostSchema).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`

const stub = `query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})`

const head = `import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'

const t=initTRPC.create()

`

/** `/users/my-profile` and `/users/my_profile`, which both spell `getUsersMyProfile`. */
const profiles = `${head}export const usersRouter=t.router({
/** GET /users/my-profile */
getUsersMyProfile:t.procedure.output(z.literal('A')).${stub},
/** GET /users/my_profile */
getUsersMyProfile2:t.procedure.output(z.literal('B')).${stub}})`

/** The same document with its two paths in the other order. */
const reordered = `${head}export const usersRouter=t.router({
/** GET /users/my_profile */
getUsersMyProfile:t.procedure.output(z.literal('B')).${stub},
/** GET /users/my-profile */
getUsersMyProfile2:t.procedure.output(z.literal('A')).${stub}})`

/** The same document without its first path. */
const second = `${head}export const usersRouter=t.router({
/** GET /users/my_profile */
getUsersMyProfile:t.procedure.output(z.literal('B')).${stub}})`

const shared = ['getUsersMyProfile', 'getUsersMyProfile2']

const implemented = `export const usersRouter = t.router({
  /** GET /users/my-profile */
  getUsersMyProfile: t.procedure.output(z.string()).query(() => readA()),
  /** GET /users/my_profile */
  getUsersMyProfile2: t.procedure.output(z.string()).query(() => readB()),
})
`

/** A file written before a procedure said its operation. */
const unnamed = `export const usersRouter = t.router({
  getUsersMyProfile: t.procedure.output(z.string()).query(() => readA()),
  // The other spelling
  getUsersMyProfile2: t.procedure.output(z.string()).query(() => readB()),
})
`

/** The same code with the second procedure under a name of its own. */
function other(code: string) {
  return code.replace('getUsersMyProfile2', 'getUsersOther')
}

function refusal(existing: string, next: string, names: readonly string[]) {
  try {
    return mergeRouter(existing, next, [], names)
  } catch (error) {
    return error instanceof Error ? `refused: ${error.message}` : error
  }
}

describe('mergeRouter operations', () => {
  it('keeps each resolver with its operation when the paths of a shared name change order', () => {
    expect(mergeRouter(implemented, reordered, [], shared))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
export const usersRouter = t.router({
  /** GET /users/my-profile */
  getUsersMyProfile2: t.procedure.output(z.literal('A')).query(() => readA()),
  /** GET /users/my_profile */
  getUsersMyProfile: t.procedure.output(z.literal('B')).query(() => readB()),
})
`)
  })

  it('keeps the resolver of the operation that stays when the first of a shared name leaves', () => {
    expect(mergeRouter(implemented, second, []))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
export const usersRouter = t.router({
  /** GET /users/my_profile */
  getUsersMyProfile: t.procedure.output(z.literal('B')).query(() => readB()),
})
`)
  })

  it('refuses a procedure without a comment whose name operations share', () => {
    expect(refusal(unnamed, profiles, shared)).toBe(
      'refused: the procedure getUsersMyProfile does not say which operation it implements, and getUsersMyProfile is a name that more than one operation has been given: they are numbered in document order (getUsersMyProfile, getUsersMyProfile2), so after a change to the document the name alone may belong to another operation, and its resolver would be given to that one. Write the operation above the procedure, and above every procedure numbered with it, as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again. In the document as it is now, getUsersMyProfile is GET /users/my-profile.',
    )
  })

  it('refuses a procedure without a comment when one numbered after it is about to go', () => {
    expect(refusal(unnamed, second, [])).toBe(
      'refused: the procedure getUsersMyProfile does not say which operation it implements, and getUsersMyProfile is a name that more than one operation has been given: they are numbered in document order (getUsersMyProfile, getUsersMyProfile2), so after a change to the document the name alone may belong to another operation, and its resolver would be given to that one. Write the operation above the procedure, and above every procedure numbered with it, as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again. In the document as it is now, getUsersMyProfile is GET /users/my_profile.',
    )
  })

  it('writes the operation above a procedure that has no comment and a name of its own', () => {
    expect(mergeRouter(other(unnamed), other(profiles), []))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
export const usersRouter = t.router({
  /** GET /users/my-profile */
getUsersMyProfile: t.procedure.output(z.literal('A')).query(() => readA()),
  // The other spelling
  /** GET /users/my_profile */
getUsersOther: t.procedure.output(z.literal('B')).query(() => readB()),
})
`)
  })

  it('keeps a resolver under its name when its path is spelled anew, and names the new path', () => {
    const existing = `export const usersRouter = t.router({
  /** GET /users/myProfile */
  getUsersMyProfile: t.procedure.output(z.string()).query(() => readB()),
})
`
    expect(mergeRouter(existing, second, [])).toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
export const usersRouter = t.router({
  /** GET /users/my_profile */
  getUsersMyProfile: t.procedure.output(z.literal('B')).query(() => readB()),
})
`)
  })

  it('pairs nothing by a shared name that names another operation, and adds the new one', () => {
    const existing = `export const usersRouter = t.router({
  /** GET /users/myProfile */
  getUsersMyProfile2: t.procedure.output(z.string()).query(() => readC()),
  /** GET /users/my_profile */
  getUsersMyProfile: t.procedure.output(z.string()).query(() => readB()),
})
`
    expect(mergeRouter(existing, reordered, [], shared))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
export const usersRouter = t.router({
  /** GET /users/my_profile */
  getUsersMyProfile: t.procedure.output(z.literal('B')).query(() => readB()),
/** GET /users/my-profile */
getUsersMyProfile2:t.procedure.output(z.literal('A')).query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})
`)
  })

  it('takes a sentence that starts with a method for no operation', () => {
    const existing = `export const usersRouter = t.router({
  /** GET /users/my_profile is what this answers */
  getUsersMyProfile: t.procedure.output(z.string()).query(() => readB()),
})
`
    expect(mergeRouter(existing, second, [])).toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
export const usersRouter = t.router({
  /** GET /users/my_profile is what this answers */
  /** GET /users/my_profile */
getUsersMyProfile: t.procedure.output(z.literal('B')).query(() => readB()),
})
`)
  })
})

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
  /** DELETE /posts */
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

  it.each([
    ['satisfies', '}) satisfies { getPosts: unknown; postPosts: unknown }'],
    ['as', '}) as typeof router'],
    ['a non-null assertion', '})!'],
    ['parentheses', '}))'],
  ])('updates the procedures of a router wrapped in %s, twice, keeping the wrapper', (_, end) => {
    const open = end === '}))' ? '(t.router({' : 't.router({'
    const existing = `export const postsRouter = ${open}
  getPosts: t.procedure.input(OldSchema).query(async () => []),
  postPosts: t.procedure.mutation(async ({ input }) => db.posts.create(input)),
${end}
`
    const merged = `import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'
export const postsRouter = ${open}
  getPosts: t.procedure.output(z.array(PostSchema)).query(async () => []),
  postPosts: t.procedure.input(PostSchema).mutation(async ({ input }) => db.posts.create(input)),
${end}
`
    const once = mergeRouter(existing, generated, ['../components'])
    expect(once).toBe(merged)
    // The imports a merge replaces leave their line breaks behind, which the formatter folds.
    const twice = mergeRouter(once, generated, ['../components'])
    expect(twice.replaceAll(/\n{2,}/gu, '\n')).toBe(merged)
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
,
postPosts:t.procedure.input(PostSchema).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})
`)
  })

  it('removes a procedure that left the document with its comments, and not the comma in one', () => {
    const existing = `export const postsRouter = t.router({
  getPosts: t.procedure.output(OldSchema).query(async () => []),
  // Gone, with these comments
  /** DELETE /posts */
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

  it('keeps the procedures of the user, a query and a subscription without an operation, on every run', () => {
    const existing = `export const postsRouter = t.router({
  stats: t.procedure.query(() => 'user-stats'),
  live: t.procedure.subscription(async function* () {
    yield 1
  }),
  /** GET /posts */
  getPosts: t.procedure.output(OldSchema).query(async () => []),
  /** POST /posts */
  postPosts: t.procedure.input(OldSchema).mutation(async () => null),
})
`
    const merged = `import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'
export const postsRouter = t.router({
  stats: t.procedure.query(() => 'user-stats'),
  live: t.procedure.subscription(async function* () {
    yield 1
  }),
  /** GET /posts */
  getPosts: t.procedure.output(z.array(PostSchema)).query(async () => []),
  /** POST /posts */
  postPosts: t.procedure.input(PostSchema).mutation(async () => null),
})
`
    const next = generated
      .replace('getPosts:', '\n/** GET /posts */\ngetPosts:')
      .replace('postPosts:', '\n/** POST /posts */\npostPosts:')
    const once = mergeRouter(existing, next, ['../components'])
    expect(once).toBe(merged)
    const twice = mergeRouter(once, next, ['../components'])
    expect(twice.replaceAll(/\n{2,}/gu, '\n')).toBe(merged)
  })

  it('removes a procedure whose operation left the document, beside a kept one of the user', () => {
    const existing = `export const postsRouter = t.router({
  stats: t.procedure.query(() => 'user-stats'),
  /** DELETE /posts */
  deletePosts: t.procedure.mutation(async () => null),
  getPosts: t.procedure.output(OldSchema).query(async () => []),
  postPosts: t.procedure.input(OldSchema).mutation(async () => null),
})
`
    expect(mergeRouter(existing, generated, ['../components']))
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'
export const postsRouter = t.router({
  stats: t.procedure.query(() => 'user-stats'),
  getPosts: t.procedure.output(z.array(PostSchema)).query(async () => []),
  postPosts: t.procedure.input(PostSchema).mutation(async () => null),
})
`)
  })

  it.each([['written before the comments', '', 'deletePosts']])(
    'fails rather than guess on an unpaired procedure of a router %s',
    (_, comment, names) => {
      const existing = `export const postsRouter = t.router({
${comment}  getPosts: t.procedure.output(OldSchema).query(async () => []),
  deletePosts: t.procedure.mutation(async () => null),
  postPosts: t.procedure.input(OldSchema).mutation(async () => null),
})
`
      expect(refusal(existing, generated, [])).toBe(
        `refused: the router has no comment that names an operation (a file written before 0.5.2), so ${names}, which no operation of the document takes, cannot be told apart from a procedure whose operation left the document. Delete the ones whose operation is gone, or write the operation above each generated procedure as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again: a procedure without the comment is kept as yours once the router has them.`,
      )
    },
  )

  it('updates a subscription the user made of a generated procedure, by its comment', () => {
    const existing = `export const postsRouter = t.router({
  /** GET /posts */
  getPosts: t.procedure.output(OldSchema).subscription(async function* () {}),
})
`
    const next = generated.replace('getPosts:', '\n/** GET /posts */\ngetPosts:')
    expect(mergeRouter(existing, next, ['../components']).split('\n').slice(3, 6)).toStrictEqual([
      'export const postsRouter = t.router({',
      '  /** GET /posts */',
      '  getPosts: t.procedure.output(z.array(PostSchema)).subscription(async function* () {}),',
    ])
  })

  it.each([
    ['quoted', "'getPosts': t.procedure.query(() => 'old'),"],
    ['wrapped', "getPosts: (t.procedure.query(() => 'old')),"],
  ])('fails when a %s entry of the user has the name a renamed procedure takes', (_, entry) => {
    const existing = `export const postsRouter = t.router({
  ${entry}
  /** GET /posts */
  listPosts: t.procedure.query(() => 'B'),
})
`
    const next = generated.replace('getPosts:', '\n/** GET /posts */\ngetPosts:')
    expect(refusal(existing, next, [])).toBe(
      'refused: the router already has an entry getPosts that the merge keeps as it is (it names no operation, or it is not a procedure the merge updates), and the procedure of an operation (GET /posts) is now named getPosts too: a router cannot hold two entries of one name. Rename or remove that entry, or make it a procedure with the operation it implements written above it as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again.',
    )
  })

  it('adds no procedure beside a quoted entry of the user that has its name', () => {
    const existing = `export const postsRouter = t.router({
  'getPosts': t.procedure.query(() => 'mine'),
  /** POST /posts */
  postPosts: t.procedure.input(OldSchema).mutation(async () => null),
})
`
    const next = generated
      .replace('getPosts:', '\n/** GET /posts */\ngetPosts:')
      .replace('postPosts:', '\n/** POST /posts */\npostPosts:')
    expect(
      Array.from(
        mergeRouter(existing, next, ['../components']).matchAll(/^\s*'?(?<key>\w+)'?:/gmu),
        (match) => match.groups?.key,
      ),
    ).toStrictEqual(['getPosts', 'postPosts'])
  })

  it('keeps a computed key of a paired procedure beside an entry of the user', () => {
    const existing = `export const postsRouter = t.router({
  getPosts: t.procedure.query(() => 'mine'),
  /** GET /posts */
  [K]: t.procedure.query(() => 'generated'),
})
`
    const next = generated.replace('getPosts:', '\n/** GET /posts */\ngetPosts:')
    expect(
      Array.from(
        mergeRouter(existing, next, ['../components']).matchAll(/^\s*(?<key>\[?\w+\]?):/gmu),
        (match) => match.groups?.key,
      ),
    ).toStrictEqual(['getPosts', '[K]', 'postPosts'])
  })

  it('keeps a numbered procedure of the user beside one paired by its comment', () => {
    const existing = `export const postsRouter = t.router({
  /** GET /posts */
  getPosts: t.procedure.query(() => 'list'),
  getPosts2: t.procedure.query(() => 'mine'),
  /** POST /posts */
  postPosts: t.procedure.mutation(async () => null),
})
`
    const next = generated
      .replace('getPosts:', '\n/** GET /posts */\ngetPosts:')
      .replace('postPosts:', '\n/** POST /posts */\npostPosts:')
    expect(
      Array.from(
        mergeRouter(existing, next, ['../components']).matchAll(/^\s*(?<key>\w+):/gmu),
        (match) => match.groups?.key,
      ),
    ).toStrictEqual(['getPosts', 'getPosts2', 'postPosts'])
  })

  it('keeps a procedure of the user beside a generated one given as a variable, on every run', () => {
    const existing = `export const postsRouter = t.router({
  stats: t.procedure.query(() => 'user-stats'),
  /** GET /posts */
  getPosts: getPostsProcedure,
  /** POST /posts */
  postPosts: postPostsProcedure,
})
`
    const next = generated
      .replace('getPosts:', '\n/** GET /posts */\ngetPosts:')
      .replace('postPosts:', '\n/** POST /posts */\npostPosts:')
    expect(
      Array.from(
        mergeRouter(existing, next, ['../components']).matchAll(/^\s*(?<key>\w+):/gmu),
        (match) => match.groups?.key,
      ),
    ).toStrictEqual(['stats', 'getPosts', 'postPosts'])
  })

  it('fails when a procedure without a comment pairs by name beside a numbered one, in a file with comments', () => {
    const existing = `export const postsRouter = t.router({
  getPosts: t.procedure.query(() => 'list'),
  getPosts2: t.procedure.query(() => 'other'),
  /** POST /posts */
  postPosts: t.procedure.mutation(async () => null),
})
`
    const next = generated
      .replace('getPosts:', '\n/** GET /posts */\ngetPosts:')
      .replace('postPosts:', '\n/** POST /posts */\npostPosts:')
    expect(refusal(existing, next, [])).toBe(
      'refused: the procedure getPosts does not say which operation it implements, and getPosts is a name that more than one operation has been given: they are numbered in document order (getPosts, getPosts2), so after a change to the document the name alone may belong to another operation, and its resolver would be given to that one. Write the operation above the procedure, and above every procedure numbered with it, as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again. In the document as it is now, getPosts is GET /posts.',
    )
  })

  it.each([
    ['a shorthand', 'getUsers,'],
    ['a method', "getUsers() {\n    return 'mine'\n  },"],
  ])('fails when %s entry of the user has the name a renamed procedure takes', (_, entry) => {
    const existing = `export const usersRouter = t.router({
  ${entry}
  /** GET /users/{id} */
  getUsers2: t.procedure.output(z.string()).query(() => 'by id'),
})
`
    const next = `${head}export const usersRouter=t.router({
/** GET /users/{id} */
getUsers:t.procedure.output(z.string()).${stub}})`
    expect(refusal(existing, next, [])).toBe(
      'refused: the router already has an entry getUsers that the merge keeps as it is (it names no operation, or it is not a procedure the merge updates), and the procedure of an operation (GET /users/{id}) is now named getUsers too: a router cannot hold two entries of one name. Rename or remove that entry, or make it a procedure with the operation it implements written above it as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again.',
    )
  })

  it('reads an operation comment a formatter spread over lines, and removes its procedure when the operation left', () => {
    const existing = `export const postsRouter = t.router({
  stats: t.procedure.query(() => 'user-stats'),
  /**
   * DELETE /posts
   */
  deletePosts: t.procedure.mutation(async () => null),
  /** GET /posts */
  getPosts: t.procedure.output(OldSchema).query(async () => []),
  /** POST /posts */
  postPosts: t.procedure.input(OldSchema).mutation(async () => null),
})
`
    const next = generated
      .replace('getPosts:', '\n/** GET /posts */\ngetPosts:')
      .replace('postPosts:', '\n/** POST /posts */\npostPosts:')
    expect(
      Array.from(
        mergeRouter(existing, next, ['../components']).matchAll(/^\s*(?<key>\w+):/gmu),
        (match) => match.groups?.key,
      ),
    ).toStrictEqual(['stats', 'getPosts', 'postPosts'])
  })

  it('fails when an entry of the user has the name a renamed procedure takes', () => {
    const existing = `export const usersRouter = t.router({
  getUsers: t.procedure.query(() => 'old list'),
  /** GET /users/{id} */
  getUsers2: t.procedure.output(z.string()).query(() => 'by id'),
})
`
    const next = `${head}export const usersRouter=t.router({
/** GET /users/{id} */
getUsers:t.procedure.output(z.string()).${stub}})`
    expect(refusal(existing, next, [])).toBe(
      'refused: the router already has an entry getUsers that the merge keeps as it is (it names no operation, or it is not a procedure the merge updates), and the procedure of an operation (GET /users/{id}) is now named getUsers too: a router cannot hold two entries of one name. Rename or remove that entry, or make it a procedure with the operation it implements written above it as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again.',
    )
  })

  it('updates a procedure in parentheses, and keeps one whose resolver is not called by name without adding a second of its name', () => {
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
  getPosts: (t.procedure.output(z.array(PostSchema)).query(async () => [])),
  'postPosts': t.procedure.input(OldSchema)['mutation'](async () => null),
})
`)
  })

  it.each([
    ['parentheses', '(', ')'],
    ['satisfies', '', ' satisfies unknown'],
  ])(
    'keeps a hand-written procedure in %s that names no operation, and removes one whose operation left',
    (_, open, close) => {
      const kept = `export const postsRouter = t.router({
  health: ${open}t.procedure.query(() => 'ok')${close},`
      const rest = `
  getPosts: t.procedure.output(z.array(PostSchema)).query(async () => []),
  postPosts: t.procedure.input(PostSchema).mutation(async () => null),
})
`
      const existing = `${kept}
  /** DELETE /posts */
  deletePosts: ${open}t.procedure.mutation(async () => null)${close},${rest}`
      expect(
        mergeRouter(existing, generated, ['../components']).split('\n').slice(3),
      ).toStrictEqual(`${kept}${rest}`.split('\n'))
    },
  )

  it('fails when a wrapped procedure without a comment is about to go beside its renumbered name', () => {
    const existing = `export const usersRouter = t.router({
  getUsers: t.procedure.query(() => 'A'),
  getUsers2: t.procedure.query(() => 'B') satisfies unknown,
})
`
    const next = `${head}export const usersRouter=t.router({
/** GET /users/{id} */
getUsers:t.procedure.output(z.string()).${stub}})`
    expect(refusal(existing, next, [])).toBe(
      'refused: the procedure getUsers does not say which operation it implements, and getUsers is a name that more than one operation has been given: they are numbered in document order (getUsers, getUsers2), so after a change to the document the name alone may belong to another operation, and its resolver would be given to that one. Write the operation above the procedure, and above every procedure numbered with it, as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again. In the document as it is now, getUsers is GET /users/{id}.',
    )
  })

  it.each([
    ['satisfies', ' satisfies unknown'],
    ['as', ' as AnyProcedure'],
    ['a non-null assertion', '!'],
  ])(
    'updates a procedure wrapped in %s, twice, keeping the wrapper and the resolver',
    (_, wrapper) => {
      const existing = `export const postsRouter = t.router({
  /** GET /posts */
  getPosts: t.procedure.query(() => {
    return 'custom'
  })${wrapper},
  /** POST /posts */
  postPosts: t.procedure.mutation(async () => null)${wrapper},
})
`
      const next = generated
        .replace('getPosts:', '\n/** GET /posts */\ngetPosts:')
        .replace('postPosts:', '\n/** POST /posts */\npostPosts:')
      const merged = `import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {PostSchema} from '../components'
export const postsRouter = t.router({
  /** GET /posts */
  getPosts: t.procedure.output(z.array(PostSchema)).query(() => {
    return 'custom'
  })${wrapper},
  /** POST /posts */
  postPosts: t.procedure.input(PostSchema).mutation(async () => null)${wrapper},
})
`
      const once = mergeRouter(existing, next, ['../components'])
      expect(once).toBe(merged)
      const twice = mergeRouter(once, next, ['../components'])
      expect(twice.replaceAll(/\n{2,}/gu, '\n')).toBe(merged)
    },
  )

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
