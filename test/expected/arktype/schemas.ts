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

export type User = typeof UserSchema.infer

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

export type Post = typeof PostSchema.infer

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

export type CreatePost = typeof CreatePostSchema.infer

export const UserSchemaSchema = type({ user: UserSchema })

export type UserSchemaType = typeof UserSchemaSchema.infer

export const AccountSchema = type({
  id: 'number.integer >= 1',
  email: type('string').narrow(
    (data, ctx) =>
      globalThis.Array.from(data).length >= 1 ||
      ctx.reject({
        code: 'minLength',
        rule: 1,
        actual: globalThis.String(globalThis.Array.from(data).length),
      }),
  ),
  password: type('string').narrow(
    (data, ctx) =>
      globalThis.Array.from(data).length >= 8 ||
      ctx.reject({
        code: 'minLength',
        rule: 8,
        actual: globalThis.String(globalThis.Array.from(data).length),
      }),
  ),
})

export type Account = typeof AccountSchema.infer

export const ErrorSchema = type({ message: 'string' })

export type Error = typeof ErrorSchema.infer

export const AccountRequestSchema = type({
  'id?': 'number.integer >= 1',
  email: type('string').narrow(
    (data, ctx) =>
      globalThis.Array.from(data).length >= 1 ||
      ctx.reject({
        code: 'minLength',
        rule: 1,
        actual: globalThis.String(globalThis.Array.from(data).length),
      }),
  ),
  password: type('string').narrow(
    (data, ctx) =>
      globalThis.Array.from(data).length >= 8 ||
      ctx.reject({
        code: 'minLength',
        rule: 8,
        actual: globalThis.String(globalThis.Array.from(data).length),
      }),
  ),
})

export type AccountRequest = typeof AccountRequestSchema.infer

export const AccountResponseSchema = type({
  id: 'number.integer >= 1',
  email: type('string').narrow(
    (data, ctx) =>
      globalThis.Array.from(data).length >= 1 ||
      ctx.reject({
        code: 'minLength',
        rule: 1,
        actual: globalThis.String(globalThis.Array.from(data).length),
      }),
  ),
  'password?': type('string').narrow(
    (data, ctx) =>
      globalThis.Array.from(data).length >= 8 ||
      ctx.reject({
        code: 'minLength',
        rule: 8,
        actual: globalThis.String(globalThis.Array.from(data).length),
      }),
  ),
})

export type AccountResponse = typeof AccountResponseSchema.infer
