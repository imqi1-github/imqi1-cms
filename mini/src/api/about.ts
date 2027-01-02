import type { AboutData } from '@/types/about'
import { request } from '@/utils/request'

/** 获取关于页站点信息 */
export function fetchAbout() {
  return request<AboutData>('/about')
}
