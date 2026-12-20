import {
  isRecord,
  resolveParameter,
  resolveRequestBody,
  resolveResponse,
  schemaRefToName,
} from 'oas-truth'
import type {
  OpenAPI,
  Operation,
  Parameter,
  PathItem,
  Reference,
  RequestBody,
  Schema,
} from 'oas-truth'

import { HTTP_METHODS } from '../constants/index.js'
import { capitalize, toKebabCase, uniqueNames, words } from '../utils/index.js'
import type { Context } from './components.js'
import { LIBRARIES } from './library.js'

/**
 * A procedure of a router: the key it is under, its property (`name: t.procedure…`, under the
 * comment that names its operation) and whether its name is one that operations share, so that
 * which of them has it depends on their order in the document.
 */
export type Procedure = {
  readonly name: string
  readonly code: string
  readonly shared: boolean
}

/**
 * tRPC procedures grouped by router name (the first path segment), in document order. GET becomes
 * a query, every other method a mutation; path/query parameters and the JSON body are merged into
 * one input object, and the first 2xx JSON response becomes the output. A procedure is named after
 * its method and the words of its path; two operations of a router that spell the same name
 * (`/groups/{id}/epics` and `/groups/{id}/-/epics`, `/users/{id}` and `/users/id`) keep it for
 * the first in document order and number the others (`getGroupsIdEpics2`).
 *
 * The name of a procedure can therefore change with the document around it, so each one says
 * which operation it is in a comment above it: the method and the path as the document spells
 * them, which is what `mergeRouter` matches a procedure of the file with.
 */
export function makeProcedures(
  openapi: OpenAPI,
  context: Context,
): ReadonlyMap<string, readonly Procedure[]> {
  const paths = openapi.paths ?? {}
  const procedures = Object.keys(paths)
    .filter(isPath)
    .flatMap((path) => {
      const declared = paths[path]
      if (declared === undefined) return []
      const item = resolvePathItem(openapi, path, declared)
      return HTTP_METHODS.flatMap((method) => {
        const operation = item[method]
        if (operation === undefined) return []
        const label = `${method.toUpperCase()} ${path}`
        const input = makeInput(
          openapi,
          label,
          [...(item.parameters ?? []), ...(operation.parameters ?? [])],
          operation.requestBody,
        )
        const output = makeOutput(openapi, label, operation.responses)
        const refused = [input, output]
          .map((schema) => findRefusedKey(openapi, schema))
          .find(Boolean)
        if (refused !== undefined) {
          throw new Error(
            `${label}: the property ${JSON.stringify(refused)} cannot be sent. superjson, the transformer of the generated appRouter and client, refuses the keys "__proto__", "constructor" and "prototype": rename the property.`,
          )
        }
        return [
          {
            router: makeRouterName(path),
            name: `${method}${words(path).map(capitalize).join('')}`,
            operation: label,
            chain: makeChain(context, method, input, output),
          },
        ]
      })
    })
  return new Map(
    Array.from(
      Map.groupBy(procedures, (p) => p.router),
      ([router, list]) => [router, nameProcedures(list)],
    ),
  )
}

/**
 * What follows `t.procedure`: the validators of the input and the output, and the resolver, a
 * query for GET and a mutation for every other method, as the stub that is yet to be written.
 */
function makeChain(
  context: Context,
  method: (typeof HTTP_METHODS)[number],
  input: Schema | undefined,
  output: Schema | undefined,
) {
  const validator = (schema: Schema) =>
    LIBRARIES[context.library].standard(context.adapter.toExpression(schema))
  return [
    input === undefined ? '' : `.input(${validator(input)})`,
    output === undefined ? '' : `.output(${validator(output)})`,
    `.${method === 'get' ? 'query' : 'mutation'}(()=>{throw new TRPCError({code:'NOT_IMPLEMENTED'})})`,
  ].join('')
}

/**
 * The procedures of one router under their names, a name that is taken numbered. A name is
 * shared when more than one operation spells it, or when the numbering of another took it.
 */
function nameProcedures(
  list: readonly { readonly name: string; readonly operation: string; readonly chain: string }[],
): readonly Procedure[] {
  const names = uniqueNames(list.map((p) => p.name))
  return list.map((p, index) => {
    const name = names[index] ?? p.name
    // The comment is one line, its path one word, and nothing in the path ends it.
    const operation = p.operation
      .replaceAll('*/', String.raw`*\/`)
      .replaceAll(/(?<=\/.*)\s/gu, (space) => encodeURIComponent(space))
    return {
      name,
      code: `/** ${operation} */\n${name}:t.procedure${p.chain}`,
      shared: name !== p.name || list.filter((other) => other.name === p.name).length > 1,
    }
  })
}

