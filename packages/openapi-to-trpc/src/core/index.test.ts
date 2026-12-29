import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import * as NodeServices from '@effect/platform-node/NodeServices'
import { Effect } from 'effect'
import { parseOpenAPI } from 'oas-truth'
import type { Content, OpenAPI, Operation, RequestBody, Schema } from 'oas-truth'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'

import { parseConfig } from '../config/index.js'
import { makeFiles } from './files.js'
import { openapiToTrpc } from './index.js'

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
      'src/routes/accounts.ts',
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
    expect(code).toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'

const t=initTRPC.create()

export const itemsRouter=t.router({
/** POST /items */
postItems:t.procedure.input(z.object({q:z.string().exactOptional()})).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`)
  })

  it('follows a parameter, a request body and a response that are aliases of another component', () => {
    const files = makeFiles(
      {
        openapi: '3.1.0',
        info: { title: 'Pets', version: '1' },
        paths: {
          '/pets': {
            get: {
              parameters: [{ $ref: '#/components/parameters/PageSize' }],
              responses: { '200': { $ref: '#/components/responses/Listed' } },
            },
            post: {
              requestBody: { $ref: '#/components/requestBodies/NewPet' },
              responses: { '204': { description: 'none' } },
            },
          },
        },
        components: {
          parameters: {
            Limit: { name: 'limit', in: 'query', schema: { type: 'integer' } },
            PageSize: { $ref: '#/components/parameters/Limit', description: 'Page size' },
          },
          requestBodies: {
            Pet: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['name'],
                    properties: { name: { type: 'string' } },
                  },
                },
              },
            },
            NewPet: { $ref: '#/components/requestBodies/Pet', description: 'For creation' },
          },
          responses: {
            Pets: {
              description: 'Pets',
              content: {
                'application/json': { schema: { type: 'array', items: { type: 'string' } } },
              },
            },
            Listed: { $ref: '#/components/responses/Pets', description: 'Listed' },
          },
        },
      },
      config({}),
    )
    expect(files.find((file) => file.path.endsWith('routes/pets.ts'))?.code)
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'

const t=initTRPC.create()

export const petsRouter=t.router({
/** GET /pets */
getPets:t.procedure.input(z.object({limit:z.int().exactOptional()})).output(z.array(z.string())).query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})}),
/** POST /pets */
postPets:t.procedure.input(z.object({name:z.string()})).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`)
  })

  it.each<[string, Operation, string]>([
    [
      'a parameter',
      { parameters: [{ $ref: '#/components/parameters/Gone' }] },
      'GET /pets: a parameter cannot be resolved (Unresolved parameter reference: #/components/parameters/Gone). A parameter is a Parameter Object, or a $ref to one in the same document.',
    ],
    [
      'a request body',
      { requestBody: { $ref: '#/components/requestBodies/Loop' } },
      'GET /pets: the request body cannot be resolved (Cyclic request body reference: #/components/requestBodies/Loop -> #/components/requestBodies/Loop). A request body is a Request Body Object, or a $ref to one in the same document.',
    ],
    [
      'a response',
      { responses: { '200': { $ref: '#/components/responses/Gone' } } },
      'GET /pets: the 200 response cannot be resolved (Unresolved response reference: #/components/responses/Gone). A response is a Response Object, or a $ref to one in the same document.',
    ],
  ])('fails on %s whose $ref cannot be followed', (_, get, message) => {
    expect(
      failure({
        openapi: '3.1.0',
        info: { title: 'Pets', version: '1' },
        paths: { '/pets': { get } },
        components: { requestBodies: { Loop: { $ref: '#/components/requestBodies/Loop' } } },
      }),
    ).toBe(message)
  })
})

/** The last line of `POST /pets`, whose request body and 200 response have the content given. */
const petsProcedure = (content: Content) =>
  makeFiles(
    {
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1' },
      paths: {
        '/pets': {
          post: {
            requestBody: { required: true, content },
            responses: { '200': { description: 'ok', content } },
          },
        },
      },
    },
    config({}),
  )
    .find((file) => file.path.endsWith('routes/pets.ts'))
    ?.code.split('\n')
    .at(-1)

describe('makeFiles media types', () => {
  const name: Schema = {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string' } },
  }

  it.each(['application/json', 'application/JSON', 'application/problem+json; charset=utf-8'])(
    'reads %s as JSON in a request body and in a response',
    (mediaType) => {
      expect(petsProcedure({ [mediaType]: { schema: name } })).toBe(
        "postPets:t.procedure.input(z.object({name:z.string()})).output(z.object({name:z.string()})).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})",
      )
    },
  )

  it('reads past a media type that is not JSON though a parameter of it says json', () => {
    expect(
      petsProcedure({
        'text/plain; profile=json': { schema: { type: 'string' } },
        'application/json': { schema: name },
      }),
    ).toBe(
      "postPets:t.procedure.input(z.object({name:z.string()})).output(z.object({name:z.string()})).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})",
    )
  })
})

/** The last line of `POST /items`, whose required request body has the content given. */
const itemsBodyProcedure = (content: Content, parameters: Operation['parameters'] = []) =>
  makeFiles(
    {
      openapi: '3.1.0',
      info: { title: 'Items', version: '1' },
      paths: {
        '/items': {
          post: {
            parameters,
            requestBody: { required: true, content },
            responses: { '204': { description: 'No content' } },
          },
        },
      },
    },
    config({}),
  )
    .find((file) => file.path.endsWith('routes/items.ts'))
    ?.code.split('\n')
    .at(-1)

/** The error `POST /items` fails generation with, for the request body content given. */
function itemsBodyFailure(content: Content, parameters: Operation['parameters'] = []) {
  try {
    return itemsBodyProcedure(content, parameters)
  } catch (error) {
    return error instanceof Error ? error.message : error
  }
}

