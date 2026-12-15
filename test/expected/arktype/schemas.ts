import { type } from 'arktype'

export const UserSchema = type({
  id: 'string.uuid',
  name: type('string').narrow(
    (data, ctx) =>
      globalThis.Array.from(data).length >= 1 ||
      ctx.reject({
        code: 'minLength',
        rule: 1,
        actual: globalThis.String(globalThis.Array.from(data).length),
      }),
  ),
})

export type UserSchema = typeof UserSchema.infer

export const PostSchema = type({
  id: 'number.integer >= 1',
  title: type('string')
    .narrow(
      (data, ctx) =>
        globalThis.Array.from(data).length >= 1 ||
        ctx.reject({
          code: 'minLength',
          rule: 1,
          actual: globalThis.String(globalThis.Array.from(data).length),
        }),
    )
    .narrow(
      (data, ctx) =>
        globalThis.Array.from(data).length <= 200 ||
        ctx.reject({
          code: 'maxLength',
          rule: 200,
          actual: globalThis.String(globalThis.Array.from(data).length),
        }),
    ),
  author: UserSchema,
  'views?': type('bigint | number.integer')
    .or(/^-?\d+$/)
    .pipe((data) => globalThis.BigInt(data))
    .narrow((data) => data >= -9223372036854775808n && data <= 9223372036854775807n),
})

export type PostSchema = typeof PostSchema.infer

export const CreatePostSchema = type({
  title: type('string')
    .narrow(
      (data, ctx) =>
        globalThis.Array.from(data).length >= 1 ||
        ctx.reject({
          code: 'minLength',
          rule: 1,
          actual: globalThis.String(globalThis.Array.from(data).length),
        }),
    )
    .narrow(
      (data, ctx) =>
        globalThis.Array.from(data).length <= 200 ||
        ctx.reject({
          code: 'maxLength',
          rule: 200,
          actual: globalThis.String(globalThis.Array.from(data).length),
        }),
    ),
})

export type CreatePostSchema = typeof CreatePostSchema.infer

export const ErrorSchema = type({ message: 'string' })

export type ErrorSchema = typeof ErrorSchema.infer
