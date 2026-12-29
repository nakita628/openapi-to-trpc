import { Schema } from 'effect'

export type Comment = { body: string; replies?: readonly Comment[] }

export const CommentSchema: Schema.Codec<Comment, unknown> = Schema.Struct({
  body: Schema.String,
  replies: Schema.optionalKey(Schema.Array(Schema.suspend(() => CommentSchema))),
})

export type Category = {
  name: string
  parent?: Schema.Schema.Type<typeof CategoryRefSchema>
  comments?: readonly Schema.Schema.Type<typeof CommentSchema>[]
}

export const CategorySchema: Schema.Codec<Category, unknown> = Schema.Struct({
  name: Schema.String,
  parent: Schema.optionalKey(Schema.suspend(() => CategoryRefSchema)),
  comments: Schema.optionalKey(Schema.Array(CommentSchema)),
})

export type CategoryRef = { category?: Schema.Schema.Type<typeof CategorySchema> }

export const CategoryRefSchema: Schema.Codec<CategoryRef, unknown> = Schema.Struct({
  category: Schema.optionalKey(Schema.suspend(() => CategorySchema)),
})
