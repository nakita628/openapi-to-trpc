import { initTRPC, TRPCError } from '@trpc/server'
import { Schema } from 'effect'
import { CreatePostSchema, PostSchema } from '../components'

const t = initTRPC.create()

export const postsRouter = t.router({
  getPostsPostId: t.procedure
    .input(
      Schema.toStandardSchemaV1(
        Schema.Struct({
          postId: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
        }),
      ),
    )
    .output(Schema.toStandardSchemaV1(PostSchema))
    .query(() => ({
      id: 1,
      title: 'a',
      author: { id: '00000000-0000-4000-8000-000000000000', name: 'n' },
      views: 5,
    })),
  getPosts: t.procedure
    .input(
      Schema.toStandardSchemaV1(
        Schema.Struct({
          limit: Schema.optionalKey(
            Schema.Number.check(
              Schema.isInt(),
              Schema.isGreaterThanOrEqualTo(1),
              Schema.isLessThanOrEqualTo(100),
            ),
          ),
        }),
      ),
    )
    .output(Schema.toStandardSchemaV1(Schema.Array(PostSchema)))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  postPosts: t.procedure
    .input(Schema.toStandardSchemaV1(CreatePostSchema))
    .output(Schema.toStandardSchemaV1(PostSchema))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  putPostsPostId: t.procedure
    .input(
      Schema.toStandardSchemaV1(
        Schema.Struct({
          postId: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
          title: Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(200)),
        }),
      ),
    )
    .output(Schema.toStandardSchemaV1(PostSchema))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  deletePostsPostId: t.procedure
    .input(
      Schema.toStandardSchemaV1(
        Schema.Struct({
          postId: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
        }),
      ),
    )
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  putPostsPostIdTags: t.procedure
    .input(
      Schema.toStandardSchemaV1(
        Schema.Struct({
          postId: Schema.Number.check(Schema.isInt()),
          body: Schema.Array(Schema.String),
        }),
      ),
    )
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
