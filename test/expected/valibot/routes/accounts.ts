import { initTRPC, TRPCError } from '@trpc/server'
import * as v from 'valibot'
import { AccountRequestSchema, AccountResponseSchema } from '../components/schemas'

const t = initTRPC.create()

export const accountsRouter = t.router({
  /** POST /accounts */
  postAccounts: t.procedure
    .input(AccountRequestSchema)
    .output(AccountResponseSchema)
    .mutation(({ input }) => ({ id: 1, email: input.email })),
  /** GET /accounts/lookup */
  getAccountsLookup: t.procedure
    .input(v.object({ include: v.any(), legacy: v.exactOptional(v.never()) }))
    .query(({ input }) => input),
})
