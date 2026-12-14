import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import * as NodeServices from '@effect/platform-node/NodeServices'
import { Effect } from 'effect'
import { parseOpenAPI } from 'oas-truth'
import type { OpenAPI, Operation } from 'oas-truth'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import { parseConfig } from '../config/index.js'
import { makeFiles, openapiToTrpc } from './index.js'

const input = path.resolve(import.meta.dirname, '../../../../test/specs/openapi.yaml')

function config(value: object) {
  return Effect.runSync(parseConfig({ input, ...value }))
}

/** Generates against the real filesystem; a failure rejects with the generator's own error. */
function run(value: object) {
  return Effect.runPromise(openapiToTrpc(config(value)).pipe(Effect.provide(NodeServices.layer)))
}

/** The same, for a run that is expected to fail: answers with the error it failed with. */
function runError(value: object) {
  return Effect.runPromise(
    Effect.flip(openapiToTrpc(config(value))).pipe(Effect.provide(NodeServices.layer)),
  )
}

describe('makeFiles', () => {
  it('writes schemas to src/components and one router per first path segment by default', async () => {
    const openapi = await parseOpenAPI(config({}).input)
    if (!openapi.ok) throw new Error(openapi.error)
    const files = makeFiles(openapi.value, config({}))
    expect(files.map((file) => path.relative(process.cwd(), file.path))).toStrictEqual([
      'src/components/index.ts',
      'src/routes/posts.ts',
      'src/routes/user-profiles.ts',
      'src/routes/index.ts',
    ])
    expect(files[1]?.code.split('\n').slice(0, 4)).toStrictEqual([
      "import {initTRPC,TRPCError} from '@trpc/server'",
      "import * as z from 'zod'",
      "import {CreatePostSchema,PostSchema} from '../components'",
      '',
    ])
  })
})

describe('makeFiles input', () => {
  it('takes a null JSON schema on a request body for no body', () => {
    const files = makeFiles(
      {
        openapi: '3.0.0',
        info: { title: 'Body', version: '1' },
        paths: {
          '/items': {
            post: {
              parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }],
              // A document can say `schema: null`; the type of oas-truth cannot.
              requestBody: { content: { 'application/json': { schema: null as never } } },
              responses: { '200': { description: 'ok' } },
            },
          },
        },
      },
      config({}),
    )
    const code = files.find((file) => file.path.endsWith('routes/items.ts'))?.code ?? ''
    expect(code).toContain('postItems:t.procedure.input(z.object({q:z.string().exactOptional()}))')
  })
})

describe('makeFiles paths', () => {
  it('reads past an extension under paths and an operation without responses', () => {
    const files = makeFiles(
      {
        openapi: '3.2.0',
        info: { title: 'extensions', version: '1.0.0' },
        paths: { 'x-internal': null, '/pings': { post: {} } },
      },
      config({}),
    )
    expect(files.map((file) => path.relative(process.cwd(), file.path))).toStrictEqual([
      'src/routes/pings.ts',
      'src/routes/index.ts',
    ])
    expect(files[0]?.code).toContain('postPings:t.procedure.mutation(')
  })

  it('writes no router for a document that declares only webhooks', () => {
    const files = makeFiles(
      {
        openapi: '3.2.0',
        info: { title: 'webhooks', version: '1.0.0' },
        webhooks: { ping: { post: { responses: { '204': { description: 'none' } } } } },
      },
      config({}),
    )
    expect(files.map((file) => path.relative(process.cwd(), file.path))).toStrictEqual([
      'src/routes/index.ts',
    ])
  })
})

describe('makeFiles procedures', () => {
  it('numbers a procedure whose name another operation of the router took', () => {
    const responses = { '204': { description: 'none' } }
    const files = makeFiles(
      {
        openapi: '3.0.0',
        info: { title: 'Epics', version: '1' },
        paths: {
          '/groups/{id}/epics': { get: { responses }, post: { responses } },
          '/groups/{id}/-/epics': { get: { responses } },
          '/groups/id/epics': { get: { responses } },
          '/teams/{id}/epics': { get: { responses } },
        },
      },
      config({}),
    )
    const names = (file: string) =>
      Array.from(
        files.find((f) => f.path.endsWith(file))?.code.matchAll(/(\w+):t\.procedure/gu) ?? [],
        (match) => match[1],
      )
    expect(names('routes/groups.ts')).toStrictEqual([
      'getGroupsIdEpics',
      'postGroupsIdEpics',
      'getGroupsIdEpics2',
      'getGroupsIdEpics3',
    ])
    expect(names('routes/teams.ts')).toStrictEqual(['getTeamsIdEpics'])
  })
})