describe('makeFiles JSON media types of a request body', () => {
  const stub = ".mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})"
  // A document can give a media type no schema; the type of oas-truth cannot.
  const schemaless = {} as never

  it.each<[string, Content]>([
    [
      'before',
      {
        'application/json': schemaless,
        'application/vnd.example+json': { schema: { type: 'string' } },
      },
    ],
    [
      'after',
      {
        'application/vnd.example+json': { schema: { type: 'string' } },
        'application/json': schemaless,
      },
    ],
  ])('checks the schema of one JSON media type with a schemaless one %s it', (_, content) => {
    expect(itemsBodyProcedure(content)).toBe(`postItems:t.procedure.input(z.string())${stub}`)
  })

  it('takes the schema two JSON media types share, whatever the order of its keys', () => {
    expect(
      itemsBodyProcedure({
        'application/json': { schema: { type: 'integer', minimum: 1 } },
        'application/vnd.example+json': { schema: { minimum: 1, type: 'integer' } },
      }),
    ).toBe(`postItems:t.procedure.input(z.int().min(1))${stub}`)
  })

  it.each<[string, Content, string, string]>([
    [
      'as written',
      {
        'application/json': { schema: { type: 'string' } },
        'application/vnd.example+json': { schema: { type: 'integer' } },
      },
      'application/json',
      'application/vnd.example+json',
    ],
    [
      'swapped',
      {
        'application/vnd.example+json': { schema: { type: 'integer' } },
        'application/json': { schema: { type: 'string' } },
      },
      'application/vnd.example+json',
      'application/json',
    ],
  ])('fails on JSON media types with different schemas, %s', (_, content, first, second) => {
    expect(itemsBodyFailure(content)).toBe(
      `POST /items: the request body has different schemas for ${JSON.stringify(first)} and ${JSON.stringify(second)}, which one input cannot take: a procedure checks its input with one validator. Give the JSON media types of the request body the same schema, or keep one of them.`,
    )
  })

  it('takes a JSON media type whose schema is a $ref to the schema of another, as bundle writes one', () => {
    expect(
      itemsBodyProcedure({
        'application/json': { schema: { type: 'string', minLength: 1 } },
        'application/merge-patch+json': {
          // The type of oas-truth takes a $ref to components.schemas only; bundle writes this one.
          schema: {
            $ref: '#/paths/~1items/post/requestBody/content/application~1json/schema' as never,
          },
        },
      }),
    ).toBe(`postItems:t.procedure.input(z.string().min(1))${stub}`)
  })

  it('takes a schema that a bundled $ref shares further down', () => {
    const item: Schema = {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'integer' } },
    }
    expect(
      itemsBodyProcedure({
        'application/json': { schema: { type: 'object', properties: { item } } },
        'application/merge-patch+json': {
          schema: {
            type: 'object',
            properties: {
              item: {
                // The type of oas-truth takes a $ref to components.schemas only; bundle writes this one.
                $ref: '#/paths/~1items/post/requestBody/content/application~1json/schema/properties/item' as never,
              },
            },
          },
        },
      }),
    ).toBe(
      `postItems:t.procedure.input(z.object({item:z.object({id:z.int()}).exactOptional()}))${stub}`,
    )
  })

  it('takes schemas that differ only in annotations and in the order of required', () => {
    expect(
      itemsBodyProcedure({
        'application/json': {
          schema: {
            type: 'object',
            description: 'An item',
            required: ['a', 'b'],
            properties: { a: { type: 'string' }, b: { type: 'string', title: 'B' } },
          },
        },
        'application/merge-patch+json': {
          // A specification extension, which the type of oas-truth does not show.
          schema: {
            type: 'object',
            required: ['b', 'a'],
            properties: { a: { type: 'string' }, b: { type: 'string' } },
            ...JSON.parse('{"x-note":"patch"}'),
          },
        },
      }),
    ).toBe(
      `postItems:t.procedure.input(z.object({a:z.string(),b:z.string()}).meta({description:"An item"}))${stub}`,
    )
  })

  it('fails on a $ref with a constraint beside it and the same $ref without one', () => {
    const components = { schemas: { Name: { type: 'string' } } } as const
    expect(
      (() => {
        try {
          return makeFiles(
            {
              openapi: '3.1.0',
              info: { title: 'Items', version: '1' },
              paths: {
                '/items': {
                  post: {
                    requestBody: {
                      required: true,
                      content: {
                        'application/json': { schema: { $ref: '#/components/schemas/Name' } },
                        'application/merge-patch+json': {
                          schema: { $ref: '#/components/schemas/Name', maxLength: 5 },
                        },
                      },
                    },
                    responses: { '204': { description: 'No content' } },
                  },
                },
              },
              components,
            },
            config({}),
          )
        } catch (error) {
          return error instanceof Error ? error.message : error
        }
      })(),
    ).toBe(
      'POST /items: the request body has different schemas for "application/json" and "application/merge-patch+json", which one input cannot take: a procedure checks its input with one validator. Give the JSON media types of the request body the same schema, or keep one of them.',
    )
  })

  it('fails on a boolean schema beside an object schema', () => {
    expect(
      itemsBodyFailure({
        'application/json': { schema: { type: 'string' } },
        // A boolean schema (OpenAPI 3.1), which the type of oas-truth does not show.
        'application/merge-patch+json': { schema: true as never },
      }),
    ).toBe(
      'POST /items: the request body has different schemas for "application/json" and "application/merge-patch+json", which one input cannot take: a procedure checks its input with one validator. Give the JSON media types of the request body the same schema, or keep one of them.',
    )
  })

  it('follows a media type given by a $ref, and a $ref through an array index', () => {
    expect(
      itemsBodyFailure(
        {
          'application/json': { schema: { type: 'string' } },
          // The type of oas-truth cannot say a media type is a $ref; bundle and OpenAPI 3.2 can.
          'application/merge-patch+json': {
            $ref: '#/paths/~1items/post/parameters/0/content/application~1json',
          } as never,
        },
        // A parameter whose content the media type given by a $ref names.
        [
          {
            name: 'q',
            in: 'query',
            content: { 'application/json': { schema: { type: 'integer' } } },
          },
        ],
      ),
    ).toBe(
      'POST /items: the request body has different schemas for "application/json" and "application/merge-patch+json", which one input cannot take: a procedure checks its input with one validator. Give the JSON media types of the request body the same schema, or keep one of them.',
    )
  })

  it('takes an empty JSON media type after another for one without a schema', () => {
    expect(
      itemsBodyProcedure({
        'application/json': { schema: { type: 'string' } },
        // An empty value in YAML; the type of oas-truth cannot say it.
        'application/merge-patch+json': null as never,
      }),
    ).toBe(`postItems:t.procedure.input(z.string())${stub}`)
  })

  it('leaves out a media type that is not JSON', () => {
    expect(
      itemsBodyProcedure({
        'text/plain': { schema: { type: 'integer' } },
        'application/json': { schema: { type: 'string' } },
      }),
    ).toBe(`postItems:t.procedure.input(z.string())${stub}`)
  })
})

/** The last line of `GET /items`, whose responses are the ones given. */
const itemsResponseProcedure = (responses: Operation['responses']) =>
  makeFiles(
    {
      openapi: '3.1.0',
      info: { title: 'Items', version: '1' },
      paths: { '/items': { get: { responses } } },
    },
    config({}),
  )
    .find((file) => file.path.endsWith('routes/items.ts'))
    ?.code.split('\n')
    .at(-1)

/** The error `GET /items` fails generation with, for the responses given. */
function itemsResponseFailure(responses: Operation['responses']) {
  try {
    return itemsResponseProcedure(responses)
  } catch (error) {
    return error instanceof Error ? error.message : error
  }
}

describe('makeFiles JSON media types of a response', () => {
  const stub = ".query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})"
  // A document can give a media type no schema; the type of oas-truth cannot.
  const schemaless = {} as never

  it.each<[string, Content]>([
    [
      'before',
      {
        'application/json': schemaless,
        'application/vnd.example+json': { schema: { type: 'integer' } },
      },
    ],
    [
      'after',
      {
        'application/vnd.example+json': { schema: { type: 'integer' } },
        'application/json': schemaless,
      },
    ],
  ])('checks the schema of one JSON media type with a schemaless one %s it', (_, content) => {
    expect(itemsResponseProcedure({ '200': { description: 'OK', content } })).toBe(
      `getItems:t.procedure.output(z.int())${stub}`,
    )
  })

  it('takes the schema two JSON media types share, whatever the order of its keys', () => {
    expect(
      itemsResponseProcedure({
        '200': {
          description: 'OK',
          content: {
            'application/json': { schema: { type: 'integer', minimum: 1 } },
            'application/vnd.example+json': { schema: { minimum: 1, type: 'integer' } },
          },
        },
      }),
    ).toBe(`getItems:t.procedure.output(z.int().min(1))${stub}`)
  })

  it.each<[string, Content, string, string]>([
    [
      'as written',
      {
        'application/json': { schema: { type: 'string' } },
        'application/vnd.example+json': { schema: { type: 'integer' } },
      },
      'application/json',
      'application/vnd.example+json',
    ],
    [
      'swapped',
      {
        'application/vnd.example+json': { schema: { type: 'integer' } },
        'application/json': { schema: { type: 'string' } },
      },
      'application/vnd.example+json',
      'application/json',
    ],
  ])('fails on JSON media types with different schemas, %s', (_, content, first, second) => {
    expect(itemsResponseFailure({ '200': { description: 'OK', content } })).toBe(
      `GET /items: the 200 response has different schemas for ${JSON.stringify(first)} and ${JSON.stringify(second)}, which one output cannot take: a procedure checks its output with one validator. Give the JSON media types of the 200 response the same schema, or keep one of them.`,
    )
  })

  it('reads no further 2xx response once one gives a schema, even one whose media types conflict', () => {
    expect(
      itemsResponseProcedure({
        '200': {
          description: 'OK',
          content: { 'application/json': { schema: { type: 'string' } } },
        },
        '206': {
          description: 'Partial',
          content: {
            'application/json': { schema: { type: 'string' } },
            'application/vnd.example+json': { schema: { type: 'integer' } },
          },
        },
      }),
    ).toBe(`getItems:t.procedure.output(z.string())${stub}`)
  })

  it.each<[string, Content, string]>([
    ['false', { 'application/json': { schema: false as never } }, 'z.never()'],
    ['{ not: {} }', { 'application/json': { schema: { not: {} } } }, 'z.never()'],
    ['true', { 'application/json': { schema: true as never } }, 'z.any()'],
    ['{}', { 'application/json': { schema: {} } }, 'z.any()'],
  ])('checks the output against a schema of %s', (_, content, output) => {
    expect(itemsResponseProcedure({ '200': { description: 'OK', content } })).toBe(
      `getItems:t.procedure.output(${output})${stub}`,
    )
  })

  it('stops at a 200 response whose schema is false rather than read the 201 response', () => {
    expect(
      itemsResponseProcedure({
        '200': { description: 'OK', content: { 'application/json': { schema: false as never } } },
        '201': {
          description: 'Created',
          content: { 'application/json': { schema: { type: 'string' } } },
        },
      }),
    ).toBe(`getItems:t.procedure.output(z.never())${stub}`)
  })

  it('fails on a boolean schema beside a JSON media type with another schema', () => {
    expect(
      itemsResponseFailure({
        '200': {
          description: 'OK',
          content: {
            'application/json': { schema: true as never },
            'application/vnd.example+json': { schema: { type: 'integer' } },
          },
        },
      }),
    ).toBe(
      'GET /items: the 200 response has different schemas for "application/json" and "application/vnd.example+json", which one output cannot take: a procedure checks its output with one validator. Give the JSON media types of the 200 response the same schema, or keep one of them.',
    )
  })

  it('reads the next 2xx response when every JSON media type of the first has no schema', () => {
    expect(
      itemsResponseProcedure({
        '200': { description: 'OK', content: { 'application/json': schemaless } },
        '201': {
          description: 'Created',
          content: { 'application/json': { schema: { type: 'string' } } },
        },
      }),
    ).toBe(`getItems:t.procedure.output(z.string())${stub}`)
  })
})

