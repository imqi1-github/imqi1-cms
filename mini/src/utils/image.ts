import { cleanLivePhotoUrl } from '@/utils/live-photo'

let IS_H5 = false
// #ifdef H5
IS_H5 = true
// #endif

/** 保存本地图片文件到相册（含权限被拒后的设置引导） */
export function saveImageFileToAlbum(filePath: string, successTitle = '图片已保存') {
  if (!filePath) return
  if (IS_H5) {
    uni.previewImage({ urls: [filePath], current: filePath })
    return
  }
  uni.saveImageToPhotosAlbum({
    filePath,
    success: () => uni.showToast({ title: successTitle, icon: 'success' }),
    fail: (err) => {
      const errMsg = (err as { errMsg?: string })?.errMsg || ''
      if (/auth|deny|permission|authorize/i.test(errMsg)) {
        uni.showModal({
          title: '需要相册权限',
          content: '请在设置中允许保存图片到相册',
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) uni.openSetting({})
          },
        })
      }
      else {
        uni.showToast({ title: '保存失败，可长按图片保存', icon: 'none' })
      }
    },
  })
}

/** 保存网络图片到相册：先取本地临时文件，再写入相册 */
export function saveImageToAlbum(src: string, successTitle = '图片已保存') {
  const url = cleanLivePhotoUrl(src)
  if (!url) return
  if (IS_H5) {
    uni.previewImage({ urls: [url], current: url })
    uni.showToast({ title: '请长按图片保存', icon: 'none' })
    return
  }
  uni.showLoading({ title: '保存中…', mask: true })
  uni.getImageInfo({
    src: url,
    success: (res) => {
      uni.hideLoading()
      saveImageFileToAlbum(res.path || url, successTitle)
    },
    fail: () => {
      uni.hideLoading()
      uni.showToast({ title: '图片获取失败', icon: 'none' })
    },
  })
}

/** 点击图片先弹出操作菜单：预览大图或保存到相册 */
export function previewImageWithSave(urls: string[], current: string) {
  const target = cleanLivePhotoUrl(current)
  if (!target) return
  const cleaned = urls.map(cleanLivePhotoUrl).filter(Boolean)
  const list = cleaned.includes(target) ? cleaned : [target, ...cleaned]
  uni.showActionSheet({
    itemList: ['预览大图', '保存图片'],
    success: ({ tapIndex }) => {
      if (tapIndex === 0) {
        uni.previewImage({ urls: list, current: target })
      }
      else if (tapIndex === 1) {
        saveImageToAlbum(target)
      }
    },
  })
}