describe('makeFiles app router', () => {
  it('imports the router of /app under another name than the root router', () => {
    const responses = { '204': { description: 'none' } }
    const files = makeFiles(
      {
        openapi: '3.0.3',
        info: { title: 'App', version: '1' },
        paths: { '/app': { get: { responses } }, '/apps': { get: { responses } } },
      },
      config({}),
    )
    const code = (file: string) => files.find((f) => f.path.endsWith(file))?.code ?? ''
    expect(code('routes/app.ts')).toContain('export const appRouter=t.router({')
    expect(code('routes/index.ts').split('\n')).toStrictEqual([
      "import {initTRPC} from '@trpc/server'",
      "import superjson from 'superjson'",
      "import {appRouter as appRouter_} from './app'",
      "import {appsRouter} from './apps'",
      '',
      'const t=initTRPC.create({transformer:superjson})',
      '',
      'export const appRouter=t.router({app:appRouter_,apps:appsRouter})',
    ])
  })
})

describe('makeFiles components', () => {
  const openapi = {
    openapi: '3.2.0',
    info: { title: 'components', version: '1.0.0' },
    paths: {},
    components: {
      schemas: {
        user: { type: 'object', properties: { id: { type: 'string' } } },
        User: { type: 'object', properties: { name: { type: 'string' } } },
      },
      responses: {
        Named: {
          description: 'the second schema',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
        },
      },
      mediaTypes: { Text: { schema: { type: 'string' } } },
    },
  } as const
  const files = makeFiles(
    openapi,
    config({
      components: {
        schemas: { output: 'src/components/schemas.ts' },
        responses: { output: 'src/components/responses.ts' },
        mediaTypes: { output: 'src/components/mediaTypes.ts', exportTypes: true },
      },
    }),
  )
  const code = (file: string) => files.find((f) => f.path.endsWith(file))?.code

  it('points a $ref at the schema that took a suffixed identifier', () => {
    expect(code('responses.ts')).toContain('schema:User2Schema')
    expect(code('responses.ts')).toContain("import {User2Schema} from './schemas'")
  })

  it('leaves the schema types out when schemas.exportTypes is false', () => {
    const [schemas] = makeFiles(
      openapi,
      config({ components: { schemas: { output: 'src/schemas.ts', exportTypes: false } } }),
    )
    expect(schemas?.code).not.toContain('export type')
  })

  it('writes components.mediaTypes with their inferred types', () => {
    expect(code('mediaTypes.ts')).toBe(
      [
        "import * as z from 'zod'",
        '',
        'export const TextMediaTypeSchema=z.string()',
        '',
        'export type TextMediaTypeSchema=z.infer<typeof TextMediaTypeSchema>',
      ].join('\n'),
    )
  })
})

/** The line of `file` that imports `UserSchema` or the type of the `appRouter`. */
function importOf(files: readonly { path: string; code: string }[], file: string) {
  return files
    .find((f) => f.path.endsWith(file))
    ?.code.split('\n')
    .find((line) => /^import (?:type )?\{(?:UserSchema|appRouter)\}/u.test(line))
}

/** Every file under `packages/<name>/` in the package `name`, the rest in `server`. */
function packageRootOf(name: string) {
  return (file: string) => (file.includes(`/packages/${name}/`) ? name : 'server')
}

