export type Library = 'zod' | 'valibot' | 'arktype' | 'effect'

/**
 * What a tRPC host needs on top of oas-truth's adapter, per validator library.
 *
 * - `uses`: whether a code body needs the library import. arktype cycles are
 *   only `scope({...})`, so that form has to match as well as `type(`.
 * - `standard`: wraps a validator into something tRPC accepts (a Standard Schema).
 * - `optional`: wraps a validator into one that takes `undefined` too, for an input a call may
 *   leave out as a whole: an optional request body that is all the input of a procedure. JSON
 *   Schema has no value for a missing input, so the adapter leaves it to the host.
 */
export const LIBRARIES: {
  readonly [Name in Library]: {
    readonly uses: RegExp
    readonly standard: (expr: string) => string
    readonly optional: (expr: string) => string
  }
} = {
  zod: {
    uses: /\bz\./u,
    standard: (expr) => expr,
    optional: (expr) => `z.optional(${expr})`,
  },
  valibot: {
    uses: /\bv\./u,
    standard: (expr) => expr,
    optional: (expr) => `v.optional(${expr})`,
  },
  arktype: {
    uses: /\b(?:type|scope)\(/u,
    standard: (expr) => expr,
    optional: (expr) => `${expr}.or('undefined')`,
  },
  effect: {
    uses: /\bSchema\./u,
    standard: (expr) => `Schema.toStandardSchemaV1(${expr})`,
    optional: (expr) => `Schema.UndefinedOr(${expr})`,
  },
}
