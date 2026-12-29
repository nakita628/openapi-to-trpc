import { initTRPC, TRPCError } from '@trpc/server'
import { Schema } from 'effect'
import { CreatePostSchema, PostSchema } from '../components'

const t = initTRPC.create()

export const postsRouter = t.router({
  /** GET /posts/{postId} */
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
  /** POST /posts/{postId}/labels */
  postPostsPostIdLabels: t.procedure
    .input(
      Schema.toStandardSchemaV1(
        Schema.StructWithRest(
          Schema.Struct({
            ...Schema.Struct({
              postId: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
              toString: Schema.String,
              valueOf: Schema.NullOr(Schema.String),
            }).fields,
            ...Schema.Struct({ name: Schema.String.check(Schema.isMinCodePoints(1)) }).fields,
          }),
          [Schema.Record(Schema.String, Schema.Unknown)],
        ),
      ),
    )
    .mutation(({ input }) => input),
  /** GET /posts */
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
  /** POST /posts */
  postPosts: t.procedure
    .input(Schema.toStandardSchemaV1(CreatePostSchema))
    .output(Schema.toStandardSchemaV1(PostSchema))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts/import */
  postPostsImport: t.procedure
    .input(Schema.toStandardSchemaV1(Schema.UndefinedOr(Schema.Array(CreatePostSchema))))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** GET /posts/search */
  getPostsSearch: t.procedure
    .input(
      Schema.toStandardSchemaV1(
        Schema.Struct({
          filter: Schema.Struct({ q: Schema.String.check(Schema.isMinCodePoints(1)) }),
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
  /** PUT /posts/{postId} */
  putPostsPostId: t.procedure
    .input(
      Schema.toStandardSchemaV1(
        Schema.Struct({
          postId: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
          body: Schema.optionalKey(CreatePostSchema),
        }),
      ),
    )
    .output(Schema.toStandardSchemaV1(PostSchema))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** DELETE /posts/{postId} */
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
  /** PUT /posts/{postId}/tags */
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
  /** POST /posts/{postId}/notes */
  postPostsPostIdNotes: t.procedure
    .input(
      Schema.toStandardSchemaV1(
        Schema.Struct({
          postId: Schema.Number.check(Schema.isInt()),
          body: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isMinCodePoints(1)))),
        }),
      ),
    )
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
