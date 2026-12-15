import { Schema } from 'effect'

type CommentType = { body: string; replies?: readonly CommentType[] }

export const CommentSchema: Schema.Codec<CommentType, unknown> = Schema.Struct({
  body: Schema.String,
  replies: Schema.optionalKey(Schema.Array(Schema.suspend(() => CommentSchema))),
})

export type CommentSchema = Schema.Schema.Type<typeof CommentSchema>

type CategoryType = {
  name: string
  parent?: Schema.Schema.Type<typeof CategoryRefSchema>
  comments?: readonly Schema.Schema.Type<typeof CommentSchema>[]
}

export const CategorySchema: Schema.Codec<CategoryType, unknown> = Schema.Struct({
  name: Schema.String,
  parent: Schema.optionalKey(Schema.suspend(() => CategoryRefSchema)),
  comments: Schema.optionalKey(Schema.Array(CommentSchema)),
})

export type CategorySchema = Schema.Schema.Type<typeof CategorySchema>

type CategoryRefType = { category?: Schema.Schema.Type<typeof CategorySchema> }

export const CategoryRefSchema: Schema.Codec<CategoryRefType, unknown> = Schema.Struct({
  category: Schema.optionalKey(Schema.suspend(() => CategorySchema)),
})

export type CategoryRefSchema = Schema.Schema.Type<typeof CategoryRefSchema>
