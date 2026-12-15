import { Context } from 'effect'
import type { FormatConfig } from 'oxfmt'

/**
 * How the files of a run are written: the `format` block of the config. One value is
 * provided for a run and read where a file is written; with none provided, a file is
 * formatted with the defaults.
 *
 * A `Reference` rather than module state: two runs in one process cannot leak options
 * into each other.
 */
export const WriteOptions = Context.Reference<{
  readonly format?: FormatConfig
}>('openapi-to-trpc/WriteOptions', { defaultValue: () => ({}) })
