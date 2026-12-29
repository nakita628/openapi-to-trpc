import { isDeepStrictEqual } from 'node:util'

import { isRecord, resolveParameter, resolveRequestBody, schemaRefToName } from 'oas-truth'
import type { OpenAPI, Parameter, Reference, RequestBody, Schema } from 'oas-truth'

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
 * The schema of the JSON request body of an operation and whether the body is required, its
 * `$ref` followed to the Request Body Object it names. A body is optional unless that object says
 * `required: true`, as OpenAPI defaults it. A reference that cannot be followed fails generation,
 * as for a parameter. The schema is the one every JSON media type with a schema declares, in any
 * order: a JSON media type without one describes nothing a validator could check, so it leaves
 * the others to say what the body is. JSON media types with different schemas fail generation:
 * a procedure takes one input, which one validator checks.
 */
function bodySchema(openapi: OpenAPI, operation: string, requestBody: RequestBody | Reference) {
  const body = resolveRequestBody(requestBody, openapi)
  if (!body.ok) {
    throw new Error(
      `${operation}: the request body cannot be resolved (${body.error}). A request body is a Request Body Object, or a $ref to one in the same document.`,
    )
  }
  const schema = contentSchema(openapi, operation, body.value.content, {
    name: 'the request body',
    checks: 'input',
    read: bodyMediaSchema,
  })
  return schema === undefined ? undefined : { schema, required: body.value.required === true }
}

/**
 * What a schema says that no validator checks: the annotations of JSON Schema and OpenAPI. A
 * flattened input leaves them out, as it does the specification extensions (`x-...`).
 */
const ANNOTATIONS: ReadonlySet<string> = new Set([
  '$comment',
  'default',
  'deprecated',
  'description',
  'example',
  'examples',
  'externalDocs',
  'readOnly',
  'title',
  'writeOnly',
  'xml',
])

/**
 * The keywords of an object body a flattened input keeps. Each says what the object takes of the
 * properties it declares (`required`, `additionalProperties`, `unevaluatedProperties`), or
 * composes it with subschemas (`allOf`, `anyOf`, `oneOf`, and the `discriminator` of one) that
 * are held to read none of the parameters, so the parameters added beside the properties change
 * nothing the body accepts.
 */
const FLATTENED_KEYWORDS: ReadonlySet<string> = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
  'unevaluatedProperties',
  'allOf',
  'anyOf',
  'oneOf',
  'discriminator',
])

/**
 * The keywords a subschema of a flattened body may have. None of them says anything of a key it
 * does not name, as `additionalProperties`, `minProperties` or `not` would of the parameters.
 */
const SUBSCHEMA_KEYWORDS: ReadonlySet<string> = new Set([
  '$ref',
  'type',
  'properties',
  'required',
  'allOf',
  'anyOf',
  'oneOf',
  'discriminator',
])

/** Whether a keyword of a schema is one no validator checks: an annotation, or an extension. */
function isAnnotation(keyword: string): boolean {
  return ANNOTATIONS.has(keyword) || keyword.startsWith('x-')
}

/**
 * The schema `schema` stands for: itself, or the component of `components.schemas` its `$ref`
 * names, followed through further references. `undefined` for a reference to anything else, one
 * that leads back to itself, or one beside which the schema says more than annotations.
 */
function dereference(
  openapi: OpenAPI,
  schema: Schema,
  seen: readonly string[] = [],
): Schema | undefined {
  const { $ref: ref, ...own } = schema
  if (typeof ref !== 'string') return schema
  const target = ref.startsWith('#/components/schemas/')
    ? openapi.components?.schemas?.[schemaRefToName(ref)]
    : undefined
  if (seen.includes(ref) || !isRecord(target) || !Object.keys(own).every(isAnnotation)) {
    return undefined
  }
  return dereference(openapi, target, [...seen, ref])
}

/** Whether every subschema of a composition keyword (`allOf`, `anyOf`, `oneOf`) reads none of `names`. */
function areParameterBlind(
  openapi: OpenAPI,
  members: unknown,
  names: readonly string[],
  seen: readonly string[],
): boolean {
  return (
    members === undefined ||
    (Array.isArray(members) &&
      members.every((member) => isParameterBlind(openapi, member, names, seen)))
  )
}

