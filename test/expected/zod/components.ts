import * as z from 'zod'

export const UserSchema = z.object({ id: z.uuid(), name: z.string().min(1) })

export type UserSchema = z.infer<typeof UserSchema>

export const PostSchema = z.object({
  id: z.int().min(1),
  title: z.string().min(1).max(200),
  author: UserSchema,
  views: z
    .union([z.bigint(), z.number().int(), z.string().regex(/^-?\d+$/)])
    .transform((val) => globalThis.BigInt(val))
    .pipe(z.int64())
    .exactOptional(),
})

export type PostSchema = z.infer<typeof PostSchema>

export const CreatePostSchema = z.object({ title: z.string().min(1).max(200) })

export type CreatePostSchema = z.infer<typeof CreatePostSchema>

export const ErrorSchema = z.object({ message: z.string() })

export type ErrorSchema = z.infer<typeof ErrorSchema>

export const NotFoundResponse = {
  description: 'Not found',
  content: { 'application/json': { schema: ErrorSchema } },
}

export const PostResponseResponse = {
  description: 'A post',
  content: { 'application/json': { schema: PostSchema } },
}

export const LimitParamsSchema = z.preprocess(
  (val) =>
    typeof val === 'string' && /^-?(?:0|[1-9]\d*)$/.test(val) ? globalThis.Number(val) : val,
  z.number().int().min(1).max(100),
)

export const BearerSecurityScheme = { type: 'http', scheme: 'bearer' }
