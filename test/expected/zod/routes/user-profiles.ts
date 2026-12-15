import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'
import { UserSchema } from '../components'

const t = initTRPC.create()

export const userProfilesRouter = t.router({
  /** GET /user-profiles/{userId} */
  getUserProfilesUserId: t.procedure
    .input(z.object({ userId: z.uuid() }))
    .output(z.object({ user: UserSchema, bio: z.string().exactOptional() }))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
