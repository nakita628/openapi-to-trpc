import * as z from 'zod'

export type Comment = { body: string; replies?: Comment[] }

export const CommentSchema: z.ZodType<Comment> = z.object({
  body: z.string(),
  replies: z.array(z.lazy(() => CommentSchema)).exactOptional(),
})

export type Category = {
  name: string
  parent?: z.infer<typeof CategoryRefSchema>
  comments?: z.infer<typeof CommentSchema>[]
}

export const CategorySchema: z.ZodType<Category> = z.object({
  name: z.string(),
  parent: z.lazy(() => CategoryRefSchema).exactOptional(),
  comments: z.array(CommentSchema).exactOptional(),
})

export type CategoryRef = { category?: z.infer<typeof CategorySchema> }

export const CategoryRefSchema: z.ZodType<CategoryRef> = z.object({
  category: z.lazy(() => CategorySchema).exactOptional(),
})
