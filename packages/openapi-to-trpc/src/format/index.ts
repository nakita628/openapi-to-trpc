import { Data, Effect } from 'effect'
import { format } from 'oxfmt'
import type { FormatConfig } from 'oxfmt'

/** oxfmt rejected the source it was handed. */
export class FormatError extends Data.TaggedError('FormatError')<{
  readonly message: string
}> {}

const defaultConfig = {
  printWidth: 100,
  singleQuote: true,
  semi: false,
}

/**
 * Formats generated TypeScript with oxfmt: the defaults of openapi-to-trpc, then `config`
 * over them.
 */
export function fmt(input: string, config: FormatConfig = {}): Effect.Effect<string, FormatError> {
  return Effect.gen(function* () {
    // `tryPromise`, not `promise`: oxfmt is a third-party formatter fed generated source,
    // so a rejection belongs in the error channel rather than as a defect.
    const { code, errors } = yield* Effect.tryPromise({
      try: () => format('<stdin>.ts', input, { ...defaultConfig, ...config }),
      catch: (cause) =>
        new FormatError({ message: cause instanceof Error ? cause.message : String(cause) }),
    })
    if (errors.length > 0) {
      return yield* new FormatError({ message: errors.map((error) => error.message).join('\n') })
    }
    return code
  })
}
