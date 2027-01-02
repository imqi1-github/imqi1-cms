import { siteConfig } from '@/site.config'

const DEFAULT_TITLE = `${siteConfig.siteName} · ${siteConfig.home.description}`

export function defaultShareAppMessage(path = '/pages/index/index') {
  return { title: DEFAULT_TITLE, path }
}

export function defaultShareTimeline(query = '') {
  return { title: DEFAULT_TITLE, query }
}

// 平台标记：H5 可直接把 base64 交给 canvas；小程序需先落成本地临时文件。
let IS_H5 = false
// #ifdef H5
IS_H5 = true
// #endif

function userDataPath(): string {
  const env = (uni as unknown as { env?: { USER_DATA_PATH?: string } }).env
  return env?.USER_DATA_PATH || 'wxfile://usr'
}

/** 把 base64 图片 data URL 转成画布可用的地址（H5 原样返回，小程序写入临时文件）。 */
export function writeBase64Image(dataUrl: string, ext = 'jpg'): Promise<string> {
  if (IS_H5) return Promise.resolve(dataUrl)
  const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl
  return new Promise((resolve, reject) => {
    const filePath = `${userDataPath()}/share_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`
    uni.getFileSystemManager().writeFile({
      filePath,
      data: base64,
      encoding: 'base64',
      success: () => resolve(filePath),
      fail: err => reject(new Error(err.errMsg || '图片写入失败')),
    })
  })
}
