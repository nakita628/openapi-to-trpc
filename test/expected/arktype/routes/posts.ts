import { initTRPC, TRPCError } from '@trpc/server'
import { type } from 'arktype'
import { CreatePostSchema, PostSchema } from '../schemas'

const t = initTRPC.create()

export const postsRouter = t.router({
  getPostsPostId: t.procedure
    .input(type({ postId: 'number.integer >= 1' }))
    .output(PostSchema)
    .query(() => ({
      id: 1,
      title: 'a',
      author: { id: '00000000-0000-4000-8000-000000000000', name: 'n' },
      views: 5,
    })),
  getPosts: t.procedure
    .input(
      type({ 'limit?': 'number.integer >= 1 & number.integer <= 100' }).and(
        type('object').narrow(
          (data, ctx) =>
            (!globalThis.Array.isArray(data) && typeof data !== 'function') ||
            ctx.mustBe('an object'),
        ),
      ),
    )
    .output(type(PostSchema).array())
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
    .input(
      type({
        postId: 'number.integer >= 1',
        title: type('string')
          .narrow(
            (data, ctx) =>
              globalThis.Array.from(data).length >= 1 ||
              ctx.reject({
                code: 'minLength',
                rule: 1,
                actual: globalThis.String(globalThis.Array.from(data).length),
              }),
          )
          .narrow(
            (data, ctx) =>
              globalThis.Array.from(data).length <= 200 ||
              ctx.reject({
                code: 'maxLength',
                rule: 200,
                actual: globalThis.String(globalThis.Array.from(data).length),
              }),
          ),
      }),
    )
    .output(PostSchema)
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  deletePostsPostId: t.procedure.input(type({ postId: 'number.integer >= 1' })).mutation(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
  putPostsPostIdTags: t.procedure
    .input(type({ postId: 'number.integer', body: 'string[]' }))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
