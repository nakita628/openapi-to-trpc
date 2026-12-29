import fs from 'node:fs'
import path from 'node:path'

import * as NodeServices from '@effect/platform-node/NodeServices'
import { Effect } from 'effect'

import { parseConfig } from '../packages/openapi-to-trpc/src/config/index.js'
import { openapiToTrpc } from '../packages/openapi-to-trpc/src/core/index.js'

export const OUT = path.join(import.meta.dirname, '__generated__')

// The golden copy of OUT, committed: golden.test.ts holds every generated file to it.
export const EXPECTED = path.join(import.meta.dirname, 'expected')

// One component layout and one client per library, so every output mode and every way of
// reading the base URL is type-checked against a real validator. Every client is called over
// HTTP by the suite, which sets API_URL and VITE_API_URL.
const LAYOUTS = {
  zod: {
    components: { output: 'components.ts' },
    client: { baseUrl: { env: 'API_URL', source: 'process.env' }, credentials: 'include' },
  },
  valibot: {
    components: {
      schemas: { output: 'components/schemas', split: true },
      responses: { output: 'components/responses', split: true },
      parameters: { output: 'components/parameters.ts', exportTypes: true },
    },
    client: {},
  },
  arktype: {
    components: { schemas: { output: 'schemas.ts' } },
    client: { baseUrl: { env: 'API_URL', import: './env' } },
  },
  effect: {
    components: { schemas: { output: 'components' } },
    client: { baseUrl: { env: 'VITE_API_URL' } },
  },
}

// What the arktype and effect clients read the base URL from: an environment module of the
// user's, and the `import.meta.env` a bundler such as Vite types.
const ENVIRONMENT: {
  readonly [schema: string]: readonly [file: string, code: string] | undefined
} = {
  arktype: ['env.ts', "export const env = { API_URL: 'http://localhost/trpc' }\n"],
  effect: [
    'vite-env.d.ts',
    'interface ImportMeta {\n  readonly env: { readonly VITE_API_URL?: string }\n}\n',
  ],
}

// A router file a user already wrote: one resolver, which answers a `Post` whose int64 `views`
// the output validator decodes into a `bigint`, and one that answers the input it is given.
// Generating merges the rest of the router into it.
const POSTS = `import { initTRPC } from '@trpc/server'

const t = initTRPC.create()

export const postsRouter = t.router({
  getPostsPostId: t.procedure.query(() => ({
    id: 1,
    title: 'a',
    author: { id: '00000000-0000-4000-8000-000000000000', name: 'n' },
    views: 5,
  })),
  postPostsPostIdLabels: t.procedure.mutation(({ input }) => input),
})
`

// A router file with resolvers of its own too: one answers an account without its write-only
// password, which only a request carries, and one answers the input it is given.
const ACCOUNTS = `import { initTRPC } from '@trpc/server'

const t = initTRPC.create()

export const accountsRouter = t.router({
  postAccounts: t.procedure.mutation(({ input }) => ({ id: 1, email: input.email })),
  getAccountsLookup: t.procedure.query(({ input }) => input),
})
`

/**
 * Generates one layout; a failure rejects with the config or generator error. `routers` are the
 * router files that are there before the run, by file name.
 */
export function generate(
  spec: string,
  schema: string,
  root: string,
  components: object,
  client?: object,
  routers: { readonly [file: string]: string } = {},
) {
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(path.join(root, 'routes'), { recursive: true })
  for (const [file, code] of Object.entries(routers)) {
    fs.writeFileSync(path.join(root, 'routes', file), code)
  }
  const program = Effect.gen(function* () {
    const config = yield* parseConfig({
      input: path.join(import.meta.dirname, 'specs', spec),
      schema,
      output: path.join(root, 'routes'),
      components: Object.fromEntries(
        Object.entries(components).map(([kind, value]: [string, string | { output: string }]) => [
          kind,
          typeof value === 'string'
            ? path.join(root, value)
            : { ...value, output: path.join(root, value.output) },
        ]),
      ),
      type: { output: path.join(root, 'types.ts') },
      ...(client === undefined
        ? {}
        : { client: { ...client, output: path.join(root, 'client.ts') } }),
    })
    return yield* openapiToTrpc(config)
  })
  return Effect.runPromise(program.pipe(Effect.provide(NodeServices.layer)))
}

/**
 * Copies a directory tree file by file. `fs.cpSync` is not used: on some mounted filesystems (a
 * devcontainer's host bind mount) it leaves the copies without their read bits, and everything
 * that reads them afterwards fails with EACCES.
 */
function copyTree(from: string, to: string) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isDirectory()) copyTree(source, target)
    else fs.copyFileSync(source, target)
  }
}

/**
 * Regenerates __generated__ before the suite: specs/openapi.yaml for every library with its own
 * layout, and specs/recursive.yaml for every library.
 *
 * With UPDATE_EXPECTED=1 (`pnpm --filter ./test update-expected`) what was generated is then
 * accepted as the golden copy: expected/ is replaced with it.
 */
// oxlint-disable-next-line import/no-default-export -- Vitest resolves a global setup through its default export
export default async function setup() {
  fs.rmSync(OUT, { recursive: true, force: true })
  await Promise.all([
    ...Object.entries(LAYOUTS).map(async ([schema, { components, client }]) => {
      const root = path.join(OUT, schema)
      await generate('openapi.yaml', schema, root, components, client, {
        'posts.ts': POSTS,
        'accounts.ts': ACCOUNTS,
      })
      const environment = ENVIRONMENT[schema]
      if (environment !== undefined) {
        fs.writeFileSync(path.join(root, environment[0]), environment[1])
      }
    }),
    ...['zod', 'valibot', 'arktype', 'effect'].map((schema) =>
      generate('recursive.yaml', schema, path.join(OUT, 'recursive', schema), {
        output: 'components.ts',
      }),
    ),
  ])
  if (process.env.UPDATE_EXPECTED === '1') {
    fs.rmSync(EXPECTED, { recursive: true, force: true })
    copyTree(OUT, EXPECTED)
  }
}
