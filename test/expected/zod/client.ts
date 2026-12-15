import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { deserialize, serialize } from 'superjson'

import type { appRouter } from './routes'

const baseUrl = process.env.API_URL!

/** An input without the keys whose value is `undefined`, which JSON alone never sent. */
function withoutUndefined(value: unknown, copies = new WeakMap<object, unknown>()): unknown {
  if (value === null || typeof value !== 'object') return value
  const known = copies.get(value)
  if (known !== undefined) return known
  if (Array.isArray(value)) {
    const items: unknown[] = []
    copies.set(value, items)
    for (const item of value) items.push(withoutUndefined(item, copies))
    return items
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) return value
  const copy: Record<string, unknown> = {}
  copies.set(value, copy)
  for (const [key, item] of Object.entries(value)) {
    if (item !== undefined) copy[key] = withoutUndefined(item, copies)
  }
  return copy
}

const transformer = {
  serialize: (value: unknown) => serialize(withoutUndefined(value)),
  deserialize,
}

export const client = createTRPCClient<typeof appRouter>({
  links: [
    httpBatchLink({
      url: baseUrl,
      transformer,
      fetch: (input, { signal, ...init } = {}) =>
        fetch(input, { ...init, ...(signal && { signal }), credentials: 'include' }),
    }),
  ],
})
