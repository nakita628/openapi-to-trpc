import * as v from 'valibot'

export const ErrorSchema = v.object({ message: v.string() })

export type Error = v.InferOutput<typeof ErrorSchema>
