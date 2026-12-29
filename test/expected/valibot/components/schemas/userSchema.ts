import * as v from 'valibot'
import { UserSchema } from './user'

export const UserSchemaSchema = v.object({ user: UserSchema })

export type UserSchemaType = v.InferOutput<typeof UserSchemaSchema>
