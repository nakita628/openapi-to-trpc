import * as v from 'valibot'
import { UserSchema } from './user'

export const PostSchema = v.object({
  id: v.pipe(v.number(), v.integer(), v.minValue(1)),
  title: v.pipe(v.string(), v.minCodePoints(1), v.maxCodePoints(200)),
  author: UserSchema,
  views: v.exactOptional(
    v.pipe(
      v.union([
        v.bigint(),
        v.pipe(v.number(), v.integer()),
        v.pipe(v.string(), v.regex(/^-?\d+$/)),
      ]),
      v.transform((input) => globalThis.BigInt(input)),
      v.minValue(-9223372036854775808n),
      v.maxValue(9223372036854775807n),
    ),
  ),
})

export type PostSchema = v.InferOutput<typeof PostSchema>
