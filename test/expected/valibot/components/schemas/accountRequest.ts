import * as v from 'valibot'

export const AccountRequestSchema = v.object({
  id: v.exactOptional(
    v.pipe(v.pipe(v.number(), v.integer(), v.minValue(1)), v.metadata({ readOnly: true })),
  ),
  email: v.pipe(v.string(), v.minCodePoints(1)),
  password: v.pipe(v.pipe(v.string(), v.minCodePoints(8)), v.metadata({ writeOnly: true })),
})

export type AccountRequest = v.InferOutput<typeof AccountRequestSchema>
