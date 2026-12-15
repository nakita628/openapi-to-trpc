import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'
import { CreatePostSchema, PostSchema } from '../components'

const t = initTRPC.create()

export const postsRouter = t.router({
  getPostsPostId: t.procedure
    .input(z.object({ postId: z.int().min(1) }))
    .output(PostSchema)
    .query(() => ({
      id: 1,
      title: 'a',
      author: { id: '00000000-0000-4000-8000-000000000000', name: 'n' },
      views: 5,
    })),
  getPosts: t.procedure
    .input(z.object({ limit: z.int().min(1).max(100).exactOptional() }))
    .output(z.array(PostSchema))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  postPosts: t.procedure
    .input(CreatePostSchema)
    .output(PostSchema)
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  putPostsPostId: t.procedure
    .input(z.object({ postId: z.int().min(1), title: z.string().min(1).max(200) }))
    .output(PostSchema)
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  deletePostsPostId: t.procedure.input(z.object({ postId: z.int().min(1) })).mutation(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
  putPostsPostIdTags: t.procedure
    .input(z.object({ postId: z.int(), body: z.array(z.string()) }))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
