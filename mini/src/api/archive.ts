import type { ArchivePage } from '@/types/archive'
import { request } from '@/utils/request'

export function fetchArchiveGroups(page = 1) {
  return request<ArchivePage>(`/archive?page=${page}`)
}
