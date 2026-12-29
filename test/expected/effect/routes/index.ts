import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { postsRouter } from './posts'
import { userProfilesRouter } from './user-profiles'
import { accountsRouter } from './accounts'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({
  posts: postsRouter,
  userProfiles: userProfilesRouter,
  accounts: accountsRouter,
})
