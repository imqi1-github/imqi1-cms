import type { CommentCreatePayload, CommentCreateResult, CommentListResult, CommentsEnvelope } from '@/types/comment'
import { post, requestFull } from '@/utils/request'

/** 获取某篇文章的评论树及表单必填项设置（仅审核通过的评论，后端按根评论分页并构建嵌套结构） */
export async function fetchContentComments(cid: number, page = 1): Promise<CommentListResult> {
  const res = await requestFull<CommentsEnvelope>(`/comments?cid=${cid}&page=${page}`)
  return {
    data: res.data,
    total: res.total,
    more: res.more,
    requireMail: res.requireMail,
    requireLink: res.requireLink,
    commentEnabled: res.commentEnabled,
  }
}

/** 提交评论（顶级或回复）；needModeration 为 true 表示进入待审核、暂不展示 */
export function submitComment(payload: CommentCreatePayload) {
  return post<CommentCreateResult>('/comments', payload)
}
