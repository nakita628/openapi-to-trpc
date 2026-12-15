import * as v from 'valibot'

export const ErrorSchema = v.object({ message: v.string() })

export type ErrorSchema = v.InferOutput<typeof ErrorSchema>