/** The last line of `GET /items`, with the parameters and the components given. */
const itemsProcedure = (
  parameters: NonNullable<Operation['parameters']>,
  components: OpenAPI['components'] = {},
) =>
  makeFiles(
    {
      openapi: '3.1.0',
      info: { title: 'Items', version: '1' },
      paths: { '/items': { get: { parameters, responses: { '200': { description: 'OK' } } } } },
      components,
    },
    config({}),
  )
    .find((file) => file.path.endsWith('routes/items.ts'))
    ?.code.split('\n')
    .at(-1)

describe('makeFiles content parameters', () => {
  const filter = {
    name: 'filter',
    in: 'query',
    required: true,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          required: ['q'],
          properties: { q: { type: 'string', minLength: 1 } },
        },
      },
    },
  } as const
  const limit = { name: 'limit', in: 'query', schema: { type: 'integer' } } as const

  it.each([
    ['inline', [filter, limit], {}],
    [
      'under components.parameters',
      [{ $ref: '#/components/parameters/Filter' }, limit],
      { parameters: { Filter: filter } },
    ],
  ] as const)(
    'reads a query parameter given by JSON content under its own name, %s',
    (_, parameters, components) => {
      expect(itemsProcedure(parameters, components)).toBe(
        "getItems:t.procedure.input(z.object({filter:z.object({q:z.string().min(1)}),limit:z.int().exactOptional()})).query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})",
      )
    },
  )

  it.each<[string, boolean, boolean, string]>([
    ['true, which takes any value', true, true, 'include:z.any()'],
    ['false, which takes none', false, true, 'include:z.never()'],
    [
      'false on an optional parameter, which leaves it out',
      false,
      false,
      'include:z.never().exactOptional()',
    ],
  ])('keeps a parameter whose schema is %s', (_, schema, required, property) => {
    expect(itemsProcedure([{ name: 'include', in: 'query', required, schema }])).toBe(
      `getItems:t.procedure.input(z.object({${property}})).query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`,
    )
  })

  it('fails on a query parameter given by content that is not JSON', () => {
    expect(() =>
      itemsProcedure([{ ...filter, content: { 'text/csv': { schema: { type: 'string' } } } }]),
    ).toThrow(
      'GET /items: the query parameter "filter" is given by "text/csv" content, which a procedure cannot take: its input is JSON. Give the parameter a schema, or JSON content.',
    )
  })
})

/** The last line of the router of `POST /items/{id}`, the operation given, with `Named` declared. */
const itemLine = (post: Operation) =>
  makeFiles(
    {
      openapi: '3.1.0',
      info: { title: 'Items', version: '1' },
      paths: { '/items/{id}': { post } },
      components: {
        schemas: {
          Named: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
        },
      },
    },
    config({}),
  )
    .find((file) => file.path.endsWith('routes/items.ts'))
    ?.code.split('\n')
    .at(-1)

/** The router of `POST /pets` for the library given, whose request body is all its input. */
const petsRouter = (schema: string, requestBody: RequestBody) =>
  makeFiles(
    {
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1' },
      paths: { '/pets': { post: { requestBody, responses: { '204': { description: 'none' } } } } },
      components: {
        schemas: {
          Pet: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
        },
      },
    },
    config({ schema }),
  ).find((file) => file.path.endsWith('routes/pets.ts'))?.code

/**
 * The lines of the router of `POST <route>`, the operation given, with a `Pet` whose `id` is
 * read-only and `secret` write-only, and a read-only `Tag`.
 */
const directedPetsLines = (route: string, operation: Operation) =>
  makeFiles(
    {
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1' },
      paths: { [route]: { post: operation } },
      components: {
        schemas: {
          Pet: {
            type: 'object',
            required: ['id', 'name', 'secret'],
            properties: {
              id: { type: 'integer', readOnly: true },
              name: { type: 'string' },
              secret: { type: 'string', writeOnly: true },
            },
          },
          Tag: { type: 'string', readOnly: true },
        },
      },
    },
    config({}),
  )
    .find((file) => file.path.endsWith('routes/pets.ts'))
    ?.code.split('\n')

describe('makeFiles read-only and write-only properties', () => {
  const STUB = ".mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})"
  const body = {
    required: true,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
  } as const
  const responses = {
    '200': {
      description: 'ok',
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
    },
  } as const

  it('checks a request and a response against the form of the schema each reads', () => {
    expect(directedPetsLines('/pets', { requestBody: body, responses })).toStrictEqual([
      "import {initTRPC,TRPCError} from '@trpc/server'",
      "import {PetRequestSchema,PetResponseSchema} from '../components'",
      '',
      'const t=initTRPC.create()',
      '',
      'export const petsRouter=t.router({',
      '/** POST /pets */',
      `postPets:t.procedure.input(PetRequestSchema).output(PetResponseSchema)${STUB}`,
    ])
  })

  it.each<[string, Schema, string]>([
    ['inline', { type: 'string', readOnly: true }, 'z.string().meta({readOnly:true})'],
    ['in a component it refers to', { $ref: '#/components/schemas/Tag' }, 'TagSchema'],
  ])('keeps a required parameter whose schema is read-only required, %s', (_, schema, tag) => {
    const parameters = [{ name: 'tag', in: 'path', required: true, schema }] as const
    expect(directedPetsLines('/pets/{tag}', { parameters, responses: {} })?.at(-1)).toBe(
      `postPetsTag:t.procedure.input(z.object({tag:${tag}}))${STUB}`,
    )
  })

  it('keeps a required body whose schema is read-only required under body', () => {
    const tag = { name: 'tag', in: 'path', required: true, schema: { type: 'string' } } as const
    const requestBody = {
      required: true,
      content: {
        'application/json': {
          schema: { type: 'array', items: { type: 'string' }, readOnly: true },
        },
      },
    } as const
    expect(
      directedPetsLines('/pets/{tag}', { parameters: [tag], requestBody, responses: {} })?.at(-1),
    ).toBe(
      `postPetsTag:t.procedure.input(z.object({tag:z.string(),body:z.array(z.string()).meta({readOnly:true})}))${STUB}`,
    )
  })

  it('lets a request leave out a read-only property of a body flattened next to a parameter', () => {
    const tag = { name: 'tag', in: 'path', required: true, schema: { type: 'string' } } as const
    expect(
      directedPetsLines('/pets/{tag}', { parameters: [tag], requestBody: body, responses: {} })?.at(
        -1,
      ),
    ).toBe(
      `postPetsTag:t.procedure.input(z.object({tag:z.string(),id:z.int().meta({readOnly:true}).exactOptional(),name:z.string(),secret:z.string().meta({writeOnly:true})}))${STUB}`,
    )
  })
})