/**
 * The keys a schema names: those of its `properties` and its `required`, and the property its
 * `discriminator` reads, which the members it chooses between are held to whether they name it or
 * not.
 */
function namedKeys(schema: { readonly [keyword: string]: unknown }): readonly unknown[] {
  const { properties, required, discriminator } = schema
  return [
    ...(isRecord(properties) ? Object.keys(properties) : []),
    ...(Array.isArray(required) ? required.filter((key: unknown) => typeof key === 'string') : []),
    ...(isRecord(discriminator) ? [discriminator.propertyName] : []),
  ]
}

/**
 * Whether a subschema of a flattened body reads none of the parameters `names`: it names none of
 * them (`namedKeys`), and has no keyword that says something of a key it does not name, through
 * its own subschemas and the components it refers to.
 */
function isParameterBlind(
  openapi: OpenAPI,
  schema: unknown,
  names: readonly string[],
  seen: readonly string[],
): boolean {
  if (!isRecord(schema)) return false
  const keywords = Object.keys(schema)
  if (!keywords.every((keyword) => SUBSCHEMA_KEYWORDS.has(keyword) || isAnnotation(keyword))) {
    return false
  }
  const { $ref: ref, allOf, anyOf, oneOf } = schema
  if (typeof ref === 'string') {
    const target = ref.startsWith('#/components/schemas/')
      ? openapi.components?.schemas?.[schemaRefToName(ref)]
      : undefined
    if (seen.includes(ref) || !isParameterBlind(openapi, target, names, [...seen, ref])) {
      return false
    }
  }
  const named = namedKeys(schema)
  return (
    names.every((name) => !named.includes(name)) &&
    [allOf, anyOf, oneOf].every((members) => areParameterBlind(openapi, members, names, seen))
  )
}

/** The schema of a JSON request body, and whether the Request Body Object requires it. */
type RequestBodySchema = { readonly schema: Schema; readonly required: boolean }

/**
 * The input of a procedure, whether a call may leave it out, and the keys of it the Parameter
 * and Request Body Objects require: their own flags say so, so a request requires them whatever
 * the schemas of their values say (`readOnly`).
 */
export type Input = {
  readonly schema: Schema
  readonly optional: boolean
  readonly required: readonly string[]
}

/** The path and query parameters of an operation as one object, before its body is merged in. */
type ParameterObject = {
  readonly properties: { readonly [name: string]: Schema }
  readonly required: readonly string[]
}

/**
 * Whether an object body can be flattened next to the parameters `names` without changing what
 * it accepts: it is no other type than an object (a nullable body cannot hold the parameters),
 * each keyword a validator checks is one `FLATTENED_KEYWORDS` keeps, its discriminator reads no
 * parameter, and each subschema it is composed with reads none of them.
 */
function canFlatten(openapi: OpenAPI, target: Schema, names: readonly string[]): boolean {
  const { type, allOf, anyOf, oneOf, discriminator } = target
  return (
    (type === undefined || type === 'object') &&
    !names.some((name) => name === discriminator?.propertyName) &&
    Object.keys(target).every(
      (keyword) => FLATTENED_KEYWORDS.has(keyword) || isAnnotation(keyword),
    ) &&
    [allOf, anyOf, oneOf].every((members) => areParameterBlind(openapi, members, names, []))
  )
}

/**
 * The parameters and an object body flattened into one object: the parameters, then the
 * properties of the body, where a parameter wins a clashing key, with every other keyword of the
 * body a validator checks kept as it is. `undefined` for a body that is no object with properties,
 * that says something of the object the parameters beside its properties would change
 * (`canFlatten`), or that is optional and would refuse a call without it.
 */
