import type { ChangelogPage } from '@/types/changelog'
import { request } from '@/utils/request'

/** 获取更新日志（按月份分组分页，最新在前），数据源与主站一致 */
export function fetchChangelogs(page = 1) {
  return request<ChangelogPage>(`/changelogs?page=${page}`)
}
