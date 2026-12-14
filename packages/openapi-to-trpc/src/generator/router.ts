import { isRecord, schemaRefToName } from 'oas-truth'
import type { OpenAPI, Operation, Parameter, Reference, RequestBody, Schema } from 'oas-truth'

import type { Context } from './components.js'
import { LIBRARIES } from './library.js'

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const

/**
 * tRPC procedures grouped by router name (the first path segment), in document order. GET becomes
 * a query, every other method a mutation; path/query parameters and the JSON body are merged into
 * one input object, and the first 2xx JSON response becomes the output. A procedure is named after
 * its method and the words of its path; two operations of a router that spell the same name
 * (`/groups/{id}/epics` and `/groups/{id}/-/epics`, `/users/{id}` and `/users/id`) keep it for
 * the first in document order and number the others (`getGroupsIdEpics2`).
 */
export function makeProcedures(openapi: OpenAPI, context: Context) {
  const validator = (schema: Schema) =>
    LIBRARIES[context.library].standard(context.adapter.toExpression(schema))
  const paths = openapi.paths ?? {}
  const procedures = Object.keys(paths)
    .filter(isPath)
    .flatMap((path) => {
      const item = paths[path]
      return item === undefined ? [] : [{ path, item }]
    })
    .flatMap(({ path, item }) =>
      METHODS.flatMap((method) => {
        const operation = item[method]
        if (operation === undefined) return []
        const input = makeInput(
          openapi,
          [...(item.parameters ?? []), ...(operation.parameters ?? [])],
          operation.requestBody,
        )
        const output = makeOutput(openapi, operation.responses)
        const refused = [input, output]
          .map((schema) => findRefusedKey(openapi, schema))
          .find(Boolean)
        if (refused !== undefined) {
          throw new Error(
            `${method.toUpperCase()} ${path}: the property ${JSON.stringify(refused)} cannot be sent. superjson, the transformer of the generated appRouter and client, refuses the keys "__proto__", "constructor" and "prototype": rename the property.`,
          )
        }
        const chain = [
          input && `.input(${validator(input)})`,
          output && `.output(${validator(output)})`,
          `.${method === 'get' ? 'query' : 'mutation'}(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})`,
        ].join('')
        const name = `${method}${words(path).map(capitalize).join('')}`
        return [{ router: makeRouterName(path), name, chain }]
      }),
    )
  return new Map(
    Array.from(
      Map.groupBy(procedures, (p) => p.router),
      ([router, list]) => {
        const names = makeUniqueNames(list.map((p) => p.name))
        return [router, list.map((p, index) => `${names[index] ?? p.name}:t.procedure${p.chain}`)]
      },
    ),
  )
}

/** The keys superjson refuses to serialize, in an input or an output, at any depth. */
const REFUSED = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * The first property of a schema, or of a schema it refers to, that superjson refuses: such a
 * procedure would throw on every call, so generating it fails instead. `seen` ends a cycle of
 * `$ref`.
 */
function findRefusedKey(
  openapi: OpenAPI,
  schema: unknown,
  seen = new Set<string>(),
): string | undefined {
  if (Array.isArray(schema)) {
    return schema.map((item) => findRefusedKey(openapi, item, seen)).find(Boolean)
  }
  if (!isRecord(schema)) return undefined
  const ref = schema.$ref
  if (typeof ref === 'string') {
    if (seen.has(ref)) return undefined
    seen.add(ref)
    return findRefusedKey(openapi, openapi.components?.schemas?.[schemaRefToName(ref)], seen)
  }
  const properties = schema.properties
  const own = isRecord(properties)
    ? Object.keys(properties).find((key) => REFUSED.has(key))
    : undefined
  return own ?? findRefusedKey(openapi, Object.values(schema), seen)
}

/** The names in order, one that is taken already numbered from 2 until it is free. */
function makeUniqueNames(names: readonly string[]) {
  // Every name added is new to the set, so the set keeps one entry per name, in order.
  const unique = names.reduce((taken, name) => {
    const candidates = [name, ...Array.from(taken, (_, index) => `${name}${index + 2}`)]
    return taken.add(candidates.find((candidate) => !taken.has(candidate)) ?? name)
  }, new Set<string>())
  return [...unique]
}

/** A key of `paths` that holds a path item: the others are specification extensions (`x-...`). */
function isPath(key: string): key is `/${string}` {
  return key.startsWith('/')
}

export function makeRouter(router: string, procedures: readonly string[]) {
  return `const t=initTRPC.create()\n\nexport const ${router}Router=t.router({${procedures.join(',')}})`
}

/** A router of the `appRouter`: its camelCase name, and the file it is in (without `.ts`). */
export type RouterFile = { readonly router: string; readonly file: string }

/** The name `index.ts` imports a router under: its export, but for the root router's own name. */
function localRouterName(router: string) {
  return router === 'app' ? 'appRouter_' : `${router}Router`
}

/**
 * The `appRouter`, created with the superjson transformer: an output validator decodes an int64
 * into a `bigint`, which `JSON.stringify` refuses, so the response could not be written without
 * one. tRPC serializes with the transformer of the router it serves, so this is the one place
 * that sets it, and the router files (the user's) are left as they are. It is superjson itself,
 * not a wrapper: tRPC's `mergeRouters` compares transformers by identity, and the user's own
 * routers name the same one.
 *
 * Every router is under its name. The router of `/app` is exported as `appRouter` from its own
 * file, the name of the root router here, so it is imported as `appRouter_`.
 */