function flattenBody(
  openapi: OpenAPI,
  params: ParameterObject,
  { schema: body, required }: RequestBodySchema,
): Schema | undefined {
  const target = dereference(openapi, body)
  const names = [...Object.keys(params.properties), ...params.required]
  if (target === undefined || !isRecord(target.properties) || !canFlatten(openapi, target, names)) {
    return undefined
  }
  const isFree = (key: string) => !Object.hasOwn(params.properties, key)
  // A call leaves an optional body out as a whole, so the input takes the parameters alone. A
  // field the body requires would refuse that call once flattened, and so could a subschema it is
  // composed with: such a body goes under `body`.
  if (
    !required &&
    ((target.required ?? []).some(isFree) ||
      ['allOf', 'anyOf', 'oneOf', 'discriminator'].some((keyword) =>
        Object.hasOwn(target, keyword),
      ))
  ) {
    return undefined
  }
  // What else the body says that a validator checks, as it says it: the annotations are left out.
  const kept = Object.fromEntries(
    Object.entries(target).filter(
      ([keyword]) =>
        !isAnnotation(keyword) && !['type', 'properties', 'required'].includes(keyword),
    ),
  )
  return {
    type: 'object',
    properties: {
      ...params.properties,
      ...Object.fromEntries(Object.entries(target.properties).filter(([key]) => isFree(key))),
    },
    required: [...params.required, ...(target.required ?? []).filter(isFree)],
    ...kept,
  }
}

/**
 * The parameters and the body as one object. An object body is flattened next to the parameters
 * when that changes nothing it accepts (`flattenBody`); any other body is the `body` key, which a
 * parameter then may not be: one of the two values would be lost. The `body` key is required only
 * when the request body is.
 */
function mergeBody(
  openapi: OpenAPI,
  operation: string,
  params: ParameterObject,
  requestBody: RequestBodySchema,
): Input {
  const flattened = flattenBody(openapi, params, requestBody)
  if (flattened !== undefined) {
    return { schema: flattened, optional: false, required: params.required }
  }
  const { schema: body, required } = requestBody
  if (Object.hasOwn(params.properties, 'body') || params.required.includes('body')) {
    throw new Error(
      `${operation}: the parameter "body" and the request body would both be the key "body" of the input, where a body that is not flattened next to the parameters goes. Rename the parameter in the document.`,
    )
  }
  const keys = required ? [...params.required, 'body'] : params.required
  return {
    schema: { type: 'object', properties: { ...params.properties, body }, required: keys },
    optional: false,
    required: keys,
  }
}

/**
 * The schema a path or query parameter is checked against: its own, or the schema of its
 * `content` (a map of one media type) when that media type is JSON, as the value it describes
 * is what a procedure takes. Any other media type describes a text the input of a procedure
 * never holds, so a parameter given by one fails generation rather than go unchecked. A schema
 * that is a boolean (OpenAPI 3.1) is written as the object that says the same, which a property
 * of the input object can be: `true` takes any value, as `{}` does, and `false` none, as
 * `{ not: {} }` does.
 */
function parameterSchema(operation: string, param: Parameter): Schema | undefined {
  if (typeof param.schema === 'boolean') return param.schema ? {} : { not: {} }
  if (isRecord(param.schema)) return param.schema
  const mediaTypes = Object.keys(param.content ?? {})
  if (mediaTypes.length > 0 && !mediaTypes.some(isJsonMediaType)) {
    throw new Error(
      `${operation}: the ${param.in} parameter ${JSON.stringify(param.name)} is given by ${mediaTypes.map((mediaType) => JSON.stringify(mediaType)).join(', ')} content, which a procedure cannot take: its input is JSON. Give the parameter a schema, or JSON content.`,
    )
  }
  // The schema of the first JSON media type of the content, if it has one.
  return mediaSchema(
    Object.entries(param.content ?? {}).find(([type]) => isJsonMediaType(type))?.[1],
  )
}

/**
 * One input for a procedure: its path and query parameters, and its JSON body. An optional body
 * that is all the input leaves it optional: a call may leave it out.
 */
