import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'
import { CreatePostSchema, PostSchema } from '../components'

const t = initTRPC.create()

export const postsRouter = t.router({
  /** GET /posts/{postId} */
  getPostsPostId: t.procedure
    .input(z.object({ postId: z.int().min(1) }))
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
      z.intersection(
        z.looseObject({
          postId: z.int().min(1),
          toString: z.preprocess(
            (val) => (typeof val === 'function' ? undefined : val),
            z.string(),
          ),
          valueOf: z.preprocess(
            (val) => (typeof val === 'function' ? undefined : val),
            z.string().nullable(),
          ),
        }),
        z.object({ name: z.string().min(1) }),
      ),
    )
    .mutation(({ input }) => input),
  /** GET /posts */
  getPosts: t.procedure
    .input(z.object({ limit: z.int().min(1).max(100).exactOptional() }))
    .output(z.array(PostSchema))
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
  postPostsImport: t.procedure.input(z.optional(z.array(CreatePostSchema))).mutation(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
  /** GET /posts/search */
  getPostsSearch: t.procedure
    .input(
      z.object({
        filter: z.object({ q: z.string().min(1) }),
        limit: z.int().min(1).max(100).exactOptional(),
      }),
    )
    .output(z.array(PostSchema))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** PUT /posts/{postId} */
  putPostsPostId: t.procedure
    .input(z.object({ postId: z.int().min(1), body: CreatePostSchema.exactOptional() }))
    .output(PostSchema)
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** DELETE /posts/{postId} */
  deletePostsPostId: t.procedure.input(z.object({ postId: z.int().min(1) })).mutation(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
  /** PUT /posts/{postId}/tags */
  putPostsPostIdTags: t.procedure
    .input(z.object({ postId: z.int(), body: z.array(z.string()) }))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts/{postId}/notes */
  postPostsPostIdNotes: t.procedure
    .input(z.object({ postId: z.int(), body: z.array(z.string().min(1)).exactOptional() }))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
