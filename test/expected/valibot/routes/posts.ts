import { initTRPC, TRPCError } from '@trpc/server'
import * as v from 'valibot'
import { CreatePostSchema, PostSchema } from '../components/schemas'

const t = initTRPC.create()

export const postsRouter = t.router({
  /** GET /posts/{postId} */
  getPostsPostId: t.procedure
    .input(v.object({ postId: v.pipe(v.number(), v.integer(), v.minValue(1)) }))
    .output(PostSchema)
    .query(() => ({
      id: 1,
      title: 'a',
      author: { id: '00000000-0000-4000-8000-000000000000', name: 'n' },
      views: 5,
    })),
  /** POST /posts/{postId}/labels */
  postPostsPostIdLabels: t.procedure
    .input(
      v.intersect([
        v.looseObject({
          postId: v.pipe(v.number(), v.integer(), v.minValue(1)),
          toString: v.pipe(
            v.unknown(),
            v.transform((input) => (typeof input === 'function' ? undefined : input)),
            v.string(),
          ),
          valueOf: v.pipe(
            v.unknown(),
            v.transform((input) => (typeof input === 'function' ? undefined : input)),
            v.nullable(v.string()),
          ),
        }),
        v.object({ name: v.pipe(v.string(), v.minCodePoints(1)) }),
      ]),
    )
    .mutation(({ input }) => input),
  /** GET /posts */
  getPosts: t.procedure
    .input(
      v.object({
        limit: v.exactOptional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100))),
      }),
    )
    .output(v.array(PostSchema))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts */
  postPosts: t.procedure
    .input(CreatePostSchema)
    .output(PostSchema)
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts/import */
  postPostsImport: t.procedure.input(v.optional(v.array(CreatePostSchema))).mutation(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
  /** GET /posts/search */
  getPostsSearch: t.procedure
    .input(
      v.object({
        filter: v.object({ q: v.pipe(v.string(), v.minCodePoints(1)) }),
        limit: v.exactOptional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100))),
      }),
    )
    .output(v.array(PostSchema))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** PUT /posts/{postId} */
  putPostsPostId: t.procedure
    .input(
      v.object({
        postId: v.pipe(v.number(), v.integer(), v.minValue(1)),
        body: v.exactOptional(CreatePostSchema),
      }),
    )
    .output(PostSchema)
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** DELETE /posts/{postId} */
  deletePostsPostId: t.procedure
    .input(v.object({ postId: v.pipe(v.number(), v.integer(), v.minValue(1)) }))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** PUT /posts/{postId}/tags */
  putPostsPostIdTags: t.procedure
    .input(v.object({ postId: v.pipe(v.number(), v.integer()), body: v.array(v.string()) }))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts/{postId}/notes */
  postPostsPostIdNotes: t.procedure
    .input(
      v.object({
        postId: v.pipe(v.number(), v.integer()),
        body: v.exactOptional(v.array(v.pipe(v.string(), v.minCodePoints(1)))),
      }),
    )
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
