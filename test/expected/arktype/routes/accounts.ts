import { initTRPC, TRPCError } from '@trpc/server'
import { type } from 'arktype'
import { AccountRequestSchema, AccountResponseSchema } from '../schemas'

const t = initTRPC.create()

export const accountsRouter = t.router({
  /** POST /accounts */
  postAccounts: t.procedure
    .input(AccountRequestSchema)
    .output(AccountResponseSchema)
    .mutation(({ input }) => ({ id: 1, email: input.email })),
  /** GET /accounts/lookup */
  getAccountsLookup: t.procedure
    .input(type({ include: 'unknown', 'legacy?': 'never' }))
    .query(({ input }) => input),
})
