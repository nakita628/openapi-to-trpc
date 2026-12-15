import { initTRPC, TRPCError } from '@trpc/server'
import { type } from 'arktype'
import { CategorySchema } from '../components'

const t = initTRPC.create()

export const categoriesRouter = t.router({
  /** GET /categories */
  getCategories: t.procedure.output(type(CategorySchema).array()).query(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
})
