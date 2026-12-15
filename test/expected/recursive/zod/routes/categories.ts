import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'
import { CategorySchema } from '../components'

const t = initTRPC.create()

export const categoriesRouter = t.router({
  getCategories: t.procedure.output(z.array(CategorySchema)).query(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
})
