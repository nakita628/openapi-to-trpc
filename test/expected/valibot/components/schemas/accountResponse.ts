import * as v from 'valibot'

export const AccountResponseSchema = v.object({
  id: v.pipe(v.pipe(v.number(), v.integer(), v.minValue(1)), v.metadata({ readOnly: true })),
  email: v.pipe(v.string(), v.minCodePoints(1)),
  password: v.exactOptional(
    v.pipe(v.pipe(v.string(), v.minCodePoints(8)), v.metadata({ writeOnly: true })),
  ),
})

export type AccountResponse = v.InferOutput<typeof AccountResponseSchema>