describe('makeFiles imports', () => {
  const openapi = {
    openapi: '3.2.0',
    info: { title: 'imports', version: '1.0.0' },
    paths: {
      '/users': {
        get: {
          responses: {
            '200': {
              description: 'a user',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
            },
          },
        },
      },
    },
    components: {
      schemas: { User: { type: 'object', properties: { id: { type: 'string' } } } },
      responses: {
        One: {
          description: 'a user',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
        },
      },
    },
  } as const

  it('imports under pathAlias what is in the directory that holds the router directory', () => {
    const files = makeFiles(
      openapi,
      config({
        pathAlias: '@/',
        components: {
          schemas: { output: 'src/components/schemas' },
          responses: { output: 'src/components/responses.ts' },
        },
        type: { output: 'src/types.ts' },
        client: { output: 'src/client.ts' },
      }),
    )
    expect(
      ['routes/users.ts', 'responses.ts', 'types.ts', 'client.ts'].map((file) =>
        importOf(files, file),
      ),
    ).toStrictEqual([
      "import {UserSchema} from '@/components/schemas'",
      "import {UserSchema} from '@/components/schemas'",
      "import type {appRouter} from '@/routes'",
      "import type {appRouter} from '@/routes'",
    ])
  })

  it('imports a components output of another package by its package', () => {
    const files = makeFiles(
      openapi,
      config({
        pathAlias: '@/',
        components: { output: 'packages/components/index.ts', package: '@packages/components' },
      }),
      packageRootOf('components'),
    )
    expect(importOf(files, 'routes/users.ts')).toBe(
      "import {UserSchema} from '@packages/components'",
    )
  })

  it('fails on a components output of another package that names no package', () => {
    expect(() =>
      makeFiles(
        openapi,
        config({ components: { schemas: { output: 'packages/schemas/index.ts' } } }),
        packageRootOf('schemas'),
      ),
    ).toThrow(
      'output imports components.schemas from another package: set components.schemas.package to the name of the package packages/schemas/index.ts is written into.',
    )
  })

  const teams: readonly (readonly [string, Operation])[] = [
    [
      'a response',
      {
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Team' } } },
          },
        },
      },
    ],
    [
      'a request body',
      {
        requestBody: {
          content: {
            'application/json': {
              schema: { type: 'array', items: { $ref: '#/components/schemas/Team' } },
            },
          },
        },
        responses: { '204': { description: 'OK' } },
      },
    ],
  ]

  it.each(teams)('fails on a property superjson refuses to send in %s', (_, post) => {
    const document: OpenAPI = {
      openapi: '3.1.0',
      info: { title: 'teams', version: '1.0.0' },
      paths: { '/teams': { post } },
      components: {
        schemas: {
          Team: {
            type: 'object',
            properties: { id: { type: 'integer' }, lead: { $ref: '#/components/schemas/Lead' } },
          },
          // A cycle through the schemas ends the search.
          Lead: {
            type: 'object',
            properties: {
              prototype: { type: 'string' },
              team: { $ref: '#/components/schemas/Team' },
            },
          },
        },
      },
    }
    expect(() => makeFiles(document, config({}))).toThrow(
      'POST /teams: the property "prototype" cannot be sent. superjson, the transformer of the generated appRouter and client, refuses the keys "__proto__", "constructor" and "prototype": rename the property.',
    )
  })

  it('imports every effect module a router names', () => {
    const files = makeFiles(
      {
        openapi: '3.2.0',
        info: { title: 'int64', version: '1.0.0' },
        paths: {
          '/counters': {
            get: {
              parameters: [
                { name: 'min', in: 'query', schema: { type: 'integer', format: 'int64' } },
              ],
              responses: { '204': { description: 'none' } },
            },
          },
        },
      },
      config({ schema: 'effect' }),
    )
    const code = files.find((file) => file.path.endsWith('routes/counters.ts'))?.code ?? ''
    expect(code.split('\n').filter((line) => line.endsWith("from 'effect'"))).toStrictEqual([
      "import { Schema, SchemaTransformation } from 'effect'",
    ])
  })
})

/** The generated client file for `client`, written next to the default router directory. */
async function clientCode(client: object) {
  const openapi = await parseOpenAPI(config({}).input)
  if (!openapi.ok) throw new Error(openapi.error)
  return makeFiles(openapi.value, config({ client: { output: 'src/client.ts', ...client } }))
    .find((file) => file.path.endsWith('client.ts'))
    ?.code.split('\n')
}

