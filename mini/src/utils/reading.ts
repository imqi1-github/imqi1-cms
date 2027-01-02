import type { FavoriteItem, HistoryItem, ReadingArticle, ReadingPosition } from '@/types/reading'

// 本地收藏 / 阅读历史 / 阅读位置存储（uni storage）。
const FAVORITES_KEY = 'mini_reading_favorites'
const HISTORY_KEY = 'mini_reading_history'
const POSITIONS_KEY = 'mini_reading_positions'
const FAVORITES_MAX = 200
const HISTORY_MAX = 100
const POSITIONS_MAX = 200

function readArray<T>(key: string): T[] {
  try {
    const saved = uni.getStorageSync(key)
    return Array.isArray(saved) ? saved as T[] : []
  }
  catch {
    return []
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    uni.setStorageSync(key, value)
  }
  catch {}
}

function readPositions(): Record<string, ReadingPosition> {
  try {
    const saved = uni.getStorageSync(POSITIONS_KEY)
    return saved && typeof saved === 'object' ? saved as Record<string, ReadingPosition> : {}
  }
  catch {
    return {}
  }
}

/** 读取全部收藏（最新收藏在前）。 */
export function loadFavorites(): FavoriteItem[] {
  return readArray<FavoriteItem>(FAVORITES_KEY)
}

/** 判断文章是否已收藏。 */
export function isFavorite(id: number): boolean {
  return loadFavorites().some(item => item.id === id)
}

/** 切换收藏状态，返回切换后是否已收藏。 */
export function toggleFavorite(article: ReadingArticle): boolean {
  const list = loadFavorites()
  const index = list.findIndex(item => item.id === article.id)
  if (index >= 0) {
    list.splice(index, 1)
    writeStorage(FAVORITES_KEY, list)
    return false
  }
  list.unshift({ ...article, savedAt: Date.now() })
  writeStorage(FAVORITES_KEY, list.slice(0, FAVORITES_MAX))
  return true
}

/** 移除一条收藏。 */
export function removeFavorite(id: number) {
  writeStorage(FAVORITES_KEY, loadFavorites().filter(item => item.id !== id))
}

/** 清空收藏。 */
export function clearFavorites() {
  writeStorage(FAVORITES_KEY, [])
}

/** 读取全部阅读历史（最近阅读在前）。 */
export function loadHistory(): HistoryItem[] {
  return readArray<HistoryItem>(HISTORY_KEY)
}

/** 记录/更新一条阅读历史（移到最前，保留已有位置与进度）。 */
export function recordHistory(article: ReadingArticle) {
  const list = loadHistory()
  const existing = list.find(item => item.id === article.id)
  const position = readPositions()[String(article.id)]
  const entry: HistoryItem = {
    ...article,
    readAt: Date.now(),
    scrollTop: position?.scrollTop ?? existing?.scrollTop ?? 0,
    progress: position?.progress ?? existing?.progress ?? 0,
  }
  writeStorage(HISTORY_KEY, [entry, ...list.filter(item => item.id !== article.id)].slice(0, HISTORY_MAX))
}

/** 读取文章上次保存的阅读位置。 */
export function loadReadingPosition(id: number): ReadingPosition | null {
  return readPositions()[String(id)] ?? null
}

/** 保存文章阅读位置，并同步更新历史条目里的滚动位置/进度。 */
export function saveReadingPosition(id: number, scrollTop: number, progress: number) {
  const positions = readPositions()
  const normalizedTop = Math.max(0, Math.round(scrollTop))
  const normalizedProgress = Math.max(0, Math.min(100, Math.round(progress)))
  positions[String(id)] = {
    scrollTop: normalizedTop,
    progress: normalizedProgress,
    updatedAt: Date.now(),
  }

  // 超出上限时淘汰最久未更新的位置
  const entries = Object.entries(positions)
  if (entries.length > POSITIONS_MAX) {
    entries.sort((a, b) => a[1].updatedAt - b[1].updatedAt)
    for (const [key] of entries.slice(0, entries.length - POSITIONS_MAX)) {
      delete positions[key]
    }
  }
  writeStorage(POSITIONS_KEY, positions)

  const history = loadHistory()
  const index = history.findIndex(item => item.id === id)
  if (index >= 0) {
    history[index] = { ...history[index], scrollTop: normalizedTop, progress: normalizedProgress }
    writeStorage(HISTORY_KEY, history)
  }
}

/** 移除一条阅读历史及其保存的位置。 */
export function removeHistory(id: number) {
  writeStorage(HISTORY_KEY, loadHistory().filter(item => item.id !== id))
  const positions = readPositions()
  delete positions[String(id)]
  writeStorage(POSITIONS_KEY, positions)
}

/** 清空阅读历史与保存的位置。 */
export function clearHistory() {
  writeStorage(HISTORY_KEY, [])
  writeStorage(POSITIONS_KEY, {})
}