/**
 * The path item of `path`, a `$ref` to one of `components.pathItems` followed. What the path
 * item says beside its `$ref` is laid over what it refers to. A reference that leads nowhere,
 * out of `components.pathItems` or back to itself fails generation: read as a path item without
 * operations, the procedures of the path would look as if they had left the document, and the
 * merge would remove their resolvers.
 */
function resolvePathItem(
  openapi: OpenAPI,
  path: string,
  item: PathItem,
  seen: readonly string[] = [],
): PathItem {
  const { $ref: ref, ...own } = item
  if (typeof ref !== 'string') return item
  const target = ref.startsWith('#/components/pathItems/')
    ? openapi.components?.pathItems?.[schemaRefToName(ref)]
    : undefined
  if (seen.includes(ref) || !isRecord(target)) {
    throw new Error(
      `${path}: the path item $ref ${JSON.stringify(ref)} cannot be resolved. A path item refers to one under components.pathItems of the same document: #/components/pathItems/<name>.`,
    )
  }
  return { ...resolvePathItem(openapi, path, target, [...seen, ref]), ...own }
}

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
  const { properties } = schema
  // The keys superjson refuses to serialize, in an input or an output, at any depth.
  const own = isRecord(properties)
    ? Object.keys(properties).find((key) => ['__proto__', 'constructor', 'prototype'].includes(key))
    : undefined
  return own ?? findRefusedKey(openapi, Object.values(schema), seen)
}

/** A key of `paths` that holds a path item: the others are specification extensions (`x-...`). */
function isPath(key: string): key is `/${string}` {
  return key.startsWith('/')
}

/**
 * The body of a router file: `t`, and the router `router` of its procedures, each on a line of
 * its own: a comment that follows a comma on its line is taken for the entry before it.
 */