export function makeAppRouter(routers: readonly RouterFile[]) {
  return [
    "import {initTRPC} from '@trpc/server'",
    "import superjson from 'superjson'",
    ...routers.map(({ router, file }) =>
      router === 'app'
        ? `import {appRouter as ${localRouterName(router)}} from './${file}'`
        : `import {${localRouterName(router)}} from './${file}'`,
    ),
    '',
    'const t=initTRPC.create({transformer:superjson})',
    '',
    `export const appRouter=t.router({${routers.map(({ router }) => `${router}:${localRouterName(router)}`).join(',')}})`,
  ].join('\n')
}

/**
 * The file name each router is expected in, without `.ts`: the router name in kebab case, a
 * change of case being a word break and an acronym one word (`realTimeEvents` as
 * `real-time-events`, `userAPIKeys` as `user-api-keys`), as hono-takibi names its handler
 * files, or the router name itself with `camelCase`. Two routers can be expected in one file
 * (`userAPIKeys` and `userApiKeys`); the caller tells them apart.
 */
export function makeRouterFileNames(
  routers: readonly string[],
  fileNameCase: 'kebab-case' | 'camelCase',
) {
  return new Map(
    routers.map((router) => {
      const kebab = fileNameCase === 'kebab-case' ? toKebabCase(router) : ''
      return [router, kebab === '' ? router : kebab]
    }),
  )
}

function toKebabCase(name: string) {
  return name
    .replaceAll(/[^0-9A-Za-z]+/gu, '-')
    .replaceAll(/([a-z0-9])([A-Z])/gu, '$1-$2')
    .replaceAll(/([A-Z])([A-Z][a-z])/gu, '$1-$2')
    .replaceAll(/^-+|-+$/gu, '')
    .toLowerCase()
}

export function makeRouterTypes(appRouter: string) {
  return `import type {inferRouterInputs,inferRouterOutputs} from '@trpc/server'
import type {appRouter} from '${appRouter}'

export type RouterInputs=inferRouterInputs<typeof appRouter>
export type RouterOutputs=inferRouterOutputs<typeof appRouter>`
}

function makeInput(
  openapi: OpenAPI,
  parameters: readonly (Parameter | Reference)[],
  requestBody: RequestBody | Reference | undefined,
): Schema | undefined {
  const resolved = parameters.flatMap((p) => {
    const param = p.$ref ? openapi.components?.parameters?.[schemaRefToName(p.$ref)] : p
    return param && 'name' in param && (param.in === 'path' || param.in === 'query')
      ? [[`${param.in}:${param.name}`, param] as const]
      : []
  })
  // Operation-level parameters override path-level ones with the same location and name.
  const params = [...new Map(resolved).values()]
  const properties = Object.fromEntries(
    params.flatMap((p) => (p.schema ? [[p.name, p.schema]] : [])),
  )
  const required = params.filter((p) => p.in === 'path' || p.required === true).map((p) => p.name)
  const bodyObject =
    requestBody && '$ref' in requestBody && requestBody.$ref
      ? openapi.components?.requestBodies?.[schemaRefToName(requestBody.$ref)]
      : requestBody
  const body = bodyObject && 'content' in bodyObject ? jsonSchema(bodyObject.content) : undefined

  if (Object.keys(properties).length === 0) return body
  if (body === undefined) return { type: 'object', properties, required }
  const target = body.$ref ? openapi.components?.schemas?.[schemaRefToName(body.$ref)] : body
  if (target?.properties === undefined) {
    return { type: 'object', properties: { ...properties, body }, required: [...required, 'body'] }
  }
  // An object body is flattened next to the parameters; a parameter wins a clashing key.
  const isFree = (key: string) => !(key in properties)
  return {
    type: 'object',
    properties: {
      ...properties,
      ...Object.fromEntries(Object.entries(target.properties).filter(([key]) => isFree(key))),
    },
    required: [...required, ...(target.required ?? []).filter(isFree)],
  }
}

function makeOutput(openapi: OpenAPI, responses: Operation['responses']) {
  return Object.entries(responses ?? {})
    .filter(([status]) => /^2(?:\d\d|XX)$/u.test(status))
    .map(([, response]) =>
      jsonSchema(
        response.$ref
          ? openapi.components?.responses?.[schemaRefToName(response.$ref)]?.content
          : response.content,
      ),
    )
    .find((schema) => schema !== undefined)
}

/**
 * The schema of the JSON media type, if it has one. A document can say `schema: null` for a
 * media type without a schema, which the type does not show: that is no schema.
 */
function jsonSchema(content: RequestBody['content']): Schema | undefined {
  const media = Object.entries(content ?? {}).find(([type]) => /\bjson\b/u.test(type))?.[1]
  return media && 'schema' in media && isRecord(media.schema) ? media.schema : undefined
}

/** `users` for `/users/{id}`, `userProfiles` for `/user-profiles`, `root` for `/` or `/{id}`. */
function makeRouterName(path: string) {
  const segment = path.split('/').find(Boolean)
  if (segment === undefined || segment.startsWith('{')) return 'root'
  const [head = '', ...rest] = words(segment)
  const name = `${head}${rest.map(capitalize).join('')}`
  return /^\d/u.test(name) ? `_${name}` : name
}

function words(text: string) {
  return text.split(/[^A-Za-z0-9]+/u).filter(Boolean)
}

function capitalize(text: string) {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}
