/** 文章小程序码数据 */
export interface ContentQrcode {
  /** 微信小程序凭据是否已配置；false 时 dataUrl 为空串 */
  available: boolean
  /** 小程序码 JPEG 的 base64 data URL */
  dataUrl: string
}
