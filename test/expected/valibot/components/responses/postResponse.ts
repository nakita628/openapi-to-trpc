import { PostSchema } from '../schemas'

export const PostResponseResponse = {
  description: 'A post',
  content: { 'application/json': { schema: PostSchema } },
}