export function makeRouter(router: string, procedures: readonly Procedure[]): string {
  return `const t=initTRPC.create()\n\nexport const ${router}Router=t.router({\n${procedures.map((procedure) => procedure.code).join(',\n')}})`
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
export function makeAppRouter(routers: readonly RouterFile[]): string {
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
): ReadonlyMap<string, string> {
  return new Map(
    routers.map((router) => {
      const kebab = fileNameCase === 'kebab-case' ? toKebabCase(router) : ''
      return [router, kebab === '' ? router : kebab]
    }),
  )
}

/**
 * The types module: what each procedure of the `appRouter` takes and answers, inferred from
 * the router type imported from `appRouter`.
 */
export function makeRouterTypes(appRouter: string): string {
  return `import type {inferRouterInputs,inferRouterOutputs} from '@trpc/server'
import type {appRouter} from '${appRouter}'

export type RouterInputs=inferRouterInputs<typeof appRouter>
export type RouterOutputs=inferRouterOutputs<typeof appRouter>`
}

/**
 * The path and query parameters of an operation, each `$ref` followed to the Parameter Object
 * it names, through an alias in `components.parameters` too. An operation-level parameter
 * overrides a path-level one with the same location and name. A reference that cannot be
 * followed fails generation: read as no parameter, it would leave the input unchecked.
 */
function resolveParameters(
  openapi: OpenAPI,
  operation: string,
  parameters: readonly (Parameter | Reference)[],
) {
  const resolved = parameters.flatMap((p) => {
    const param = resolveParameter(p, openapi)
    if (!param.ok) {
      throw new Error(
        `${operation}: a parameter cannot be resolved (${param.error}). A parameter is a Parameter Object, or a $ref to one in the same document.`,
      )
    }
    const { value } = param
    return value.in === 'path' || value.in === 'query'
      ? [[`${value.in}:${value.name}`, value] as const]
      : []
  })
  return [...new Map(resolved).values()]
}

/**
 * The schema of the JSON request body of an operation, its `$ref` followed to the Request Body
 * Object it names. A reference that cannot be followed fails generation, as for a parameter.
 */
function bodySchema(openapi: OpenAPI, operation: string, requestBody: RequestBody | Reference) {
  const body = resolveRequestBody(requestBody, openapi)
  if (!body.ok) {
    throw new Error(
      `${operation}: the request body cannot be resolved (${body.error}). A request body is a Request Body Object, or a $ref to one in the same document.`,
    )
  }
  return jsonSchema(body.value.content)
}

/**
 * The parameters and the body as one object. An object body is flattened next to the
 * parameters, where a parameter wins a clashing key; any other body is the `body` key.
 */
function mergeBody(
  openapi: OpenAPI,
  properties: { readonly [name: string]: Schema },
  required: readonly string[],
  body: Schema,
): Schema {
  const target =
    typeof body.$ref === 'string' ? openapi.components?.schemas?.[schemaRefToName(body.$ref)] : body
  if (target?.properties === undefined) {
    return { type: 'object', properties: { ...properties, body }, required: [...required, 'body'] }
  }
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

/**
 * The schema a path or query parameter is checked against: its own, or the schema of its
 * `content` (a map of one media type) when that media type is JSON, as the value it describes
 * is what a procedure takes. Any other media type describes a text the input of a procedure
 * never holds, so a parameter given by one fails generation rather than go unchecked.
 */
function parameterSchema(operation: string, param: Parameter): Schema | undefined {
  if (isRecord(param.schema)) return param.schema
  const mediaTypes = Object.keys(param.content ?? {})
  if (mediaTypes.length > 0 && !mediaTypes.some(isJsonMediaType)) {
    throw new Error(
      `${operation}: the ${param.in} parameter ${JSON.stringify(param.name)} is given by ${mediaTypes.map((mediaType) => JSON.stringify(mediaType)).join(', ')} content, which a procedure cannot take: its input is JSON. Give the parameter a schema, or JSON content.`,
    )
  }
  return jsonSchema(param.content)
}

/** One input object for a procedure: its path and query parameters, and its JSON body. */
function makeInput(
  openapi: OpenAPI,
  operation: string,
  parameters: readonly (Parameter | Reference)[],
  requestBody: RequestBody | Reference | undefined,
): Schema | undefined {
  // Each parameter's property and its required flag are read together, from one list.
  const params = resolveParameters(openapi, operation, parameters).map((param) => ({
    name: param.name,
    schema: parameterSchema(operation, param),
    required: param.in === 'path' || param.required === true,
  }))
  const properties = Object.fromEntries(
    params.flatMap((p) => (p.schema === undefined ? [] : [[p.name, p.schema]])),
  )
  const required = params.filter((p) => p.required).map((p) => p.name)
  const body = requestBody === undefined ? undefined : bodySchema(openapi, operation, requestBody)
  if (Object.keys(properties).length === 0) return body
  if (body === undefined) return { type: 'object', properties, required }
  return mergeBody(openapi, properties, required, body)
}

/**
 * The output of a procedure: the schema of the first `2xx` JSON response, each response's
 * `$ref` followed to the Response Object it names. A reference that cannot be followed fails
 * generation: read as no output, the merge would remove the `.output()` of the procedure.
 */
function makeOutput(openapi: OpenAPI, operation: string, responses: Operation['responses']) {
  return Object.entries(responses ?? {})
    .filter(([status]) => /^2(?:\d\d|XX)$/u.test(status))
    .map(([status, response]) => {
      const resolved = resolveResponse(response, openapi)
      if (!resolved.ok) {
        throw new Error(
          `${operation}: the ${status} response cannot be resolved (${resolved.error}). A response is a Response Object, or a $ref to one in the same document.`,
        )
      }
      return jsonSchema(resolved.value.content)
    })
    .find((schema) => schema !== undefined)
}

/**
 * The schema of the first JSON media type of `content`, if it has one. A document can say
 * `schema: null` for a media type without a schema, which the type does not show: that is no
 * schema.
 */
function jsonSchema(content: RequestBody['content']): Schema | undefined {
  const media = Object.entries(content ?? {}).find(([type]) => isJsonMediaType(type))?.[1]
  return media !== undefined && 'schema' in media && isRecord(media.schema)
    ? media.schema
    : undefined
}

/**
 * Whether a media type holds a JSON document: `application/json` or a `+json` subtype
 * (`application/problem+json`). A media type is compared as RFC 9110 says, by its type and
 * subtype in any case, without its parameters: `application/JSON; charset=utf-8` is JSON, and
 * `text/plain; profile=json` is not.
 */
function isJsonMediaType(mediaType: string): boolean {
  const essence = mediaType
    .replace(/;[\s\S]*$/u, '')
    .trim()
    .toLowerCase()
  return /^[^/]+\/(?:[^/]+\+)?json$/u.test(essence)
}

/** `users` for `/users/{id}`, `userProfiles` for `/user-profiles`, `root` for `/` or `/{id}`. */
function makeRouterName(path: string) {
  const segment = path.split('/').find(Boolean)
  if (segment === undefined || segment.startsWith('{')) return 'root'
  const [head = '', ...rest] = words(segment)
  const name = `${head}${rest.map(capitalize).join('')}`
  return /^\d/u.test(name) ? `_${name}` : name
}