describe('makeFiles optional input', () => {
  const STUB = ".mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})"
  const names: Content = {
    'application/json': { schema: { type: 'array', items: { type: 'string' } } },
  }

  it.each([
    ['zod', 'z.optional(z.array(z.string()))'],
    ['valibot', 'v.optional(v.array(v.string()))'],
    ['arktype', `type("string[]").or('undefined')`],
    ['effect', 'Schema.toStandardSchemaV1(Schema.UndefinedOr(Schema.Array(Schema.String)))'],
  ])(
    'lets a call leave out an optional body that is all its input with %s',
    (schema, validator) => {
      expect(petsRouter(schema, { content: names })?.split('\n').at(-1)).toBe(
        `postPets:t.procedure.input(${validator})${STUB}`,
      )
    },
  )

  it('keeps a required body that is all its input required', () => {
    expect(petsRouter('zod', { required: true, content: names })?.split('\n').at(-1)).toBe(
      `postPets:t.procedure.input(z.array(z.string()))${STUB}`,
    )
  })

  it.each<[string, readonly string[]]>([
    ['zod', ["import * as z from 'zod'"]],
    ['valibot', ["import * as v from 'valibot'"]],
    ['arktype', []],
    ['effect', ["import { Schema } from 'effect'"]],
  ])('imports what the optional wrapper of a component body needs with %s', (schema, imports) => {
    const code = petsRouter(schema, {
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
    })
    expect(code?.split('\n').slice(0, imports.length + 2)).toStrictEqual([
      "import {initTRPC,TRPCError} from '@trpc/server'",
      ...imports,
      "import {PetSchema} from '../components'",
    ])
  })
})

describe('makeFiles merged input', () => {
  const id = { name: 'id', in: 'path', required: true, schema: { type: 'string' } } as const
  const responses = { '204': { description: 'none' } }
  const STUB = ".mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})"
  /** `POST /items/{id}` with a required JSON body of the schema given. */
  const post = (schema: Schema, parameters: Operation['parameters'] = [id]): Operation => ({
    parameters,
    requestBody: { required: true, content: { 'application/json': { schema } } },
    responses,
  })

  it.each(['toString', 'valueOf'])(
    'keeps a required body field named %s, which Object.prototype has, beside a parameter',
    (key) => {
      expect(
        itemLine(
          post({ type: 'object', required: [key], properties: { [key]: { type: 'string' } } }),
        ),
      ).toBe(
        `postItemsId:t.procedure.input(z.object({id:z.string(),${key}:z.preprocess((val)=>typeof val==='function'?undefined:val,z.string())}))${STUB}`,
      )
    },
  )

  it('fails on a body field named constructor beside a parameter, as it does without one', () => {
    expect(() =>
      itemLine(post({ type: 'object', properties: { constructor: { type: 'string' } as const } })),
    ).toThrow(
      'POST /items/{id}: the property "constructor" cannot be sent. superjson, the transformer of the generated appRouter and client, refuses the keys "__proto__", "constructor" and "prototype": rename the property.',
    )
  })

  it.each<[string, Schema]>([
    [
      'inline',
      {
        type: 'object',
        properties: { note: { type: 'string' } },
        allOf: [{ $ref: '#/components/schemas/Named' }],
      },
    ],
    ['in a component it refers to', { $ref: '#/components/schemas/Note' }],
  ])('keeps the allOf of an object body flattened next to a parameter, %s', (_, schema) => {
    const files = makeFiles(
      {
        openapi: '3.1.0',
        info: { title: 'Items', version: '1' },
        paths: { '/items/{id}': { post: post(schema) } },
        components: {
          schemas: {
            Named: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
            Note: {
              type: 'object',
              description: 'A note, and what Named requires',
              properties: { note: { type: 'string' } },
              allOf: [{ $ref: '#/components/schemas/Named' }],
            },
          },
        },
      },
      config({}),
    )
    expect(
      files
        .find((file) => file.path.endsWith('routes/items.ts'))
        ?.code.split('\n')
        .at(-1),
    ).toBe(
      `postItemsId:t.procedure.input(z.intersection(z.looseObject({id:z.string(),note:z.string().exactOptional()}),NamedSchema))${STUB}`,
    )
  })

  it.each<[string, Schema, string]>([
    [
      'a minProperties, which would count the parameters',
      { type: 'object', properties: { note: { type: 'string' } }, minProperties: 1 },
      "body:z.looseObject({note:z.string().exactOptional()}).check((ctx)=>{const val=ctx.value;if(!(globalThis.Object.keys(val).length>=1)){ctx.issues.push({code:'too_small',origin:'object',minimum:1,inclusive:true,input:val,continue:true})}})",
    ],
    [
      'a nullable type, as null could hold no parameter',
      { type: ['object', 'null'], properties: { note: { type: 'string' } } },
      'body:z.object({note:z.string().exactOptional()}).nullable()',
    ],
    [
      'a subschema that closes the object, which would refuse the parameters',
      {
        type: 'object',
        properties: { note: { type: 'string' } },
        allOf: [
          { type: 'object', properties: { name: { type: 'string' } }, additionalProperties: false },
        ],
      },
      'body:z.intersection(z.looseObject({note:z.string().exactOptional()}),z.strictObject({name:z.string().exactOptional()}))',
    ],
    [
      'a subschema that names a parameter',
      { type: 'object', properties: { note: { type: 'string' } }, allOf: [{ required: ['id'] }] },
      'body:z.intersection(z.looseObject({note:z.string().exactOptional()}),z.any().check((ctx)=>{const val=ctx.value;if(typeof val!==\'object\'||val===null||globalThis.Array.isArray(val))return;const result=z.looseObject({}).refine((val)=>["id"].every((key)=>globalThis.Object.hasOwn(val,key))).safeParse(val);if(!result.success){for(const issue of result.error.issues){ctx.issues.push({...issue,input:ctx.value,continue:true})}}}))',
    ],
    [
      'a discriminator that reads a parameter, as its members are held to it',
      {
        type: 'object',
        properties: { note: { type: 'string' } },
        oneOf: [{ $ref: '#/components/schemas/Named' }],
        discriminator: { propertyName: 'id' },
      },
      'body:z.intersection(z.looseObject({note:z.string().exactOptional()}),z.xor([z.intersection(NamedSchema,z.object({id:z.literal("Named")}))]))',
    ],
    ['no object', { type: 'array', items: { type: 'integer' } }, 'body:z.array(z.int())'],
  ])('puts a body under body beside a parameter when it has %s', (_, schema, body) => {
    expect(itemLine(post(schema))).toBe(
      `postItemsId:t.procedure.input(z.object({id:z.string(),${body}}))${STUB}`,
    )
  })

  it.each([
    ['omitted', {}],
    ['false', { required: false }],
  ])('makes a body under body optional when its required flag is %s', (_, flag) => {
    const content: Content = {
      'application/json': { schema: { type: 'array', items: { type: 'integer' } } },
    }
    expect(itemLine({ parameters: [id], requestBody: { content, ...flag }, responses })).toBe(
      `postItemsId:t.procedure.input(z.object({id:z.string(),body:z.array(z.int()).exactOptional()}))${STUB}`,
    )
  })

  it('makes a body under body optional through the $ref of its Request Body Object', () => {
    const optional = makeFiles(
      {
        openapi: '3.1.0',
        info: { title: 'Items', version: '1' },
        paths: {
          '/items/{id}': {
            post: {
              parameters: [id],
              requestBody: { $ref: '#/components/requestBodies/Ids' },
              responses,
            },
          },
        },
        components: {
          requestBodies: {
            Ids: {
              content: {
                'application/json': { schema: { type: 'array', items: { type: 'integer' } } },
              },
            },
          },
        },
      },
      config({}),
    )
      .find((file) => file.path.endsWith('routes/items.ts'))
      ?.code.split('\n')
      .at(-1)
    expect(optional).toBe(
      `postItemsId:t.procedure.input(z.object({id:z.string(),body:z.array(z.int()).exactOptional()}))${STUB}`,
    )
  })

  /** `POST /items/{id}` with an optional JSON body of the schema given. */
  const optionalPost = (schema: Schema): Operation => ({
    parameters: [id],
    requestBody: { content: { 'application/json': { schema } } },
    responses,
  })

  it.each<[string, Schema, string]>([
    [
      'no field it requires',
      { type: 'object', properties: { note: { type: 'string' } } },
      'z.object({id:z.string(),note:z.string().exactOptional()})',
    ],
    [
      'no field it requires but a parameter',
      {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'integer' }, note: { type: 'string' } },
        additionalProperties: false,
      },
      'z.strictObject({id:z.string(),note:z.string().exactOptional()})',
    ],
  ])('flattens an optional body next to a parameter when it has %s', (_, schema, validator) => {
    expect(itemLine(optionalPost(schema))).toBe(
      `postItemsId:t.procedure.input(${validator})${STUB}`,
    )
  })

  it.each<[string, Schema, string]>([
    [
      'a field it requires',
      { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
      'z.object({name:z.string()})',
    ],
    [
      'a field it requires, in a component it refers to',
      { $ref: '#/components/schemas/Named' },
      'NamedSchema',
    ],
    [
      'an allOf',
      {
        type: 'object',
        properties: { note: { type: 'string' } },
        allOf: [{ type: 'object', properties: { tag: { type: 'string' } } }],
      },
      'z.intersection(z.looseObject({note:z.string().exactOptional()}),z.object({tag:z.string().exactOptional()}))',
    ],
    [
      'an anyOf',
      {
        type: 'object',
        properties: { note: { type: 'string' } },
        anyOf: [{ type: 'object', properties: { tag: { type: 'string' } } }],
      },
      'z.intersection(z.looseObject({note:z.string().exactOptional()}),z.union([z.object({tag:z.string().exactOptional()})]))',
    ],
    [
      'a oneOf',
      {
        type: 'object',
        properties: { note: { type: 'string' } },
        oneOf: [{ type: 'object', properties: { tag: { type: 'string' } } }],
      },
      'z.intersection(z.looseObject({note:z.string().exactOptional()}),z.xor([z.object({tag:z.string().exactOptional()})]))',
    ],
  ])('puts an optional body under body beside a parameter when it has %s', (_, schema, body) => {
    expect(itemLine(optionalPost(schema))).toBe(
      `postItemsId:t.procedure.input(z.object({id:z.string(),body:${body}.exactOptional()}))${STUB}`,
    )
  })

  it.each(['path', 'query'] as const)(
    'fails on a %s parameter named body beside a body under body',
    (location) => {
      expect(
        failure({
          openapi: '3.1.0',
          info: { title: 'Imports', version: '1' },
          paths: {
            [location === 'path' ? '/imports/{body}' : '/imports']: {
              post: post({ type: 'array', items: { type: 'integer' } }, [
                { name: 'body', in: location, required: true, schema: { type: 'string' } },
              ]),
            },
          },
        }),
      ).toBe(
        `POST ${location === 'path' ? '/imports/{body}' : '/imports'}: the parameter "body" and the request body would both be the key "body" of the input, where a body that is not flattened next to the parameters goes. Rename the parameter in the document.`,
      )
    },
  )

  const pathId = {
    in: 'path',
    name: 'id',
    required: true,
    schema: { type: 'string', pattern: '^P-' },
  } as const
  const queryId = {
    in: 'query',
    name: 'id',
    required: true,
    schema: { type: 'integer', minimum: 1 },
  } as const

  it.each<[string, OpenAPI['paths']]>([
    ['the path one first', { '/pets/{id}': { get: { parameters: [pathId, queryId], responses } } }],
    [
      'the query one first',
      { '/pets/{id}': { get: { parameters: [queryId, pathId], responses } } },
    ],
    [
      'the path one on the path item',
      { '/pets/{id}': { parameters: [pathId], get: { parameters: [queryId], responses } } },
    ],
    [
      'both under components.parameters',
      {
        '/pets/{id}': {
          get: {
            parameters: [
              { $ref: '#/components/parameters/PathId' },
              { $ref: '#/components/parameters/QueryId' },
            ],
            responses,
          },
        },
      },
    ],
  ])('fails on a path and a query parameter of one name, %s', (_, paths) => {
    expect(
      failure({
        openapi: '3.1.0',
        info: { title: 'Pets', version: '1' },
        paths,
        components: { parameters: { PathId: pathId, QueryId: queryId } },
      }),
    ).toBe(
      'GET /pets/{id}: the path parameter and the query parameter "id" would both be the key "id" of the input, which holds every parameter under its name. Rename one of them in the document.',
    )
  })

  it('lets an operation parameter override the one of its path item with its location and name', () => {
    const files = makeFiles(
      {
        openapi: '3.1.0',
        info: { title: 'Pets', version: '1' },
        paths: {
          '/pets/{id}': {
            parameters: [pathId, { in: 'query', name: 'page', schema: { type: 'string' } }],
            get: {
              parameters: [
                { in: 'path', name: 'id', required: true, schema: { type: 'integer' } },
                { in: 'query', name: 'page', schema: { type: 'integer' } },
              ],
              responses,
            },
          },
        },
      },
      config({}),
    )
    expect(
      files
        .find((file) => file.path.endsWith('routes/pets.ts'))
        ?.code.split('\n')
        .at(-1),
    ).toBe(
      "getPetsId:t.procedure.input(z.object({id:z.int(),page:z.int().exactOptional()})).query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})",
    )
  })
})

