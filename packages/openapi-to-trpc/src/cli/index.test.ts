import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import * as NodeServices from '@effect/platform-node/NodeServices'
import { Console, Effect, Exit, Stdio } from 'effect'
import { afterEach, describe, expect, it } from 'vite-plus/test'

import { importDeclarations, parseSource } from '../helper/syntax.js'
import { cli } from './index.js'

const SPECS = path.resolve(import.meta.dirname, '../../../../test/specs')
// SGR escapes the CLI formatter emits when stdout is a TTY, stripped so the assertions compare
// plain text either way.
const ANSI = new RegExp(`${String.fromCodePoint(27)}\\[[0-9;]*m`, 'gu')

/**
 * Runs the CLI the way the entry does, recording what it prints: the command's own output, the
 * rendered help and every error message all go through `Console`.
 */
async function runCli(argv: readonly string[]) {
  const stdout: string[] = []
  const stderr: string[] = []
  const recorder: Console.Console = Object.assign(Object.create(console), {
    log: (...args: readonly unknown[]) => stdout.push(args.map(String).join(' ')),
    error: (...args: readonly unknown[]) => stderr.push(args.map(String).join(' ')),
  })
  const exit = await Effect.runPromiseExit(
    cli().pipe(
      Effect.provideService(Console.Console, recorder),
      Effect.provide(Stdio.layerTest({ args: Effect.succeed(argv) })),
      Effect.provide(NodeServices.layer),
    ),
  )
  return {
    ok: Exit.isSuccess(exit),
    stdout: stdout.join('\n').replaceAll(ANSI, ''),
    stderr: stderr.join('\n').replaceAll(ANSI, ''),
  }
}

let tmpDir = ''

function useTmpDir() {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openapi-to-trpc-cli-'))
  return tmpDir
}

/** The help as the README shows it for its CLI Reference: what `--help` and a rejected command line print. */
function help() {
  const readme = fs.readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
  const marker = '`openapi-to-trpc --help`:\n\n```text\n'
  const body = readme.indexOf(marker) + marker.length
  expect(body).toBeGreaterThan(marker.length)
  return readme.slice(body, readme.indexOf('\n```', body))
}

function removeTmpDir() {
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true })
  tmpDir = ''
}

describe('openapi-to-trpc <input>', () => {
  afterEach(removeTmpDir)

  it('generates routers into --output and schemas next to them, with --schema', async () => {
    const dir = useTmpDir()
    const input = path.join(SPECS, 'openapi.yaml')

    const result = await runCli([input, '-s', 'valibot', '-o', path.join(dir, 'server/routers')])

    expect(result).toStrictEqual({
      ok: true,
      stdout: `openapi-to-trpc: ${input} (valibot)`,
      stderr: '',
    })
    const written = fs.readdirSync(path.join(dir, 'server'), { encoding: 'utf8', recursive: true })
    expect(written.sort((a, b) => a.localeCompare(b))).toStrictEqual([
      'components',
      'components/index.ts',
      'routers',
      'routers/accounts.ts',
      'routers/index.ts',
      'routers/posts.ts',
      'routers/user-profiles.ts',
    ])
    expect(fs.readFileSync(path.join(dir, 'server/routers/posts.ts'), 'utf8'))
      .toBe(`import { initTRPC, TRPCError } from '@trpc/server'
import * as v from 'valibot'
import { CreatePostSchema, PostSchema } from '../components'

const t = initTRPC.create()

export const postsRouter = t.router({
  /** GET /posts */
  getPosts: t.procedure
    .input(
      v.object({
        limit: v.exactOptional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100))),
      }),
    )
    .output(v.array(PostSchema))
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
  postPostsImport: t.procedure.input(v.optional(v.array(CreatePostSchema))).mutation(() => {
    throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
  }),
  /** GET /posts/search */
  getPostsSearch: t.procedure
    .input(
      v.object({
        filter: v.object({ q: v.pipe(v.string(), v.minCodePoints(1)) }),
        limit: v.exactOptional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100))),
      }),
    )
    .output(v.array(PostSchema))
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** GET /posts/{postId} */
  getPostsPostId: t.procedure
    .input(v.object({ postId: v.pipe(v.number(), v.integer(), v.minValue(1)) }))
    .output(PostSchema)
    .query(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** PUT /posts/{postId} */
  putPostsPostId: t.procedure
    .input(
      v.object({
        postId: v.pipe(v.number(), v.integer(), v.minValue(1)),
        body: v.exactOptional(CreatePostSchema),
      }),
    )
    .output(PostSchema)
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** DELETE /posts/{postId} */
  deletePostsPostId: t.procedure
    .input(v.object({ postId: v.pipe(v.number(), v.integer(), v.minValue(1)) }))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** PUT /posts/{postId}/tags */
  putPostsPostIdTags: t.procedure
    .input(v.object({ postId: v.pipe(v.number(), v.integer()), body: v.array(v.string()) }))
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts/{postId}/notes */
  postPostsPostIdNotes: t.procedure
    .input(
      v.object({
        postId: v.pipe(v.number(), v.integer()),
        body: v.exactOptional(v.array(v.pipe(v.string(), v.minCodePoints(1)))),
      }),
    )
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
  /** POST /posts/{postId}/labels */
  postPostsPostIdLabels: t.procedure
    .input(
      v.intersect([
        v.looseObject({
          postId: v.pipe(v.number(), v.integer(), v.minValue(1)),
          toString: v.pipe(
            v.unknown(),
            v.transform((input) => (typeof input === 'function' ? undefined : input)),
            v.string(),
          ),
          valueOf: v.pipe(
            v.unknown(),
            v.transform((input) => (typeof input === 'function' ? undefined : input)),
            v.nullable(v.string()),
          ),
        }),
        v.object({ name: v.pipe(v.string(), v.minCodePoints(1)) }),
      ]),
    )
    .mutation(() => {
      throw new TRPCError({ code: 'NOT_IMPLEMENTED' })
    }),
})
`)
  })

  it('surfaces a generator failure', async () => {
    const dir = useTmpDir()
    const input = path.join(dir, 'broken.yaml')
    fs.writeFileSync(
      input,
      [
        'openapi: 3.1.0',
        'info: { title: Broken, version: 1.0.0 }',
        'paths:',
        '  /x:',
        '    get:',
        '      responses:',
        "        '200':",
        "          $ref: '#/components/responses/Missing'",
        '',
      ].join('\n'),
    )

    const result = await runCli([input, '-o', path.join(dir, 'routes')])

    expect(result.ok).toBe(false)
    expect(result.stderr).toBe(`
ERROR
  Missing $ref pointer "#/components/responses/Missing". Token "components" does not exist.`)
  })

  it('rejects an input whose extension is not .yaml/.json/.tsp', async () => {
    const file = path.join(useTmpDir(), 'openapi.txt')
    fs.writeFileSync(file, '')

    const result = await runCli([file])

    expect(result.ok).toBe(false)
    expect(result.stderr).toBe(
      `\nERROR\n  Invalid value for argument <input>: "${file}". Expected: Schema validation failed: an OpenAPI (.yaml, .json) or TypeSpec (.tsp) document`,
    )
  })
})

