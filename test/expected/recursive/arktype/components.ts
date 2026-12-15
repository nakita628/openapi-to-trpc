import { scope } from 'arktype'

export const CommentSchema = scope({
  CommentSchema: { body: 'string', 'replies?': 'CommentSchema[]' },
}).export().CommentSchema

export type CommentSchema = typeof CommentSchema.infer

export const CategorySchema = scope({
  CommentSchema: CommentSchema,
  CategorySchema: [
    { name: 'string', 'parent?': 'CategoryRefSchema', 'comments?': 'CommentSchema[]' },
    '&',
    [
      'object',
      ':',
      (data, ctx) =>
        (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
    ],
  ],
  CategoryRefSchema: [
    { 'category?': 'CategorySchema' },
    '&',
    [
      'object',
      ':',
      (data, ctx) =>
        (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
    ],
  ],
}).export().CategorySchema

export type CategorySchema = typeof CategorySchema.infer

export const CategoryRefSchema = scope({
  CommentSchema: CommentSchema,
  CategorySchema: [
    { name: 'string', 'parent?': 'CategoryRefSchema', 'comments?': 'CommentSchema[]' },
    '&',
    [
      'object',
      ':',
      (data, ctx) =>
        (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
    ],
  ],
  CategoryRefSchema: [
    { 'category?': 'CategorySchema' },
    '&',
    [
      'object',
      ':',
      (data, ctx) =>
        (!globalThis.Array.isArray(data) && typeof data !== 'function') || ctx.mustBe('an object'),
    ],
  ],
}).export().CategoryRefSchema

export type CategoryRefSchema = typeof CategoryRefSchema.infer