describe('makeFiles code extensions', () => {
  it('writes no code extension of the document into a validator', () => {
    const files = makeFiles(
      {
        openapi: '3.1.0',
        info: { title: 'Tags', version: '1' },
        paths: {
          '/tags': {
            post: {
              requestBody: {
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        name: {
                          type: 'string',
                          'x-transform': '.transform((name) => name.trim())',
                        },
                      },
                    },
                  },
                },
              },
              responses: {
                '200': {
                  description: 'ok',
                  content: { 'application/json': { schema: { $ref: '#/components/schemas/Tag' } } },
                },
              },
            },
          },
        },
        components: {
          schemas: {
            Tag: { type: 'string', 'x-codec': 'z.string().transform((tag) => tag.toUpperCase())' },
          },
        },
      },
      config({}),
    )
    expect(
      files.flatMap((file) => (file.path.endsWith('routes/index.ts') ? [] : [file.code])),
    ).toStrictEqual([
      `import * as z from 'zod'

export const TagSchema=z.string()

export type Tag=z.infer<typeof TagSchema>`,
      `import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'
import {TagSchema} from '../components'

const t=initTRPC.create()

export const tagsRouter=t.router({
/** POST /tags */
postTags:t.procedure.input(z.optional(z.object({name:z.string().exactOptional()}))).output(TagSchema).mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`,
    ])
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
    expect(files[0]?.code).toBe(`import {initTRPC,TRPCError} from '@trpc/server'

const t=initTRPC.create()

export const pingsRouter=t.router({
/** POST /pings */
postPings:t.procedure.mutation(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`)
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
        files.find((f) => f.path.endsWith(file))?.code.matchAll(/(?<name>\w+):t\.procedure/gu) ??
          [],
        (match) => match.groups?.name,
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
    expect(code('routes/app.ts')).toBe(`import {initTRPC,TRPCError} from '@trpc/server'

const t=initTRPC.create()

export const appRouter=t.router({
/** GET /app */
getApp:t.procedure.query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`)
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
    expect(code('responses.ts')).toBe(`import {User2Schema} from './schemas'

export const NamedResponse={description:"the second schema",content:{"application/json":{schema:User2Schema}}}`)
  })

  it('leaves the schema types out when schemas.exportTypes is false', () => {
    const [schemas] = makeFiles(
      openapi,
      config({ components: { schemas: { output: 'src/schemas.ts', exportTypes: false } } }),
    )
    expect(schemas?.code).toBe(`import * as z from 'zod'

export const UserSchema=z.object({id:z.string().exactOptional()})

export const User2Schema=z.object({name:z.string().exactOptional()})`)
  })

  it('writes components.mediaTypes with their inferred types', () => {
    expect(code('mediaTypes.ts')).toBe(
      [
        "import * as z from 'zod'",
        '',
        'export const TextMediaTypeSchema=z.string()',
        '',
        'export type TextMediaType=z.infer<typeof TextMediaTypeSchema>',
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

/** What every client declares between its imports and the client itself. */
const CLIENT_BODY = [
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
]

describe('makeFiles client', () => {
  it('creates the client on the router type at a same-origin path', async () => {
    await expect(clientCode({})).resolves.toStrictEqual([
      "import {createTRPCClient,httpBatchLink} from '@trpc/client'",
      "import {deserialize,serialize} from 'superjson'",
      '',
      "import type {appRouter} from './routes'",
      '',
      ...CLIENT_BODY,
      'export const client=createTRPCClient<typeof appRouter>({links:[httpBatchLink({url:"/",transformer})]})',
    ])
  })

  it.each([
    [{ baseUrl: '/trpc' }, '"/trpc"', ["import type {appRouter} from './routes'", '']],
    [
      { baseUrl: { env: 'VITE_API_URL' } },
      'baseUrl',
      [
        "import type {appRouter} from './routes'",
        '',
        'const baseUrl=import.meta.env.VITE_API_URL!',
        '',
      ],
    ],
    [
      { baseUrl: { env: 'API_URL', source: 'process.env' } },
      'baseUrl',
      ["import type {appRouter} from './routes'", '', 'const baseUrl=process.env.API_URL!', ''],
    ],
    [
      { baseUrl: { env: 'API_URL', import: '@/env' } },
      'env.API_URL',
      ["import {env} from '@/env'", "import type {appRouter} from './routes'", ''],
    ],
  ])('reads %j into the link url', async (client, url, lines) => {
    await expect(clientCode(client)).resolves.toStrictEqual([
      "import {createTRPCClient,httpBatchLink} from '@trpc/client'",
      "import {deserialize,serialize} from 'superjson'",
      '',
      ...lines,
      ...CLIENT_BODY,
      `export const client=createTRPCClient<typeof appRouter>({links:[httpBatchLink({url:${url},transformer})]})`,
    ])
  })

  it('imports the router type from client.import and passes credentials through fetch', async () => {
    await expect(
      clientCode({ import: '@packages/server', credentials: 'include' }),
    ).resolves.toStrictEqual([
      "import {createTRPCClient,httpBatchLink} from '@trpc/client'",
      "import {deserialize,serialize} from 'superjson'",
      '',
      "import type {appRouter} from '@packages/server'",
      '',
      ...CLIENT_BODY,
      'export const client=createTRPCClient<typeof appRouter>({links:[httpBatchLink({url:"/",transformer,fetch:(input,{signal,...init}={})=>fetch(input,{...init,...(signal&&{signal}),credentials:"include"})})]})',
    ])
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
    expect(implemented).not.toBe(read(file))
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
  /** GET /real-time-events */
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
    expect(read('index.ts')).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { realTimeEventsRouter } from './realTimeEvents'
import { userProfilesRouter } from './userProfiles'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({
  realTimeEvents: realTimeEventsRouter,
  userProfiles: userProfilesRouter,
})
`)
  })

  it('keeps an implemented resolver when regenerating', async () => {
    await generate()
    implement('real-time-events.ts')
    await generate()
    expect(list()).toStrictEqual(['index.ts', 'real-time-events.ts', 'user-profiles.ts'])
    expect(read('real-time-events.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const realTimeEventsRouter = t.router({
  /** GET /real-time-events */
  getRealTimeEvents: t.procedure.output(z.string()).query(() => 'live'),
})
`)
  })

  it.each([
    ['camelCase', 'kebab-case', 'realTimeEvents', 'userProfiles'],
    ['kebab-case', 'camelCase', 'real-time-events', 'user-profiles'],
  ])(
    'keeps the files of a project generated in %s when switched to %s',
    async (from, to, file, other) => {
      await generate({ fileNameCase: from })
      const before = list()
      implement(`${file}.ts`)
      await generate({ fileNameCase: to })
      expect(list()).toStrictEqual(before)
      expect(read(`${file}.ts`)).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const realTimeEventsRouter = t.router({
  /** GET /real-time-events */
  getRealTimeEvents: t.procedure.output(z.string()).query(() => 'live'),
})
`)
      expect(read('index.ts')).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { realTimeEventsRouter } from './${file}'
import { userProfilesRouter } from './${other}'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({
  realTimeEvents: realTimeEventsRouter,
  userProfiles: userProfilesRouter,
})
`)
    },
  )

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
      expect(read('real_time_events.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const realTimeEventsRouter = t.router({
  /** GET /real-time-events */
  getRealTimeEvents: t.procedure.output(z.string()).query(() => 'live'),
})
`)
      expect(read('index.ts')).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { realTimeEventsRouter } from './real_time_events'
import { userProfilesRouter } from './UserProfiles'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({
  realTimeEvents: realTimeEventsRouter,
  userProfiles: userProfilesRouter,
})
`)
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
    expect(read('index.ts')).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { v10Router } from './v1.0'
import { wellKnownRouter } from './.well-known'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({ v10: v10Router, wellKnown: wellKnownRouter })
`)
    expect(read('v1.0.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const v10Router = t.router({
  /** GET /v1.0/items */
  getV10Items: t.procedure.output(z.string()).query(() => 'live'),
})
`)
    expect(read('.well-known.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const wellKnownRouter = t.router({
  /** GET /.well-known/keys */
  getWellKnownKeys: t.procedure.output(z.string()).query(() => 'live'),
})
`)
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
    expect(read('index.ts')).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { indexRouter } from './index-3'
import { UsersRouter } from './users'
import { usersRouter } from './users-4'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({ index: indexRouter, Users: UsersRouter, users: usersRouter })
`)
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
    expect(read('events.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const realTimeEventsRouter = t.router({
  /** GET /real-time-events */
  getRealTimeEvents: t.procedure.output(z.string()).query(() => 'live'),
})
`)
    expect(read('index.ts')).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { realTimeEventsRouter } from './events'
import { userProfilesRouter } from './user-profiles'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({
  realTimeEvents: realTimeEventsRouter,
  userProfiles: userProfilesRouter,
})
`)
  })

  it('fails on a router file that does not parse, and leaves it as it is', async () => {
    await generate()
    const broken = read('real-time-events.ts').replace(STUB, '.query(() => {')
    fs.writeFileSync(path.join(routes(), 'real-time-events.ts'), broken)
    const profiles = read('user-profiles.ts')
    await expect(generate()).rejects.toBeInstanceOf(Error)
    expect(read('real-time-events.ts')).toBe(broken)
    expect(read('user-profiles.ts')).toBe(profiles)
  })

  it('fails when the router directory cannot be listed', async () => {
    fs.writeFileSync(routes(), '')
    await expect(generate()).rejects.toBeInstanceOf(Error)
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
    expect(read('real_time_events.ts'))
      .toBe(`import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server'
import type { appRouter } from '.'

export type RouterInputs = inferRouterInputs<typeof appRouter>
export type RouterOutputs = inferRouterOutputs<typeof appRouter>
`)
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
    expect(read('users.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const UsersRouter = t.router({
  /** GET /Users */
  getUsers: t.procedure.output(z.string()).query(() => 'live'),
})
`)
    expect(read('user-api-keys.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const userAPIKeysRouter = t.router({
  /** GET /userAPIKeys */
  getUserAPIKeys: t.procedure.output(z.string()).query(() => 'live'),
})
`)
    const index = read('index.ts')
    expect(index).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { usersRouter } from './users-2'
import { userApiKeysRouter } from './user-api-keys-2'
import { UsersRouter } from './users'
import { userAPIKeysRouter } from './user-api-keys'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({
  users: usersRouter,
  userApiKeys: userApiKeysRouter,
  Users: UsersRouter,
  userAPIKeys: userAPIKeysRouter,
})
`)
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
    expect(read('posts.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const postsRouter = t.router({
  /** GET /posts */
  getPosts: t.procedure.output(z.string()).query(() => 'live'),
})

const commentsRouter = t.router({ list: t.procedure.query(() => 'mine') })
`)
    expect(read('index.ts')).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { commentsRouter } from './comments'
