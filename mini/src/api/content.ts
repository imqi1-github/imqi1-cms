import type { ContentDetail, DiscoveryResult, PopularTag, LikeState } from '@/types/content'
import { post, request } from '@/utils/request'

/** 获取文章详情（content 为 Markdown 原文） */
export function fetchContentDetail(id: number) {
  return request<ContentDetail>(`/content/${id}`)
}

export function fetchDiscover(query: string, tag: number, page: number) {
  const filter = tag ? 'tag=' + tag : 'q=' + encodeURIComponent(query)
  return request<DiscoveryResult>('/discover?' + filter + '&page=' + page)
}

export function fetchRandomContent() {
  return request<DiscoveryResult>('/discover?random=1')
}

export function fetchTags() {
  return request<PopularTag[]>('/tags')
}

export function fetchLikes(id: number) {
  return request<LikeState>('/likes/' + id)
}

export function sendLike(id: number) {
  return post<LikeState>('/likes/' + id, {})
}
