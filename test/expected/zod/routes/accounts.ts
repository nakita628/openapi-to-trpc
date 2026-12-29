import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'
import { AccountRequestSchema, AccountResponseSchema } from '../components'

const t = initTRPC.create()

export const accountsRouter = t.router({
  /** POST /accounts */
  postAccounts: t.procedure
    .input(AccountRequestSchema)
    .output(AccountResponseSchema)
    .mutation(({ input }) => ({ id: 1, email: input.email })),
  /** GET /accounts/lookup */
  getAccountsLookup: t.procedure
    .input(z.object({ include: z.any(), legacy: z.never().exactOptional() }))
    .query(({ input }) => input),
})
