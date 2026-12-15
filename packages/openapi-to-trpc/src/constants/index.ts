/**
 * The sections of the OpenAPI Components Object, in hono-takibi's order: a bundled file declares
 * them so, and each is a field of `components` in the config.
 */
export const COMPONENT_NAMES = [
  'schemas',
  'responses',
  'parameters',
  'examples',
  'requestBodies',
  'headers',
  'securitySchemes',
  'links',
  'callbacks',
  'pathItems',
  'mediaTypes',
] as const

/** The extensions of an input document: OpenAPI as YAML or JSON, or a TypeSpec entry. */
export const INPUT_EXTENSIONS = ['.yaml', '.yml', '.json', '.tsp'] as const

/** Config file picked up from the working directory when neither `<input>` nor `--config` is given. */
export const DEFAULT_CONFIG_FILE = 'openapi-to-trpc.config.ts'

/**
 * The methods of a Path Item Object that hold an operation, in the order a router lists its
 * procedures. The generator walks them, and writes the method above a procedure, in upper case,
 * as the comment the merge reads the operation of a procedure from.
 */
export const HTTP_METHODS = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
] as const
