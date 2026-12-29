import * as v from 'valibot'

export const AccountSchema = v.object({
  id: v.pipe(v.pipe(v.number(), v.integer(), v.minValue(1)), v.metadata({ readOnly: true })),
  email: v.pipe(v.string(), v.minCodePoints(1)),
  password: v.pipe(v.pipe(v.string(), v.minCodePoints(8)), v.metadata({ writeOnly: true })),
})

export type Account = v.InferOutput<typeof AccountSchema>
