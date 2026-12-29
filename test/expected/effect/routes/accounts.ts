import { initTRPC, TRPCError } from '@trpc/server'
import { Schema } from 'effect'
import { AccountRequestSchema, AccountResponseSchema } from '../components'

const t = initTRPC.create()

export const accountsRouter = t.router({
  /** POST /accounts */
  postAccounts: t.procedure
    .input(Schema.toStandardSchemaV1(AccountRequestSchema))
    .output(Schema.toStandardSchemaV1(AccountResponseSchema))
    .mutation(({ input }) => ({ id: 1, email: input.email })),
  /** GET /accounts/lookup */
  getAccountsLookup: t.procedure
    .input(
      Schema.toStandardSchemaV1(
        Schema.Struct({ include: Schema.Unknown, legacy: Schema.optionalKey(Schema.Never) }),
      ),
    )
    .query(({ input }) => input),
})
