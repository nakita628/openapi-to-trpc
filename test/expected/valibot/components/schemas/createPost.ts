import * as v from 'valibot'

export const CreatePostSchema = v.object({
  title: v.pipe(v.string(), v.minCodePoints(1), v.maxCodePoints(200)),
})

export type CreatePostSchema = v.InferOutput<typeof CreatePostSchema>
