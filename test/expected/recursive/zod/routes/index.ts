import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { categoriesRouter } from './categories'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({ categories: categoriesRouter })