describe('makeFiles client', () => {
  it('creates the client on the router type at a same-origin path', async () => {
    expect(await clientCode({})).toStrictEqual([
      "import {createTRPCClient,httpBatchLink} from '@trpc/client'",
      "import {deserialize,serialize} from 'superjson'",
      '',
      "import type {appRouter} from './routes'",
      '',
      '/** An input without the keys whose value is `undefined`, which JSON alone never sent. */',
      'function withoutUndefined(value:unknown,copies=new WeakMap<object,unknown>()):unknown{',
      "if(value===null||typeof value!=='object')return value",
      'const known=copies.get(value)',
      'if(known!==undefined)return known',
      'if(Array.isArray(value)){const items:unknown[]=[];copies.set(value,items);for(const item of value)items.push(withoutUndefined(item,copies));return items}',
      'if(Object.getPrototypeOf(value)!==Object.prototype)return value',
      'const copy:Record<string,unknown>={}',
      'copies.set(value,copy)',
      'for(const [key,item] of Object.entries(value)){if(item!==undefined)copy[key]=withoutUndefined(item,copies)}',
      'return copy',
      '}',
      '',
      'const transformer={serialize:(value:unknown)=>serialize(withoutUndefined(value)),deserialize}',
      '',
      'export const client=createTRPCClient<typeof appRouter>({links:[httpBatchLink({url:"/",transformer})]})',
    ])
  })

  it.each([
    [{ baseUrl: '/trpc' }, '"/trpc"', []],
    [
      { baseUrl: { env: 'VITE_API_URL' } },
      'baseUrl',
      ['const baseUrl=import.meta.env.VITE_API_URL!'],
    ],
    [
      { baseUrl: { env: 'API_URL', source: 'process.env' } },
      'baseUrl',
      ['const baseUrl=process.env.API_URL!'],
    ],
    [
      { baseUrl: { env: 'API_URL', import: '@/env' } },
      'env.API_URL',
      ["import {env} from '@/env'"],
    ],
  ])('reads %j into the link url', async (client, url, lines) => {
    const code = await clientCode(client)
    expect(code?.at(-1)).toBe(
      `export const client=createTRPCClient<typeof appRouter>({links:[httpBatchLink({url:${url},transformer})]})`,
    )
    for (const line of lines) expect(code).toContain(line)
  })

  it('imports the router type from client.import and passes credentials through fetch', async () => {
    const code = await clientCode({ import: '@packages/server', credentials: 'include' })
    expect(code).toContain("import type {appRouter} from '@packages/server'")
    expect(code?.at(-1)).toBe(
      'export const client=createTRPCClient<typeof appRouter>({links:[httpBatchLink({url:"/",transformer,fetch:(input,{signal,...init}={})=>fetch(input,{...init,...(signal&&{signal}),credentials:"include"})})]})',
    )
  })
})

const EVENTS = `openapi: 3.1.0
info: { title: Events, version: 1.0.0 }
paths:
  /real-time-events:
    get:
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema: { type: string }
  /user_profiles/{id}:
    get:
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200': { description: OK }
`

const STUB = /\.query\(\(\) => \{\s*throw new TRPCError\(\{ code: 'NOT_IMPLEMENTED' \}\)\s*\}\)/u

