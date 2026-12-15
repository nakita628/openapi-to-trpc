import { Data, Effect } from 'effect'
import { parseOpenAPI as parseDocument } from 'oas-truth'
import type { OpenAPI } from 'oas-truth'

/** The document could not be read, compiled or parsed into an OpenAPI object. */
export class OpenAPIError extends Data.TaggedError('OpenAPIError')<{
  readonly message: string
}> {}

/**
 * Parses an OpenAPI (`.yaml` / `.yml` / `.json`) or TypeSpec (`.tsp`) document, or the
 * http(s) URL of one, through oas-truth, which checks the value itself. oas-truth answers
 * with a result; `tryPromise` is the belt for an unexpected throw, and a failed result
 * becomes `OpenAPIError`.
 */
export function parseOpenAPI(
  input:
    | `${string}.yaml`
    | `${string}.yml`
    | `${string}.json`
    | `${string}.tsp`
    | `http://${string}`
    | `https://${string}`,
): Effect.Effect<OpenAPI, OpenAPIError> {
  return Effect.gen(function* () {
    const result = yield* Effect.tryPromise({
      try: () => parseDocument(input),
      catch: (cause) =>
        new OpenAPIError({ message: cause instanceof Error ? cause.message : String(cause) }),
    })
    if (!result.ok) return yield* new OpenAPIError({ message: result.error })
    return result.value
  })
}
