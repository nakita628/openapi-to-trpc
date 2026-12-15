import * as z from 'zod'

type CommentType = { body: string; replies?: CommentType[] }

export const CommentSchema: z.ZodType<CommentType> = z.object({
  body: z.string(),
  replies: z.array(z.lazy(() => CommentSchema)).exactOptional(),
})

export type CommentSchema = z.infer<typeof CommentSchema>

type CategoryType = {
  name: string
  parent?: z.infer<typeof CategoryRefSchema>
  comments?: z.infer<typeof CommentSchema>[]
}

export const CategorySchema: z.ZodType<CategoryType> = z.object({
  name: z.string(),
  parent: z.lazy(() => CategoryRefSchema).exactOptional(),
  comments: z.array(CommentSchema).exactOptional(),
})

export type CategorySchema = z.infer<typeof CategorySchema>

type CategoryRefType = { category?: z.infer<typeof CategorySchema> }

export const CategoryRefSchema: z.ZodType<CategoryRefType> = z.object({
  category: z.lazy(() => CategorySchema).exactOptional(),
})

export type CategoryRefSchema = z.infer<typeof CategoryRefSchema>
