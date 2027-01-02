import type { ContentQrcode } from '@/types/qrcode'
import { request } from '@/utils/request'

/** 获取文章小程序码（base64 data URL；未配置微信小程序凭据时 available=false） */
export function fetchContentQrcode(cid: number) {
  return request<ContentQrcode>(`/qrcode?cid=${cid}`)
}
