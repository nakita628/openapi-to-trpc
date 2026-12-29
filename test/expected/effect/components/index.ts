import { Schema, SchemaTransformation } from 'effect'

export const UserSchema = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  name: Schema.String.check(Schema.isMinCodePoints(1)),
})

export type User = Schema.Schema.Type<typeof UserSchema>

export const PostSchema = Schema.Struct({
  id: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)),
  title: Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(200)),
  author: UserSchema,
  views: Schema.optionalKey(
    Schema.Union([
      Schema.BigInt,
      Schema.Number.check(Schema.isInt()),
      Schema.String.check(Schema.isPattern(/^-?\d+$/)),
    ])
      .pipe(
        Schema.decodeTo(
          Schema.BigInt,
          SchemaTransformation.transform({
            decode: (input) => globalThis.BigInt(input),
            encode: (output) => output,
          }),
        ),
      )
      .check(
        Schema.isBetweenBigInt({ minimum: -9223372036854775808n, maximum: 9223372036854775807n }),
      ),
  ),
})

export type Post = Schema.Schema.Type<typeof PostSchema>

export const CreatePostSchema = Schema.Struct({
  title: Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(200)),
})

export type CreatePost = Schema.Schema.Type<typeof CreatePostSchema>

export const UserSchemaSchema = Schema.Struct({ user: UserSchema })

export type UserSchemaType = Schema.Schema.Type<typeof UserSchemaSchema>

export const AccountSchema = Schema.Struct({
  id: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)).annotate({
    readOnly: true,
  }),
  email: Schema.String.check(Schema.isMinCodePoints(1)),
  password: Schema.String.check(Schema.isMinCodePoints(8)).annotate({ writeOnly: true }),
})

export type Account = Schema.Schema.Type<typeof AccountSchema>

export const ErrorSchema = Schema.Struct({ message: Schema.String })

export type Error = Schema.Schema.Type<typeof ErrorSchema>

export const AccountRequestSchema = Schema.Struct({
  id: Schema.optionalKey(
    Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)).annotate({
      readOnly: true,
    }),
  ),
  email: Schema.String.check(Schema.isMinCodePoints(1)),
  password: Schema.String.check(Schema.isMinCodePoints(8)).annotate({ writeOnly: true }),
})

export type AccountRequest = Schema.Schema.Type<typeof AccountRequestSchema>

export const AccountResponseSchema = Schema.Struct({
  id: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)).annotate({
    readOnly: true,
  }),
  email: Schema.String.check(Schema.isMinCodePoints(1)),
  password: Schema.optionalKey(
    Schema.String.check(Schema.isMinCodePoints(8)).annotate({ writeOnly: true }),
  ),
})

export type AccountResponse = Schema.Schema.Type<typeof AccountResponseSchema>
