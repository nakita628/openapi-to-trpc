import { Schema, SchemaTransformation } from 'effect'

export const UserSchema = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  name: Schema.String.check(Schema.isMinCodePoints(1)),
})

export type UserSchema = Schema.Schema.Type<typeof UserSchema>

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

export type PostSchema = Schema.Schema.Type<typeof PostSchema>

export const CreatePostSchema = Schema.Struct({
  title: Schema.String.check(Schema.isMinCodePoints(1), Schema.isMaxCodePoints(200)),
})

export type CreatePostSchema = Schema.Schema.Type<typeof CreatePostSchema>

export const ErrorSchema = Schema.Struct({ message: Schema.String })

export type ErrorSchema = Schema.Schema.Type<typeof ErrorSchema>
