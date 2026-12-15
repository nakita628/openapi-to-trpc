import * as v from 'valibot'

export const LimitParamsSchema = v.pipe(
  v.string(),
  v.regex(/^-?(?:0|[1-9]\d*)$/),
  v.metadata({ type: 'integer', minimum: 1, maximum: 100 }),
  v.transform((input) => globalThis.Number(input)),
  v.number(),
  v.safeInteger(),
  v.minValue(1),
  v.maxValue(100),
)

export type LimitParamsSchema = v.InferOutput<typeof LimitParamsSchema>
