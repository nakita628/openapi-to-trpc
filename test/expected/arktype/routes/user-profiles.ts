import { initTRPC, TRPCError } from '@trpc/server'
import { type } from 'arktype'
import { UserSchema } from '../schemas'

const t = initTRPC.create()

export const userProfilesRouter = t.router({
  /** GET /user-profiles/{userId} */
  getUserProfilesUserId: t.procedure
    .input(type({ userId: 'string.uuid' }))
    .output(type({ user: UserSchema, 'bio?': 'string' }))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
