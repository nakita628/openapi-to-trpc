import * as v from 'valibot'

type CommentType = { body: string; replies?: CommentType[] | undefined }

export const CommentSchema: v.GenericSchema<CommentType> = v.object({
  body: v.string(),
  replies: v.exactOptional(v.array(v.lazy(() => CommentSchema))),
})

export type CommentSchema = v.InferOutput<typeof CommentSchema>

type CategoryType = {
  name: string
  parent?: v.InferOutput<typeof CategoryRefSchema> | undefined
  comments?: v.InferOutput<typeof CommentSchema>[] | undefined
}

type CategoryInput = {
  name: string
  parent?: v.InferInput<typeof CategoryRefSchema> | undefined
  comments?: v.InferInput<typeof CommentSchema>[] | undefined
}

export const CategorySchema: v.GenericSchema<CategoryInput, CategoryType> = v.object({
  name: v.string(),
  parent: v.exactOptional(v.lazy(() => CategoryRefSchema)),
  comments: v.exactOptional(v.array(CommentSchema)),
})

export type CategorySchema = v.InferOutput<typeof CategorySchema>

type CategoryRefType = { category?: v.InferOutput<typeof CategorySchema> | undefined }

type CategoryRefInput = { category?: v.InferInput<typeof CategorySchema> | undefined }

export const CategoryRefSchema: v.GenericSchema<CategoryRefInput, CategoryRefType> = v.object({
  category: v.exactOptional(v.lazy(() => CategorySchema)),
})

export type CategoryRefSchema = v.InferOutput<typeof CategoryRefSchema>