describe('openapi-to-trpc --config', () => {
  afterEach(removeTmpDir)

  it('runs the config file it names', async () => {
    const dir = useTmpDir()
    const config = path.join(dir, 'trpc.config.ts')
    const input = path.join(SPECS, 'openapi.yaml')
    fs.writeFileSync(
      config,
      `export default ${JSON.stringify({
        input,
        schema: 'effect',
        output: path.join(dir, 'routes'),
        type: { output: path.join(dir, 'types.ts') },
      })}\n`,
    )

    const result = await runCli(['--config', config])

    expect(result).toStrictEqual({
      ok: true,
      stdout: `openapi-to-trpc: ${input} (effect)`,
      stderr: '',
    })
    expect(fs.existsSync(path.join(dir, 'types.ts'))).toBe(true)
  })

  it('runs a config file that calls defineConfig', async () => {
    const dir = useTmpDir()
    const config = path.join(dir, 'openapi-to-trpc.config.ts')
    const input = path.join(SPECS, 'openapi.yaml')
    const output = path.join(dir, 'routes')
    const defineConfigHref = pathToFileURL(
      path.resolve(import.meta.dirname, '../config/index.ts'),
    ).href
    fs.writeFileSync(
      config,
      `import { defineConfig } from '${defineConfigHref}'
export default defineConfig({
  input: ${JSON.stringify(input)},
  schema: 'zod',
  output: ${JSON.stringify(output)},
})
`,
    )

    const result = await runCli(['--config', config])

    expect(result).toStrictEqual({
      ok: true,
      stdout: `openapi-to-trpc: ${input} (zod)`,
      stderr: '',
    })
    expect(fs.existsSync(path.join(dir, 'routes/index.ts'))).toBe(true)
  })

  it('reports an invalid config', async () => {
    const config = path.join(useTmpDir(), 'trpc.config.ts')
    fs.writeFileSync(config, "export default { input: 'openapi.txt' }\n")

    const result = await runCli(['--config', config])

    expect(result.ok).toBe(false)
    expect(result.stderr).toBe(`
ERROR
  Invalid config: input: must be .yaml | .yml | .json | .tsp, or an http(s) URL`)
  })
})

describe('openapi-to-trpc mode resolution', () => {
  it.each([
    [
      ['--config', 'vite.config.ts', path.join(SPECS, 'openapi.yaml')],
      '--config cannot be combined with <input>, --output or --schema. A config file already names its own input and outputs.',
    ],
    [['-o', 'routes'], '--output and --schema describe an <input> document.'],
    // The working directory (this package) has no config file.
    [[], `Config not found: ${path.resolve('openapi-to-trpc.config.ts')}`],
  ])('answers %j with the help and why', async (argv, message) => {
    const result = await runCli(argv)

    expect(result.ok).toBe(false)
    expect(result.stdout).toBe(help())
    expect(result.stderr).toBe(`\nERROR\n  ${message}`)
  })

  /**
   * The generator pipeline is loaded through `import()` inside the handler, so `--help`,
   * `--version` and every rejected command line do not pay for the TypeSpec compiler, the
   * OpenAPI parser and oxc-parser. Reading the source keeps this from being a flaky benchmark.
   */
  it('loads the generators lazily, so the built-in flags stay fast', () => {
    const source = fs.readFileSync(new URL('index.ts', import.meta.url), 'utf8')

    expect(
      importDeclarations(parseSource(source)).map((declaration) => declaration.source.value),
    ).toStrictEqual(['effect', 'effect/cli', '../../package.json', '../constants/index.js'])
    expect(
      Array.from(
        source.matchAll(/import\('(?<specifier>[^']+)'\)/gu),
        (match) => match.groups?.specifier,
      ),
    ).toStrictEqual(['../config/index.js', '../core/index.js'])
  })
})

describe('openapi-to-trpc --help / --version', () => {
  it('prints the help the README shows as its CLI Reference', async () => {
    const result = await runCli(['--help'])

    expect(result.stdout.trimEnd()).toBe(help())
  })

  it('prints the version from package.json', async () => {
    const { version } = JSON.parse(
      fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    )

    const result = await runCli(['--version'])

    expect(result).toStrictEqual({ ok: true, stdout: `openapi-to-trpc v${version}`, stderr: '' })
  })
})
