import { initTRPC } from '@trpc/server'
import { deserialize, serialize } from 'superjson'

import { todosRouter } from './todos'

/** An input as JSON alone had it: without the keys whose value is `undefined`. */
function withoutUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutUndefined)
  if (
    value === null ||
    typeof value !== 'object' ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return value
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) =>
      item === undefined ? [] : [[key, withoutUndefined(item)]],
    ),
  )
}

const t = initTRPC.create({
  transformer: {
    input: { serialize, deserialize: (value) => withoutUndefined(deserialize(value)) },
    output: { serialize, deserialize },
  },
})

export const appRouter = t.router({ todos: todosRouter })
