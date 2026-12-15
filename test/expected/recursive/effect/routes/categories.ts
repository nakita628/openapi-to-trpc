import { initTRPC, TRPCError } from '@trpc/server'
import { Schema } from 'effect'
import { CategorySchema } from '../components'

const t = initTRPC.create()

export const categoriesRouter = t.router({
  /** GET /categories */
  getCategories: t.procedure
    .output(Schema.toStandardSchemaV1(Schema.Array(CategorySchema)))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
