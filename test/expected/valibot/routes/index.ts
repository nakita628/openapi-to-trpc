import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { postsRouter } from './posts'
import { userProfilesRouter } from './user-profiles'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({ posts: postsRouter, userProfiles: userProfilesRouter })