import { postsRouter } from './posts'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({ comments: commentsRouter, posts: postsRouter })
`)
  })

  it('gives one file that declares no router to one router alone', async () => {
    spec(['/Users', '/users'])
    fs.mkdirSync(routes())
    fs.writeFileSync(path.join(routes(), 'users.ts'), 'export const helper = 1\n')
    await generate()
    expect(list()).toStrictEqual(['index.ts', 'users-2.ts', 'users.ts'])
    expect(read('users.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'
export const helper = 1

const t = initTRPC.create()

export const UsersRouter = t.router({
  /** GET /Users */
  getUsers: t.procedure.output(z.string()).query(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
})
`)
    expect(read('users-2.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const usersRouter = t.router({
  /** GET /users */
  getUsers: t.procedure.output(z.string()).query(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
})
`)
    expect(read('index.ts')).toBe(`import { initTRPC } from '@trpc/server'
import superjson from 'superjson'
import { UsersRouter } from './users'
import { usersRouter } from './users-2'

const t = initTRPC.create({ transformer: superjson })

export const appRouter = t.router({ Users: UsersRouter, users: usersRouter })
`)
  })

  it('reserves a component file before its first entry and keeps the implemented router', async () => {
    spec(['/examples'])
    const value = {
      components: { examples: { output: path.join(routes(), 'examples.ts'), split: false } },
    }
    await generate(value)
    expect(list()).toStrictEqual(['examples-2.ts', 'index.ts'])
    implement('examples-2.ts')
    const router = read('examples-2.ts')
    const index = read('index.ts')
    fs.appendFileSync(
      path.join(dir, 'events.yaml'),
      'components:\n  examples:\n    Demo: { value: hello }\n',
    )
    await generate(value)
    expect(list()).toStrictEqual(['examples-2.ts', 'examples.ts', 'index.ts'])
    expect(read('examples-2.ts')).toBe(router)
    expect(read('index.ts')).toBe(index)
  })

  it.each([
    ['before', ''],
    ['after', 'components:\n  examples:\n    Demo: { value: hello }\n'],
  ])(
    'refuses a component destination that holds a router %s the first entry is added',
    async (_, components) => {
      spec(['/examples'])
      await generate()
      implement('examples.ts')
      const before = list().map((file) => [file, read(file)])
      fs.appendFileSync(path.join(dir, 'events.yaml'), components)
      const output = path.join(routes(), 'examples.ts')
      const error = await runError({
        input: path.join(dir, 'events.yaml'),
        output: routes(),
        components: { examples: { output, split: false } },
      })
      expect(error._tag).toBe('GenerateError')
      expect(error.message).toBe(
        `${output} declares examplesRouter: move the router or choose another component output before generating`,
      )
      expect(list().map((file) => [file, read(file)])).toStrictEqual(before)
    },
  )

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
    expect(read('trpc-client.ts'))
      .toBe(`import { createTRPCClient, httpBatchLink } from '@trpc/client'
import { deserialize, serialize } from 'superjson'

import type { appRouter } from '.'

/** An input without the keys whose value is \`undefined\`, which JSON alone never sent. */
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
  links: [httpBatchLink({ url: '/', transformer })],
})
`)
  })

  it.each([
    [
      'kebab-case',
      ['2fa.ts', 'index.ts', 'user-api-keys-2.ts', 'user-api-keys.ts'],
      'userAPIKeys',
      '/userAPIKeys',
    ],
    [
      'camelCase',
      ['_2fa.ts', 'index.ts', 'userAPIKeys.ts', 'userApiKeys-2.ts'],
      'userApiKeys',
      '/user-api-keys',
    ],
  ])(
    'numbers the files of routers that %s would give one file',
    async (fileNameCase, files, router, route) => {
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
      expect(read(files[3] ?? '')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'

const t = initTRPC.create()

export const ${router}Router = t.router({
  /** GET ${route} */
  get${router.charAt(0).toUpperCase()}${router.slice(1)}: t.procedure.query(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
})
`)
    },
  )
})

