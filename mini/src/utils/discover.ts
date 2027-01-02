import { ref } from 'vue'
import { fetchRandomContent } from '@/api/content'
import type { DiscoveryItem } from '@/types/content'

export function openArticle(item: DiscoveryItem) {
  uni.navigateTo({ url: '/pages/content/detail?id=' + item.id + (item.photo ? '&photo=1' : '') })
}

export function useRandomArticle() {
  const pending = ref(false)
  async function randomArticle() {
    if (pending.value) return
    pending.value = true
    try {
      const { items } = await fetchRandomContent()
      if (items.length) openArticle(items[0])
      else uni.showToast({ title: '还没有文章', icon: 'none' })
    }
    catch {
      uni.showToast({ title: '加载失败，请重试', icon: 'none' })
    }
    finally {
      pending.value = false
    }
  }
  return { pending, randomArticle }
}
