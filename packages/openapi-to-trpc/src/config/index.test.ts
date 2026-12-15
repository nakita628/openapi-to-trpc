import fs from 'node:fs'

import { Effect } from 'effect'
import { describe, expect, it } from 'vite-plus/test'

import { defineConfig, parseConfig } from './index.js'

describe('parseConfig', () => {
  it.each([
    [undefined, '/'],
    ['/trpc', '/trpc'],
    [{ env: 'VITE_API_URL' }, { env: 'VITE_API_URL', source: 'import.meta.env' }],
    [
      { env: 'API_URL', import: '@/env' },
      { env: 'API_URL', import: '@/env', name: 'env' },
    ],
  ])('reads client.baseUrl %j as %j', (baseUrl, decoded) => {
    const client = { output: 'src/client.ts', ...(baseUrl === undefined ? {} : { baseUrl }) }
    expect(Effect.runSync(parseConfig({ input: 'openapi.yaml', client })).client).toStrictEqual({
      output: 'src/client.ts',
      baseUrl: decoded,
    })
  })

  it.each(['https://api.test/v1-json', 'http://localhost:3000/openapi', 'https://api.test/a.yml'])(
    'takes the URL %s as the input',
    (input) => {
      expect(Effect.runSync(parseConfig({ input })).input).toBe(input)
    },
  )

  it('fills in defaults', () => {
    expect(
      Effect.runSync(
        parseConfig({
          input: 'openapi.yaml',
          components: {
            schemas: { output: 'src/schemas' },
            responses: { output: 'src/responses', split: true },
          },
        }),
      ),
    ).toStrictEqual({
      input: 'openapi.yaml',
      schema: 'zod',
      output: 'src/routes',
      fileNameCase: 'kebab-case',
      readonly: false,
      components: {
        schemas: { output: 'src/schemas', split: false, exportTypes: true },
        responses: { output: 'src/responses', split: true },
      },
    })
  })

  it.each([
    [undefined, 'kebab-case'],
    ['kebab-case', 'kebab-case'],
    ['camelCase', 'camelCase'],
  ])('reads fileNameCase %j as %j', (fileNameCase, decoded) => {
    const config = {
      input: 'openapi.yaml',
      ...(fileNameCase === undefined ? {} : { fileNameCase }),
    }
    expect(Effect.runSync(parseConfig(config)).fileNameCase).toBe(decoded)
  })

  it('takes the package of each components output and the path alias', () => {
    const config = Effect.runSync(
      parseConfig({
        input: 'openapi.yaml',
        pathAlias: '@/',
        components: { output: 'a.ts', package: '@packages/components' },
      }),
    )
    expect([config.pathAlias, config.components]).toStrictEqual([
      '@/',
      { output: 'a.ts', package: '@packages/components' },
    ])
  })

  it.each([
    [{ input: 'openapi.txt' }, 'input: must be .yaml | .yml | .json | .tsp, or an http(s) URL'],
    [
      { input: 'ftp://api.test/openapi' },
      'input: must be .yaml | .yml | .json | .tsp, or an http(s) URL',
    ],
    [
      { input: 'openapi.yaml', schema: 'yup' },
      'schema: Expected "zod" | "valibot" | "arktype" | "effect"',
    ],
    [
      { input: 'openapi.yaml', fileNameCase: 'snake_case' },
      'fileNameCase: Expected "kebab-case" | "camelCase"',
    ],
    [
      { input: 'openapi.yaml', output: 'src/routes.ts' },
      'output: must be a directory, not a .ts file',
    ],
    [
      { input: 'openapi.yaml', components: { schemas: { output: 'a.ts', split: true } } },
      'components.schemas: split mode requires directory, not .ts file',
    ],
    [
      { input: 'openapi.yaml', components: { output: 'a.ts', schemas: { output: 'b.ts' } } },
      'components: components.output is mutually exclusive with per-type component outputs (schemas, responses, ...). Use output for single-file mode, or per-type fields for split mode.',
    ],
    [
      { input: 'openapi.yaml', type: { output: 'src/routes/index.ts' } },
      'type.output and output both write to src/routes/index.ts. Give each its own output path.',
    ],
    [
      {
        input: 'openapi.yaml',
        components: { schemas: { output: 'a.ts' }, mediaTypes: { output: 'a.ts' } },
      },
      'components.mediaTypes.output and components.schemas.output both write to a.ts. Give each its own output path.',
    ],
    [
      { input: 'openapi.yaml', components: { schemas: { output: 'src/routes' } } },
      'components.schemas.output and output both write to src/routes/index.ts. Give each its own output path.',
    ],
    [
      { input: 'openapi.yaml', components: { schemas: { output: 'b.ts' }, package: '@p/c' } },
      'components: components.package goes with components.output: a per-type output names its package in its own block.',
    ],
    // A key the config does not have is refused, not dropped: a misspelled field would
    // otherwise never be acted on.
    [{ input: 'openapi.yaml', outputs: 'src/routes' }, 'outputs: Expected no excess property'],
    [
      { input: 'openapi.yaml', components: { schemas: { output: 'b.ts', import: '@/schemas' } } },
      'components.schemas.import: Expected no excess property',
    ],
    [
      { input: 'openapi.yaml', components: { schemas: { output: 'b.ts', package: '@p c' } } },
      'components.schemas.package: must be a module specifier, with no whitespace or quotes',
    ],
    [
      { input: 'openapi.yaml', pathAlias: "@/'" },
      'pathAlias: must be an import prefix, with no whitespace or quotes',
    ],
    [
      { input: 'openapi.yaml', client: { output: 'src/client.js' } },
      'client.output: must be .ts file',
    ],
    [
      { input: 'openapi.yaml', client: { output: 'src/client.ts', baseUrl: 'https://api.test' } },
      "client.baseUrl: must be a same-origin path such as '/trpc': read an absolute URL from the environment with { env } or { env, import }",
    ],
    [
      { input: 'openapi.yaml', client: { output: 'src/routes/index.ts' } },
      'client.output and output both write to src/routes/index.ts. Give each its own output path.',
    ],
  ])('rejects %j', (config, message) => {
    const error = Effect.runSync(Effect.flip(parseConfig(config)))
    expect({ _tag: error._tag, message: error.message }).toStrictEqual({
      _tag: 'ConfigError',
      message: `Invalid config: ${message}`,
    })
  })
})

describe('defineConfig', () => {
  it('returns the config object as-is', () => {
    const config = { input: 'openapi.yaml' as const }
    expect(defineConfig(config)).toBe(config)
  })
})

describe('package exports', () => {
  it('exposes defineConfig from the package root and from /config', () => {
    const pkg = JSON.parse(
      fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as {
      exports: { [key: string]: { import: string; types: string } }
    }

    expect(pkg.exports['.']).toStrictEqual({
      types: './dist/index.d.ts',
      import: './dist/index.js',
    })
    expect(pkg.exports['./config']).toStrictEqual({
      types: './dist/index.d.ts',
      import: './dist/index.js',
    })
  })

  it('documents defineConfig as an import from the package root', () => {
    const readme = fs.readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
    expect([
      ...new Set(readme.match(/import \{[^}]*\} from 'openapi-to-trpc[^']*'/gu)),
    ]).toStrictEqual(["import { defineConfig } from 'openapi-to-trpc'"])
  })
})