export function makeInput(
  openapi: OpenAPI,
  operation: string,
  parameters: readonly (Parameter | Reference)[],
  requestBody: RequestBody | Reference | undefined,
): Input | undefined {
  // Each parameter's property and its required flag are read together, from one list.
  const params = resolveParameters(openapi, operation, parameters).map((param) => ({
    name: param.name,
    schema: parameterSchema(operation, param),
    required: param.in === 'path' || param.required === true,
  }))
  // The input holds each parameter under its name, so a path and a query parameter of one name
  // would be one key, and one of the two values would be lost.
  const clash = params.find((param) => params.find((other) => other.name === param.name) !== param)
  if (clash !== undefined) {
    throw new Error(
      `${operation}: the path parameter and the query parameter ${JSON.stringify(clash.name)} would both be the key ${JSON.stringify(clash.name)} of the input, which holds every parameter under its name. Rename one of them in the document.`,
    )
  }
  const properties = Object.fromEntries(
    params.flatMap((p) => (p.schema === undefined ? [] : [[p.name, p.schema]])),
  )
  const required = params.filter((p) => p.required).map((p) => p.name)
  const body = requestBody === undefined ? undefined : bodySchema(openapi, operation, requestBody)
  if (Object.keys(properties).length === 0) {
    return body === undefined
      ? undefined
      : { schema: body.schema, optional: !body.required, required: [] }
  }
  if (body === undefined) {
    return { schema: { type: 'object', properties, required }, optional: false, required }
  }
  return mergeBody(openapi, operation, { properties, required }, body)
}

/**
 * The schema the JSON media types of `content` declare, whatever their order: the media types
 * without a schema are left out, and the schemas of the rest must be the same, because a
 * procedure checks its input, or its output, with one validator. `subject.read` takes the schema
 * off a media type, and `subject.name` names the content in the message a conflict fails with
 * (`the request body`, `the 200 response`).
 */
export function contentSchema(
  openapi: OpenAPI,
  operation: string,
  content: RequestBody['content'],
  subject: {
    readonly name: string
    readonly checks: 'input' | 'output'
    readonly read: (media: unknown) => Schema | undefined
  },
): Schema | undefined {
  const schemas = Object.entries(content ?? {}).flatMap(([mediaType, media]) => {
    const schema = isJsonMediaType(mediaType)
      ? subject.read(followMediaType(openapi, media))
      : undefined
    return schema === undefined ? [] : [[mediaType, schema] as const]
  })
  const [first, ...rest] = schemas
  const checked = first === undefined ? undefined : checkedSchema(openapi, first[1])
  const other = rest.find(
    ([, schema]) => !isDeepStrictEqual(checkedSchema(openapi, schema), checked),
  )
  if (first !== undefined && other !== undefined) {
    throw new Error(
      `${operation}: ${subject.name} has different schemas for ${JSON.stringify(first[0])} and ${JSON.stringify(other[0])}, which one ${subject.checks} cannot take: a procedure checks its ${subject.checks} with one validator. Give the JSON media types of ${subject.name} the same schema, or keep one of them.`,
    )
  }
  return first?.[1]
}

const IGNORED_ANNOTATIONS: ReadonlySet<string> = new Set([
  '$comment',
  'deprecated',
  'description',
  'example',
  'examples',
  'externalDocs',
  'title',
  'xml',
])

/** The keywords whose value is a map of schemas, under names that are not keywords. */
const SCHEMA_MAP_KEYWORDS: ReadonlySet<string> = new Set([
  '$defs',
  'definitions',
  'dependentSchemas',
  'patternProperties',
  'properties',
])

/** The keywords whose value is a schema, or an array of schemas. */
const SCHEMA_KEYWORDS: ReadonlySet<string> = new Set([
  'additionalItems',
  'additionalProperties',
  'allOf',
  'anyOf',
  'contains',
  'else',
  'if',
  'items',
  'not',
  'oneOf',
  'prefixItems',
  'propertyNames',
  'then',
  'unevaluatedItems',
  'unevaluatedProperties',
])

/**
 * What a validator written from `schema` checks, as a value two schemas can be compared by. Every
 * `$ref` inside the document is replaced by what it names, at any depth, when nothing but
 * annotations stands beside it: swagger-parser's `bundle` writes an object a document uses twice
 * at the first place it meets it and points the second use at that place
 * (`#/paths/~1items/post/requestBody/content/application~1json/schema`), so two media types that
 * share a schema file differ only by this. A `$ref` with other keywords beside it, one that names
 * nothing and one that leads back to itself are kept as they are written. The annotations that
 * change no validator (`description`, `title`, `examples`, `x-...`) are left out, and the
 * keywords whose order means nothing (`required`, `enum`, `type`) are sorted.
 */
