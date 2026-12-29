import * as v from 'valibot'

export type Comment = { body: string; replies?: Comment[] | undefined }

export const CommentSchema: v.GenericSchema<Comment> = v.object({
  body: v.string(),
  replies: v.exactOptional(v.array(v.lazy(() => CommentSchema))),
})

export type Category = {
  name: string
  parent?: v.InferOutput<typeof CategoryRefSchema> | undefined
  comments?: v.InferOutput<typeof CommentSchema>[] | undefined
}

type CategoryInput = {
  name: string
  parent?: v.InferInput<typeof CategoryRefSchema> | undefined
  comments?: v.InferInput<typeof CommentSchema>[] | undefined
}

export const CategorySchema: v.GenericSchema<CategoryInput, Category> = v.object({
  name: v.string(),
  parent: v.exactOptional(v.lazy(() => CategoryRefSchema)),
  comments: v.exactOptional(v.array(CommentSchema)),
})

export type CategoryRef = { category?: v.InferOutput<typeof CategorySchema> | undefined }

type CategoryRefInput = { category?: v.InferInput<typeof CategorySchema> | undefined }

export const CategoryRefSchema: v.GenericSchema<CategoryRefInput, CategoryRef> = v.object({
  category: v.exactOptional(v.lazy(() => CategorySchema)),
})