/** A GET that answers the string `value`, as the lines of a path item. */
const answer = (value: string) => `    get:
      responses:
        '200':
          description: ${value}
          content:
            application/json:
              schema: { type: string, const: ${value} }`

describe('operations', () => {
  let dir = ''
  const routes = () => path.join(dir, 'routes')
  const read = (file: string) => fs.readFileSync(path.join(routes(), file), 'utf8')
  const generate = () =>
    run({
      input: path.join(dir, 'api.yaml'),
      output: routes(),
      components: { output: path.join(dir, 'components.ts') },
    })
  const generateError = async () => {
    const error = await runError({
      input: path.join(dir, 'api.yaml'),
      output: routes(),
      components: { output: path.join(dir, 'components.ts') },
    })
    return { _tag: error._tag, message: error.message }
  }
  const profileA = `  /users/my-profile:\n${answer('A')}`
  const profileB = `  /users/my_profile:\n${answer('B')}`
  const write = (paths: string, rest = '') => {
    fs.writeFileSync(
      path.join(dir, 'api.yaml'),
      `openapi: 3.1.0\ninfo: { title: Profiles, version: '1' }\npaths:\n${paths}\n${rest}`,
    )
  }
  /** Replaces the stub of each procedure of a router file, in order, with a resolver. */
  const implement = (file: string, resolvers: readonly string[]) => {
    const implemented = resolvers.reduce(
      (code, resolver) => code.replace(STUB, `.query(() => ${resolver})`),
      read(file),
    )
    fs.writeFileSync(path.join(routes(), file), implemented)
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openapi-to-trpc-'))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true })
  })

  it('keeps each resolver with its operation when two paths of one name change order', async () => {
    write(`${profileA}\n${profileB}`)
    await generate()
    implement('users.ts', ['readA()', 'readB()'])
    expect(read('users.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const usersRouter = t.router({
  /** GET /users/my-profile */
  getUsersMyProfile: t.procedure.output(z.literal('A')).query(() => readA()),
  /** GET /users/my_profile */
  getUsersMyProfile2: t.procedure.output(z.literal('B')).query(() => readB()),
})
`)
    write(`${profileB}\n${profileA}`)
    await generate()
    expect(read('users.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const usersRouter = t.router({
  /** GET /users/my-profile */
  getUsersMyProfile2: t.procedure.output(z.literal('A')).query(() => readA()),
  /** GET /users/my_profile */
  getUsersMyProfile: t.procedure.output(z.literal('B')).query(() => readB()),
})
`)
  })

  it('keeps the resolver of the path that stays when the first of two of one name is deleted', async () => {
    write(`${profileA}\n${profileB}`)
    await generate()
    implement('users.ts', ['readA()', 'readB()'])
    write(profileB)
    await generate()
    expect(read('users.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const usersRouter = t.router({
  /** GET /users/my_profile */
  getUsersMyProfile: t.procedure.output(z.literal('B')).query(() => readB()),
})
`)
  })

  it('refuses, before it writes a file, procedures of one name that say no operation', async () => {
    write(`${profileA}\n${profileB}`)
    await generate()
    implement('users.ts', ['readA()', 'readB()'])
    // A file as it was written before a procedure said its operation.
    const unnamed = read('users.ts').replaceAll(/ +\/\*\* GET .* \*\/\n/gu, '')
    fs.writeFileSync(path.join(routes(), 'users.ts'), unnamed)
    const index = read('index.ts')
    fs.rmSync(path.join(routes(), 'index.ts'))
    write(`${profileB}\n${profileA}`)
    await expect(generateError()).resolves.toStrictEqual({
      _tag: 'GenerateError',
      message: `${path.relative(process.cwd(), path.join(routes(), 'users.ts'))}: the procedure getUsersMyProfile does not say which operation it implements, and getUsersMyProfile is a name that more than one operation has been given: they are numbered in document order (getUsersMyProfile, getUsersMyProfile2), so after a change to the document the name alone may belong to another operation, and its resolver would be given to that one. Write the operation above the procedure, and above every procedure numbered with it, as the comment the generator writes (/** GET /users/{id} */: the method and the path as the document spells them), then run again. In the document as it is now, getUsersMyProfile is GET /users/my_profile.`,
    })
    expect(fs.readdirSync(routes())).toStrictEqual(['users.ts'])
    expect(read('users.ts')).toBe(unnamed)
    // With the operations written back above the procedures, the run goes through.
    fs.writeFileSync(
      path.join(routes(), 'users.ts'),
      unnamed
        .replace('  getUsersMyProfile:', '  /** GET /users/my-profile */\n  getUsersMyProfile:')
        .replace('  getUsersMyProfile2:', '  /** GET /users/my_profile */\n  getUsersMyProfile2:'),
    )
    await generate()
    expect(read('index.ts')).toBe(index)
    expect(read('users.ts')).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const usersRouter = t.router({
  /** GET /users/my-profile */
  getUsersMyProfile2: t.procedure.output(z.literal('A')).query(() => readA()),
  /** GET /users/my_profile */
  getUsersMyProfile: t.procedure.output(z.literal('B')).query(() => readB()),
})
`)
  })

  it('keeps the procedures of a path item that moves to components.pathItems', async () => {
    const count = `  /pets/count:\n${answer('count')}`
    write(`  /pets:\n${answer('pets')}\n${count}`)
    await generate()
    implement('pets.ts', ['listPets()', 'countPets()'])
    const implemented = read('pets.ts')
    expect(implemented).toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'

const t = initTRPC.create()

export const petsRouter = t.router({
  /** GET /pets */
  getPets: t.procedure.output(z.literal('pets')).query(() => listPets()),
  /** GET /pets/count */
  getPetsCount: t.procedure.output(z.literal('count')).query(() => countPets()),
})
`)
    write(
      `  /pets:\n    $ref: '#/components/pathItems/Pets'\n${count}`,
      `components:\n  pathItems:\n    Pets:\n${answer('pets')
        .split('\n')
        .map((line) => `  ${line}`)
        .join('\n')}\n`,
    )
    await generate()
    expect(read('pets.ts')).toBe(implemented)
  })
})

/** The name of every procedure the document generates, in the order of its files. */
const procedureNames = (openapi: OpenAPI) =>
  makeFiles(openapi, config({})).flatMap((file) =>
    Array.from(file.code.matchAll(/(?<name>\w+):t\.procedure/gu), (match) => match.groups?.name),
  )

/** The same, or the sentence generation fails with. */
function failure(openapi: OpenAPI) {
  try {
    return procedureNames(openapi)
  } catch (error) {
    return error instanceof Error ? error.message : error
  }
}

describe('makeFiles path items', () => {
  const responses = { '204': { description: 'none' } }
  const info = { title: 'Pets', version: '1' }

  it('follows a $ref to components.pathItems, and through another $ref', () => {
    expect(
      procedureNames({
        openapi: '3.1.0',
        info,
        paths: {
          '/pets': { $ref: '#/components/pathItems/Pets' },
          '/animals': { $ref: '#/components/pathItems/Animals' },
          '/pets/{id}': { get: { responses } },
        },
        components: {
          pathItems: {
            Pets: { get: { responses }, post: { responses } },
            Animals: { $ref: '#/components/pathItems/Pets' },
          },
        },
      }),
    ).toStrictEqual(['getPets', 'postPets', 'getPetsId', 'getAnimals', 'postAnimals'])
  })

  it('lays what a path item says beside its $ref over what it refers to', () => {
    const files = makeFiles(
      {
        openapi: '3.1.0',
        info,
        paths: {
          '/pets/{id}': {
            $ref: '#/components/pathItems/Pet',
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          },
        },
        components: { pathItems: { Pet: { get: { responses } } } },
      },
      config({}),
    )
    expect(files.find((file) => file.path.endsWith('routes/pets.ts'))?.code)
      .toBe(`import {initTRPC,TRPCError} from '@trpc/server'
import * as z from 'zod'

const t=initTRPC.create()

export const petsRouter=t.router({
/** GET /pets/{id} */
getPetsId:t.procedure.input(z.object({id:z.string()})).query(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})})`)
  })

  it.each([
    ['one that is not there', '#/components/pathItems/Gone'],
    ['another document', './pets.yaml#/Pets'],
    ['another path', '#/paths/~1pets~1count'],
    ['itself', '#/components/pathItems/Loop'],
  ])('fails on a path item whose $ref is to %s', (_, ref) => {
    expect(
      failure({
        openapi: '3.1.0',
        info,
        // The type has no $ref but to a component: a document can say any.
        paths: { '/pets': { $ref: ref as never }, '/pets/count': { get: { responses } } },
        components: { pathItems: { Loop: { $ref: '#/components/pathItems/Loop' } } },
      }),
    ).toBe(
      `/pets: the path item $ref ${JSON.stringify(ref)} cannot be resolved. A path item refers to one under components.pathItems of the same document: #/components/pathItems/<name>.`,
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
    expect(fs.readFileSync(path.join(dir, 'server/src/routes/posts.ts'), 'utf8'))
      .toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as z from 'zod'
import { CreatePostSchema, PostSchema } from '@packages/components'

const t = initTRPC.create()

export const postsRouter = t.router({
  /** GET /posts */
  getPosts: t.procedure
    .input(z.object({ limit: z.int().min(1).max(100).exactOptional() }))
    .output(z.array(PostSchema))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts */
  postPosts: t.procedure
    .input(CreatePostSchema)
    .output(PostSchema)
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts/import */
  postPostsImport: t.procedure.input(z.optional(z.array(CreatePostSchema))).mutation(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
  /** GET /posts/search */
  getPostsSearch: t.procedure
    .input(
      z.object({
        filter: z.object({ q: z.string().min(1) }),
        limit: z.int().min(1).max(100).exactOptional(),
      }),
    )
    .output(z.array(PostSchema))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** GET /posts/{postId} */
  getPostsPostId: t.procedure
    .input(z.object({ postId: z.int().min(1) }))
    .output(PostSchema)
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** PUT /posts/{postId} */
  putPostsPostId: t.procedure
    .input(z.object({ postId: z.int().min(1), body: CreatePostSchema.exactOptional() }))
    .output(PostSchema)
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** DELETE /posts/{postId} */
  deletePostsPostId: t.procedure.input(z.object({ postId: z.int().min(1) })).mutation(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
  /** PUT /posts/{postId}/tags */
  putPostsPostIdTags: t.procedure
    .input(z.object({ postId: z.int(), body: z.array(z.string()) }))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts/{postId}/notes */
  postPostsPostIdNotes: t.procedure
    .input(z.object({ postId: z.int(), body: z.array(z.string().min(1)).exactOptional() }))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts/{postId}/labels */
  postPostsPostIdLabels: t.procedure
    .input(
      z.intersection(
        z.looseObject({
          postId: z.int().min(1),
          toString: z.preprocess(
            (val) => (typeof val === 'function' ? undefined : val),
            z.string(),
          ),
          valueOf: z.preprocess(
            (val) => (typeof val === 'function' ? undefined : val),
            z.string().nullable(),
          ),
        }),
        z.object({ name: z.string().min(1) }),
      ),
    )
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
`)
    fs.rmSync(dir, { recursive: true })
  })

  it('reports an unreadable input', async () => {
    const error = await runError({ input: 'missing.yaml' })
    const file = path.resolve('missing.yaml')
    expect({ _tag: error._tag, message: error.message }).toStrictEqual({
      _tag: 'OpenAPIError',
      message: `Error opening file ${file}: ENOENT: no such file or directory, open '${file}'`,
    })
  })
})