function checkedSchema(openapi: OpenAPI, schema: unknown, seen: readonly string[] = []): unknown {
  if (Array.isArray(schema)) return schema.map((member) => checkedSchema(openapi, member, seen))
  if (!isRecord(schema)) return schema
  const { $ref: ref, ...own } = schema
  if (typeof ref === 'string' && Object.keys(own).every(isIgnored) && !seen.includes(ref)) {
    const target = pointerTarget(openapi, ref)
    if (target !== undefined) return checkedSchema(openapi, target, [...seen, ref])
  }
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([keyword]) => !isIgnored(keyword))
      .map(([keyword, value]) => [keyword, checkedKeyword(openapi, keyword, value, seen)]),
  )
}

/** A keyword of a schema, as `checkedSchema` compares it. */
function checkedKeyword(
  openapi: OpenAPI,
  keyword: string,
  value: unknown,
  seen: readonly string[],
): unknown {
  // The keywords whose array is a set: the order of its members changes nothing.
  if (['enum', 'required', 'type'].includes(keyword) && Array.isArray(value)) {
    return value.map((member) => JSON.stringify(member)).toSorted()
  }
  if (SCHEMA_MAP_KEYWORDS.has(keyword) && isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, member]) => [name, checkedSchema(openapi, member, seen)]),
    )
  }
  return SCHEMA_KEYWORDS.has(keyword) ? checkedSchema(openapi, value, seen) : value
}

/** The annotations no validator reads: what a schema says beside them is all it checks. */
function isIgnored(keyword: string): boolean {
  return IGNORED_ANNOTATIONS.has(keyword) || keyword.startsWith('x-')
}

/** A token of a JSON Pointer in a URI fragment, `%` escapes and then `~1` and `~0` decoded. */
function decodePointerToken(token: string): string {
  let decoded = token
  try {
    decoded = decodeURIComponent(token)
  } catch {
    // A `%` that starts no escape is the character itself.
  }
  return decoded.replaceAll('~1', '/').replaceAll('~0', '~')
}

/** What a `$ref` names inside `openapi` (`#/...`, a JSON Pointer), or `undefined`. */
function pointerTarget(openapi: OpenAPI, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined
  return ref
    .slice(2)
    .split('/')
    .map((token) => decodePointerToken(token))
    .reduce<unknown>(
      (value, token) =>
        isRecord(value) || Array.isArray(value)
          ? Object.entries(value).find(([key]) => key === token)?.[1]
          : undefined,
      openapi,
    )
}

/**
 * The Media Type Object `media` stands for: itself, or what its `$ref` names inside the document
 * (`#/components/mediaTypes/...` in OpenAPI 3.2, or the place swagger-parser's `bundle` first put
 * a media type the document uses twice), followed through further references.
 */
function followMediaType(openapi: OpenAPI, media: unknown): unknown {
  const seen: string[] = []
  let current = media
  while (isRecord(current) && typeof current.$ref === 'string' && !seen.includes(current.$ref)) {
    seen.push(current.$ref)
    current = pointerTarget(openapi, current.$ref)
  }
  return current
}

/**
 * The schema of a media type of a request body, as `mediaSchema` reads it, and a schema that is
 * a boolean (OpenAPI 3.1) as the object that says the same: `true` takes any value, as `{}` does,
 * and `false` none, as `{ not: {} }` does.
 */
function bodyMediaSchema(media: unknown): Schema | undefined {
  if (isRecord(media) && typeof media.schema === 'boolean') {
    return media.schema ? {} : { not: {} }
  }
  return mediaSchema(media)
}

/**
 * The schema of a media type, if it has one. A document can say `schema: null` for a media type
 * without a schema, or leave the media type itself empty (`null`), which the type does not show:
 * that is no schema.
 */
export function mediaSchema(media: unknown): Schema | undefined {
  return isRecord(media) && isRecord(media.schema) ? media.schema : undefined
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