describe('fileNameCase', () => {
  let dir = ''
  const routes = () => path.join(dir, 'routes')
  const list = () => fs.readdirSync(routes()).sort()
  const read = (file: string) => fs.readFileSync(path.join(routes(), file), 'utf8')
  const generate = (value: object = {}) =>
    run({
      input: path.join(dir, 'events.yaml'),
      output: routes(),
      components: { output: path.join(dir, 'components.ts') },
      ...value,
    })
  /** Replaces the stub of the one procedure of a router file with a resolver. */
  const implement = (file: string) => {
    const implemented = read(file).replace(STUB, ".query(() => 'live')")
    expect(implemented).toContain(".query(() => 'live')")
    fs.writeFileSync(path.join(routes(), file), implemented)
  }

  /** Writes a document whose paths each answer a string. */
  const spec = (paths: readonly string[]) => {
    fs.writeFileSync(
      path.join(dir, 'events.yaml'),
      `openapi: 3.1.0
info: { title: Users, version: 1.0.0 }
paths:
${paths.map((p) => `  ${p}:\n    get:\n      responses:\n        '200': { description: OK, content: { application/json: { schema: { type: string } } } }`).join('\n')}
`,
    )
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openapi-to-trpc-'))
    fs.writeFileSync(path.join(dir, 'events.yaml'), EVENTS)
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true })
  })

  it('names a fresh router file in kebab case and keeps the camelCase export and key', async () => {
    await generate()
    expect(list()).toStrictEqual(['index.ts', 'real-time-events.ts', 'user-profiles.ts'])
    expect(read('real-time-events.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const realTimeEventsRouter = t.router({
  getRealTimeEvents: t.procedure.output(z.string()).query(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
})
`)
    expect(read('index.ts')).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { realTimeEventsRouter } from './real-time-events'
import { userProfilesRouter } from './user-profiles'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({
  realTimeEvents: realTimeEventsRouter,
  userProfiles: userProfilesRouter,
})
`)
  })

  it("names a fresh router file after the router with 'camelCase'", async () => {
    await generate({ fileNameCase: 'camelCase' })
    expect(list()).toStrictEqual(['index.ts', 'realTimeEvents.ts', 'userProfiles.ts'])
    expect(read('index.ts')).toContain("import { realTimeEventsRouter } from './realTimeEvents'")
  })

  it('keeps an implemented resolver when regenerating', async () => {
    await generate()
    implement('real-time-events.ts')
    await generate()
    expect(list()).toStrictEqual(['index.ts', 'real-time-events.ts', 'user-profiles.ts'])
    expect(read('real-time-events.ts')).toContain(".query(() => 'live')")
  })

  it.each([
    ['camelCase', 'kebab-case', 'realTimeEvents'],
    ['kebab-case', 'camelCase', 'real-time-events'],
  ])('keeps the files of a project generated in %s when switched to %s', async (from, to, file) => {
    await generate({ fileNameCase: from })
    const before = list()
    implement(`${file}.ts`)
    await generate({ fileNameCase: to })
    expect(list()).toStrictEqual(before)
    expect(read(`${file}.ts`)).toContain(".query(() => 'live')")
    expect(read('index.ts')).toContain(`import { realTimeEventsRouter } from './${file}'`)
  })

  it.each(['kebab-case', 'camelCase'])(
    'keeps a file renamed by hand in the app router with %s',
    async (fileNameCase) => {
      await generate({ fileNameCase })
      const [events, profiles] =
        fileNameCase === 'kebab-case'
          ? ['real-time-events.ts', 'user-profiles.ts']
          : ['realTimeEvents.ts', 'userProfiles.ts']
      implement(events)
      fs.renameSync(path.join(routes(), events), path.join(routes(), 'real_time_events.ts'))
      fs.renameSync(path.join(routes(), profiles), path.join(routes(), 'UserProfiles.ts'))
      await generate({ fileNameCase })
      expect(list()).toStrictEqual(['UserProfiles.ts', 'index.ts', 'real_time_events.ts'])
      expect(read('real_time_events.ts')).toContain(".query(() => 'live')")
      expect(read('index.ts')).toContain(
        "import { realTimeEventsRouter } from './real_time_events'",
      )
      expect(read('index.ts')).toContain("import { userProfilesRouter } from './UserProfiles'")
    },
  )

  it('keeps a router in the file named as expected once all but letters and digits are ignored', async () => {
    spec(['/v1.0/items', '/.well-known/keys'])
    await generate()
    expect(list()).toStrictEqual(['index.ts', 'v10.ts', 'well-known.ts'])
    // A second holder of each router, which comes first in the directory.
    fs.copyFileSync(path.join(routes(), 'v10.ts'), path.join(routes(), 'a-copy.ts'))
    fs.copyFileSync(path.join(routes(), 'well-known.ts'), path.join(routes(), 'b-copy.ts'))
    implement('v10.ts')
    implement('well-known.ts')
    fs.renameSync(path.join(routes(), 'v10.ts'), path.join(routes(), 'v1.0.ts'))
    fs.renameSync(path.join(routes(), 'well-known.ts'), path.join(routes(), '.well-known.ts'))
    await generate()
    expect(list()).toStrictEqual([
      '.well-known.ts',
      'a-copy.ts',
      'b-copy.ts',
      'index.ts',
      'v1.0.ts',
    ])
    expect(read('index.ts')).toContain("import { v10Router } from './v1.0'")
    expect(read('index.ts')).toContain("import { wellKnownRouter } from './.well-known'")
    expect(read('v1.0.ts')).toContain(".query(() => 'live')")
    expect(read('.well-known.ts')).toContain(".query(() => 'live')")
  })

  it('takes no file for a router file by its name alone', async () => {
    fs.mkdirSync(routes())
    const helper = "import { initTRPC } from '@trpc/server'\n\nexport const t = initTRPC.create()\n"
    fs.writeFileSync(path.join(routes(), 'realTimeEvents.ts'), helper)
    fs.writeFileSync(path.join(routes(), 'user_profiles.ts'), helper)
    await generate()
    expect(list()).toStrictEqual([
      'index.ts',
      'real-time-events.ts',
      'realTimeEvents.ts',
      'user-profiles.ts',
      'user_profiles.ts',
    ])
    expect(read('realTimeEvents.ts')).toBe(helper)
    expect(read('user_profiles.ts')).toBe(helper)
    expect(read('index.ts')).toContain("import { realTimeEventsRouter } from './real-time-events'")
  })

  it('takes a name in a comment, a test or a declaration file for no router', async () => {
    fs.mkdirSync(routes())
    const helper = '/** @example const realTimeEventsRouter = t.router({}) */\nexport const a = 1\n'
    const declared = 'export const realTimeEventsRouter = 1\n'
    fs.writeFileSync(path.join(routes(), 'trpc.ts'), helper)
    fs.writeFileSync(path.join(routes(), 'events.test.ts'), declared)
    fs.writeFileSync(path.join(routes(), 'events.d.ts'), declared)
    await generate()
    expect(list()).toStrictEqual([
      'events.d.ts',
      'events.test.ts',
      'index.ts',
      'real-time-events.ts',
      'trpc.ts',
      'user-profiles.ts',
    ])
    expect(read('trpc.ts')).toBe(helper)
    expect(read('events.test.ts')).toBe(declared)
  })

  it('numbers a new router file past the numbered names that are taken', async () => {
    spec(['/index', '/Users', '/users'])
    fs.mkdirSync(routes())
    for (const name of ['index-2.ts', 'users-2.ts', 'users-3.ts']) {
      fs.writeFileSync(path.join(routes(), name), 'export const helper = 1\n')
    }
    await generate()
    expect(list()).toStrictEqual([
      'index-2.ts',
      'index-3.ts',
      'index.ts',
      'users-2.ts',
      'users-3.ts',
      'users-4.ts',
      'users.ts',
    ])
    expect(read('index.ts')).toContain('export const appRouter')
    expect(read('index.ts')).toContain("import { indexRouter } from './index-3'")
    expect(read('index.ts')).toContain("import { usersRouter } from './users-4'")
    expect(read('users-2.ts')).toBe('export const helper = 1\n')
  })

  it('reads a directory named as a file of the router directory for no router file', async () => {
    fs.mkdirSync(path.join(routes(), 'realTimeEvents.ts'), { recursive: true })
    await generate()
    expect(list()).toStrictEqual([
      'index.ts',
      'real-time-events.ts',
      'realTimeEvents.ts',
      'user-profiles.ts',
    ])
  })

  it('keeps a router in the file that declares it, whatever the file is called', async () => {
    await generate()
    implement('real-time-events.ts')
    fs.renameSync(path.join(routes(), 'real-time-events.ts'), path.join(routes(), 'events.ts'))
    await generate()
    expect(list()).toStrictEqual(['events.ts', 'index.ts', 'user-profiles.ts'])
    expect(read('events.ts')).toContain(".query(() => 'live')")
    expect(read('index.ts')).toContain("import { realTimeEventsRouter } from './events'")
  })

  it('fails on a router file that does not parse, and leaves it as it is', async () => {
    await generate()
    const broken = read('real-time-events.ts').replace(STUB, '.query(() => {')
    fs.writeFileSync(path.join(routes(), 'real-time-events.ts'), broken)
    const profiles = read('user-profiles.ts')
    expect(await generate().catch((error: unknown) => error)).toBeInstanceOf(Error)
    expect(read('real-time-events.ts')).toBe(broken)
    expect(read('user-profiles.ts')).toBe(profiles)
  })

  it('fails when the router directory cannot be listed', async () => {
    fs.writeFileSync(routes(), '')
    expect(await generate().catch((error: unknown) => error)).toBeInstanceOf(Error)
    expect(fs.readFileSync(routes(), 'utf8')).toBe('')
  })

  it('takes no generated file of the router directory for the file of a router', async () => {
    const value = { type: { output: path.join(routes(), 'real_time_events.ts') } }
    await generate(value)
    await generate(value)
    expect(list()).toStrictEqual([
      'index.ts',
      'real-time-events.ts',
      'real_time_events.ts',
      'user-profiles.ts',
    ])
    expect(read('real_time_events.ts')).toContain('export type RouterInputs')
    expect(read('real_time_events.ts')).not.toContain('realTimeEventsRouter')
  })

  it('leaves a router in its file when a new path takes the name of that file', async () => {
    spec(['/Users', '/userAPIKeys'])
    await generate()
    expect(list()).toStrictEqual(['index.ts', 'user-api-keys.ts', 'users.ts'])
    implement('users.ts')
    implement('user-api-keys.ts')
    spec(['/users', '/user-api-keys', '/Users', '/userAPIKeys'])
    await generate()
    expect(list()).toStrictEqual([
      'index.ts',
      'user-api-keys-2.ts',
      'user-api-keys.ts',
      'users-2.ts',
      'users.ts',
    ])
    expect(read('users.ts')).toContain(".query(() => 'live')")
    expect(read('users.ts')).not.toContain('usersRouter')
    expect(read('user-api-keys.ts')).toContain(".query(() => 'live')")
    expect(read('user-api-keys.ts')).not.toContain('userApiKeysRouter')
    const index = read('index.ts')
    expect(index).toContain("import { UsersRouter } from './users'")
    expect(index).toContain("import { usersRouter } from './users-2'")
    expect(index).toContain("import { userAPIKeysRouter } from './user-api-keys'")
    expect(index).toContain("import { userApiKeysRouter } from './user-api-keys-2'")
  })

  it('leaves a router in its file when that file declares a router of a new path', async () => {
    spec(['/posts'])
    await generate()
    implement('posts.ts')
    const local = "\nconst commentsRouter = t.router({ list: t.procedure.query(() => 'mine') })\n"
    fs.appendFileSync(path.join(routes(), 'posts.ts'), local)
    spec(['/comments', '/posts'])
    await generate()
    expect(list()).toStrictEqual(['comments.ts', 'index.ts', 'posts.ts'])
    expect(read('posts.ts')).toContain(".query(() => 'live')")
    expect(read('posts.ts')).toContain("list: t.procedure.query(() => 'mine')")
    expect(read('index.ts')).toContain("import { postsRouter } from './posts'")
    expect(read('index.ts')).toContain("import { commentsRouter } from './comments'")
  })

  it('gives one file that declares no router to one router alone', async () => {
    spec(['/Users', '/users'])
    fs.mkdirSync(routes())
    fs.writeFileSync(path.join(routes(), 'users.ts'), 'export const helper = 1\n')
    await generate()
    expect(list()).toStrictEqual(['index.ts', 'users-2.ts', 'users.ts'])
    expect(read('users.ts')).toContain('export const UsersRouter')
    expect(read('users.ts')).not.toContain('usersRouter')
    expect(read('users-2.ts')).toContain('export const usersRouter')
    expect(read('index.ts')).toContain("import { usersRouter } from './users-2'")
  })

  it('gives no router the name of a file the generator rewrites', async () => {
    fs.writeFileSync(
      path.join(dir, 'events.yaml'),
      `openapi: 3.1.0
info: { title: Index, version: 1.0.0 }
paths:
  /Index:
    get:
      responses:
        '200': { description: OK }
  /trpcClient:
    get:
      responses:
        '200': { description: OK }
`,
    )
    const value = { client: { output: path.join(routes(), 'trpc-client.ts') } }
    await generate(value)
    await generate(value)
    expect(list()).toStrictEqual(['index-2.ts', 'index.ts', 'trpc-client-2.ts', 'trpc-client.ts'])
    expect(read('index.ts')).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { IndexRouter } from './index-2'
import { trpcClientRouter } from './trpc-client-2'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({ Index: IndexRouter, trpcClient: trpcClientRouter })
`)
    expect(read('trpc-client.ts')).toContain('createTRPCClient')
    expect(read('trpc-client.ts')).not.toContain('trpcClientRouter')
  })

  it.each([
    ['kebab-case', ['2fa.ts', 'index.ts', 'user-api-keys-2.ts', 'user-api-keys.ts']],
    ['camelCase', ['_2fa.ts', 'index.ts', 'userAPIKeys.ts', 'userApiKeys-2.ts']],
  ])('numbers the files of routers that %s would give one file', async (fileNameCase, files) => {
    fs.writeFileSync(
      path.join(dir, 'events.yaml'),
      `openapi: 3.1.0
info: { title: Keys, version: 1.0.0 }
paths:
  /userAPIKeys:
    get:
      responses:
        '200': { description: OK }
  /user-api-keys:
    get:
      responses:
        '200': { description: OK }
  /2fa:
    get:
      responses:
        '200': { description: OK }
`,
    )
    await generate({ fileNameCase })
    await generate({ fileNameCase })
    expect(list()).toStrictEqual(files)
    expect(read(files[3] ?? '')).toContain(
      fileNameCase === 'kebab-case' ? 'userAPIKeysRouter' : 'userApiKeysRouter',
    )
  })
})

describe('openapiToTrpc', () => {
  it('keeps an implemented resolver when regenerating', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openapi-to-trpc-'))
    const value = {
      output: path.join(dir, 'routes'),
      components: { output: path.join(dir, 'components.ts') },
    }
    const router = path.join(dir, 'routes/user-profiles.ts')
    await run(value)
    const stub = fs.readFileSync(router, 'utf8')
    const implemented = stub.replace(
      /\.query\(\(\) => \{\s*throw new TRPCError\(\{ code: 'NOT_IMPLEMENTED' \}\)\s*\}\)/u,
      ".query(({ input }) => ({ user: { id: input.userId, name: 'Ada' } }))",
    )
    expect(implemented).not.toBe(stub)
    fs.writeFileSync(router, implemented)
    await run(value)
    expect(fs.readFileSync(router, 'utf8')).toBe(implemented)
    fs.rmSync(dir, { recursive: true })
  })

  it('keeps the names a router file imports itself from a library, and no left component', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openapi-to-trpc-'))
    const value = {
      output: path.join(dir, 'routes'),
      components: { output: path.join(dir, 'components.ts') },
    }
    const router = path.join(dir, 'routes/posts.ts')
    await run(value)
    fs.writeFileSync(
      router,
      `import type { AnyRouter } from '@trpc/server'\nimport { GoneSchema } from '../components'\n${fs.readFileSync(router, 'utf8')}`,
    )
    await run(value)
    const imports = fs
      .readFileSync(router, 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('import '))
    expect(imports).toStrictEqual([
      "import { initTRPC, TRPCError, type AnyRouter } from '@trpc/server'",
      "import * as z from 'zod'",
      "import { CreatePostSchema, PostSchema } from '../components'",
    ])
    fs.rmSync(dir, { recursive: true })
  })

  it('finds the package of each output by the nearest package.json', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openapi-to-trpc-'))
    for (const name of ['server', 'components']) {
      fs.mkdirSync(path.join(dir, name), { recursive: true })
      fs.writeFileSync(path.join(dir, name, 'package.json'), '{}')
    }
    const value = {
      output: path.join(dir, 'server/src/routes'),
      components: { schemas: { output: path.join(dir, 'components/src/index.ts') } },
    }
    const error = await runError(value)
    expect({ _tag: error._tag, message: error.message }).toStrictEqual({
      _tag: 'GenerateError',
      message: `output imports components.schemas from another package: set components.schemas.package to the name of the package ${path.relative(process.cwd(), value.components.schemas.output)} is written into.`,
    })
    await run({
      ...value,
      components: { schemas: { ...value.components.schemas, package: '@packages/components' } },
    })
    expect(fs.readFileSync(path.join(dir, 'server/src/routes/posts.ts'), 'utf8')).toContain(
      "from '@packages/components'",
    )
    fs.rmSync(dir, { recursive: true })
  })

  it('reports an unreadable input', async () => {
    // The message is the parser's own and names the absolute path, so the tag is what is held.
    const error = await runError({ input: 'missing.yaml' })
    expect(error._tag).toBe('GenerateError')
  })
})
