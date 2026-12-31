/**
 * 零依赖的进程内轻量运行时缓存存储，避免 Payload Collection/Global Hooks 与业务模块之间的循环依赖。
 * 特性：
 * - 并发 in-flight 去重 + Stale-While-Revalidate（过期后先秒返旧值再后台刷新）
 * - 命名空间 + 单 Key 双层失效代次保护：局部失效（如单用户足迹、未读数、单条点赞）绝不误伤首页/频道/媒体等并发回源写入
 * - 按体积隔离三个独立 LRU 缓存池（tiny 媒体元数据 / 常规列表 / 较重详情与搜索），防止热点首页被图片元数据挤出，同时严格封顶 Node.js 堆内存
 * - 定时惰性清理过期条目，及时释放 V8 堆内存供 GC 回收
 */

type CacheEntry<T> = {
  data: T
  expiresAt: number
  staleUntil?: number
}

const MAX_GENERIC_ENTRIES = 180
const MAX_HEAVY_ENTRIES = 100
const MAX_EPHEMERAL_ENTRIES = 160
const MAX_MEDIA_META_ENTRIES = 600
const MAX_KEY_EPOCHS = 2000
const EXPIRED_SWEEP_INTERVAL_MS = 60_000

type RuntimeCacheStore = {
  siteSettingsEntry: CacheEntry<unknown> | null
  siteSettingsInFlight: Promise<unknown> | null
  siteSettingsEpoch: number
  taxonomyStatsEntries: Map<string, CacheEntry<unknown>>
  taxonomyStatsInFlight: Map<string, Promise<unknown>>
  taxonomyStatsEpoch: number
  genericEntries: Map<string, CacheEntry<unknown>>
  heavyEntries: Map<string, CacheEntry<unknown>>
  ephemeralEntries: Map<string, CacheEntry<unknown>>
  mediaMetaEntries: Map<string, CacheEntry<unknown>>
  genericInFlight: Map<string, Promise<unknown>>
  namespaceEpochs: Map<string, number>
  keyEpochs: Map<string, number>
  lastSweepAt: number
}

const globalForRuntimeCache = globalThis as typeof globalThis & {
  __dcliliRuntimeCacheStore?: RuntimeCacheStore
}

const store: RuntimeCacheStore =
  globalForRuntimeCache.__dcliliRuntimeCacheStore ??
  (globalForRuntimeCache.__dcliliRuntimeCacheStore = {
    siteSettingsEntry: null,
    siteSettingsInFlight: null,
    siteSettingsEpoch: 0,
    taxonomyStatsEntries: new Map<string, CacheEntry<unknown>>(),
    taxonomyStatsInFlight: new Map<string, Promise<unknown>>(),
    taxonomyStatsEpoch: 0,
    genericEntries: new Map<string, CacheEntry<unknown>>(),
    heavyEntries: new Map<string, CacheEntry<unknown>>(),
    ephemeralEntries: new Map<string, CacheEntry<unknown>>(),
    mediaMetaEntries: new Map<string, CacheEntry<unknown>>(),
    genericInFlight: new Map<string, Promise<unknown>>(),
    namespaceEpochs: new Map<string, number>(),
    keyEpochs: new Map<string, number>(),
    lastSweepAt: Date.now(),
  })
if (!store.ephemeralEntries) {
  store.ephemeralEntries = new Map<string, CacheEntry<unknown>>()
}

export function getSiteSettingsEpoch(): number {
  return store.siteSettingsEpoch
}

export function getSiteSettingsCacheEntry<T>(): CacheEntry<T> | null {
  return store.siteSettingsEntry as CacheEntry<T> | null
}

export function setSiteSettingsCacheEntry<T>(
  data: T,
  ttlMs: number,
  swrMs = ttlMs * 4,
  expectedEpoch?: number,
): void {
  if (expectedEpoch !== undefined && expectedEpoch !== store.siteSettingsEpoch) return
  const now = Date.now()
  store.siteSettingsEntry = { data, expiresAt: now + ttlMs, staleUntil: now + ttlMs + swrMs }
}

export function getSiteSettingsInFlight<T>(): Promise<T> | null {
  return store.siteSettingsInFlight as Promise<T> | null
}

export function setSiteSettingsInFlight<T>(promise: Promise<T> | null): void {
  store.siteSettingsInFlight = promise
}

export function invalidateSiteSettingsCache(): void {
  store.siteSettingsEpoch += 1
  store.siteSettingsEntry = null
  store.siteSettingsInFlight = null
  invalidateCacheByPrefix('content:feed:')
  invalidateCacheByPrefix('content:home:')
}

const taxonomyStatsEntries = store.taxonomyStatsEntries
const taxonomyStatsInFlight = store.taxonomyStatsInFlight

export function getTaxonomyStatsEpoch(): number {
  return store.taxonomyStatsEpoch
}

export function getTaxonomyStatsEntry<T>(key: string): CacheEntry<T> | undefined {
  return taxonomyStatsEntries.get(key) as CacheEntry<T> | undefined
}

export function setTaxonomyStatsEntry<T>(
  key: string,
  data: T,
  ttlMs: number,
  swrMs = ttlMs * 2,
  expectedEpoch?: number,
): void {
  if (expectedEpoch !== undefined && expectedEpoch !== store.taxonomyStatsEpoch) return
  const now = Date.now()
  taxonomyStatsEntries.set(key, { data, expiresAt: now + ttlMs, staleUntil: now + ttlMs + swrMs })
}

export function getTaxonomyStatsInFlight<T>(key: string): Promise<T> | undefined {
  return taxonomyStatsInFlight.get(key) as Promise<T> | undefined
}

export function setTaxonomyStatsInFlight<T>(key: string, promise: Promise<T> | null): void {
  if (promise === null) {
    taxonomyStatsInFlight.delete(key)
  } else {
    taxonomyStatsInFlight.set(key, promise)
  }
}

export function invalidateTaxonomyStatsCache(): void {
  store.taxonomyStatsEpoch += 1
  taxonomyStatsEntries.clear()
  taxonomyStatsInFlight.clear()
}

// 隔离的四个 LRU 缓存池：将高频用户足迹/搜索建议与较重详情页分离，避免热点图集详情被冷门搜索挤出
const genericEntries = store.genericEntries
const heavyEntries = store.heavyEntries
const ephemeralEntries = store.ephemeralEntries
const mediaMetaEntries = store.mediaMetaEntries
const genericInFlight = store.genericInFlight

// 按命名空间（key 首段，如 content / taxlist / comments / history / unread / media / creator）与精确 key 隔离失效代次，
// 防止用户浏览足迹、点赞、未读数等高频局部失效误伤首页/频道列表的并发缓存回写
const namespaceEpochs = store.namespaceEpochs
const keyEpochs = store.keyEpochs

function getNamespace(key: string): string {
  const idx = key.indexOf(':')
  return idx > 0 ? key.slice(0, idx) : key
}

function getNamespaceEpoch(ns: string): number {
  return namespaceEpochs.get(ns) ?? 0
}

function bumpNamespaceEpoch(ns: string): void {
  namespaceEpochs.set(ns, getNamespaceEpoch(ns) + 1)
}

function getKeyEpoch(key: string): number {
  return keyEpochs.get(key) ?? 0
}

function bumpKeyEpoch(key: string): void {
  const next = getKeyEpoch(key) + 1
  keyEpochs.delete(key)
  keyEpochs.set(key, next)
  if (keyEpochs.size > MAX_KEY_EPOCHS) {
    const oldest = keyEpochs.keys().next().value
    if (oldest !== undefined) keyEpochs.delete(oldest)
  }
}

function selectPool(key: string): { map: Map<string, CacheEntry<unknown>>; max: number } {
  if (key.startsWith('media:meta:')) {
    return { map: mediaMetaEntries, max: MAX_MEDIA_META_ENTRIES }
  }
  if (key.startsWith('history:') || key.startsWith('content:suggest:')) {
    return { map: ephemeralEntries, max: MAX_EPHEMERAL_ENTRIES }
  }
  if (
    key.startsWith('content:detail:') ||
    key.startsWith('content:search:') ||
    key.startsWith('content:related:') ||
    key.startsWith('content:prevnext:') ||
    key.startsWith('content:series:') ||
    key.startsWith('content:sitemap:') ||
    key.startsWith('content:feed:') ||
    key.startsWith('comments:')
  ) {
    return { map: heavyEntries, max: MAX_HEAVY_ENTRIES }
  }
  return { map: genericEntries, max: MAX_GENERIC_ENTRIES }
}

function prunePool(map: Map<string, CacheEntry<unknown>>, max: number, now: number): void {
  for (const [k, entry] of map) {
    const hardExpire = entry.staleUntil ?? entry.expiresAt
    if (hardExpire <= now) {
      map.delete(k)
    }
  }
  while (map.size > max) {
    const oldestKey = map.keys().next().value
    if (oldestKey === undefined) break
    map.delete(oldestKey)
  }
}

function sweepExpiredIfDue(now: number): void {
  if (now - store.lastSweepAt < EXPIRED_SWEEP_INTERVAL_MS) return
  store.lastSweepAt = now
  prunePool(genericEntries, MAX_GENERIC_ENTRIES, now)
  prunePool(heavyEntries, MAX_HEAVY_ENTRIES, now)
  prunePool(ephemeralEntries, MAX_EPHEMERAL_ENTRIES, now)
  prunePool(mediaMetaEntries, MAX_MEDIA_META_ENTRIES, now)
}

/**
 * 通用短时进程内 LRU 缓存（带并发 in-flight 去重与 SWR 后台平滑刷新），
 * 用于首页/频道公开列表、详情页与相关推荐、分类标签、评论首页、受保护媒体元数据、未读通知数等热点只读查询。
 */
export function peekCachedValue<T>(key: string): T | undefined {
  const now = Date.now()
  const { map } = selectPool(key)
  const existing = map.get(key) as CacheEntry<T> | undefined
  if (!existing) return undefined
  if (existing.expiresAt > now) {
    map.delete(key)
    map.set(key, existing)
    return existing.data
  }
  return undefined
}

export function setCachedValue<T>(
  key: string,
  data: T,
  ttlMs: number,
  options?: { staleWhileRevalidateMs?: number },
): void {
  const now = Date.now()
  const { map, max } = selectPool(key)
  const swrMs = options?.staleWhileRevalidateMs ?? ttlMs * 2
  map.delete(key)
  map.set(key, {
    data,
    expiresAt: now + ttlMs,
    staleUntil: swrMs > 0 ? now + ttlMs + swrMs : now + ttlMs,
  })
  if (map.size > max) {
    prunePool(map, max, now)
  }
}

export async function getCachedOrCompute<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  options?: { staleWhileRevalidateMs?: number },
): Promise<T> {
  const now = Date.now()
  sweepExpiredIfDue(now)

  const { map, max } = selectPool(key)
  const swrMs = options?.staleWhileRevalidateMs ?? ttlMs * 2
  const existing = map.get(key) as CacheEntry<T> | undefined

  if (existing && existing.expiresAt > now) {
    // True LRU：命中时刷新到队尾，防止高频热点（如首页/分类列表）被冷门查询挤出
    map.delete(key)
    map.set(key, existing)
    return existing.data
  }

  const startRefresh = (): Promise<T> => {
    const existingPending = genericInFlight.get(key) as Promise<T> | undefined
    if (existingPending) return existingPending

    const ns = getNamespace(key)
    const nsEpochAtStart = getNamespaceEpoch(ns)
    const keyEpochAtStart = getKeyEpoch(key)
    const promise = loader()
      .then((data) => {
        // 仅在所属命名空间与当前 key 均未发生主动失效时才回写，避免误伤其他并发缓存
        if (getNamespaceEpoch(ns) === nsEpochAtStart && getKeyEpoch(key) === keyEpochAtStart) {
          const finishedAt = Date.now()
          map.delete(key)
          map.set(key, {
            data,
            expiresAt: finishedAt + ttlMs,
            staleUntil: swrMs > 0 ? finishedAt + ttlMs + swrMs : finishedAt + ttlMs,
          })
          if (map.size > max) {
            prunePool(map, max, finishedAt)
          }
        }
        return data
      })
      .finally(() => {
        if (genericInFlight.get(key) === promise) {
          genericInFlight.delete(key)
        }
      })

    genericInFlight.set(key, promise)
    return promise
  }

  // SWR 命中：缓存刚过软过期线但仍在宽限期内，先立即返回旧数据并在后台静默刷新，消除周期性冷过期抖动
  if (existing && existing.staleUntil && existing.staleUntil > now) {
    map.delete(key)
    map.set(key, existing)
    void startRefresh().catch(() => {
      // 后台刷新偶发失败时保留当前旧值，等待下次请求重试
    })
    return existing.data
  }

  return startRefresh()
}

function invalidateCacheByPrefix(prefix: string): void {
  const ns = getNamespace(prefix)
  bumpNamespaceEpoch(ns)
  for (const pool of [genericEntries, heavyEntries, ephemeralEntries, mediaMetaEntries]) {
    for (const key of pool.keys()) {
      if (key.startsWith(prefix)) {
        pool.delete(key)
      }
    }
  }
  for (const key of genericInFlight.keys()) {
    if (key.startsWith(prefix)) {
      genericInFlight.delete(key)
    }
  }
}

/**
 * 软失效：保留短时 SWR 宽限期，避免单篇内容编辑瞬间清光全站缓存导致冷回源风暴。
 */
function softInvalidateCacheByPrefix(prefix: string, graceMs = 15_000): void {
  const now = Date.now()
  const ns = getNamespace(prefix)
  bumpNamespaceEpoch(ns)
  for (const pool of [genericEntries, heavyEntries, ephemeralEntries]) {
    for (const [key, entry] of pool.entries()) {
      if (key.startsWith(prefix)) {
        entry.expiresAt = 0
        entry.staleUntil = Math.max(entry.staleUntil ?? 0, now + graceMs)
      }
    }
  }
  for (const key of genericInFlight.keys()) {
    if (key.startsWith(prefix)) {
      genericInFlight.delete(key)
    }
  }
}

export function invalidateContentListCache(): void {
  softInvalidateCacheByPrefix('content:')
  softInvalidateCacheByPrefix('creator:directory:')
}

export function invalidateSystemIntegrationsCache(): void {
  const key = 'system:integrations'
  bumpKeyEpoch(key)
  genericEntries.delete(key)
  genericInFlight.delete(key)
}

export function invalidatePlansCache(): void {
  invalidateCacheByPrefix('plans:')
}

export function invalidateAdminSearchStatsCache(): void {
  invalidateCacheByPrefix('admin:search-stats:')
}

export function invalidateAdminAnalyticsCache(): void {
  invalidateCacheByPrefix('admin:analytics:')
  invalidateCacheByPrefix('admin:overview')
}

export function invalidateSeriesCache(): void {
  invalidateCacheByPrefix('content:series:')
  invalidateCacheByPrefix('content:shortlink:c:')
  invalidateCacheByPrefix('content:sitemap:')
}

export function invalidateContentDetailCache(targetType: string, slug?: string | null): void {
  if (slug) {
    const key = `content:detail:${targetType}:${slug}`
    bumpKeyEpoch(key)
    heavyEntries.delete(key)
    genericInFlight.delete(key)
    return
  }
  invalidateCacheByPrefix(`content:detail:${targetType}:`)
}

export function invalidateCommentsCache(targetType?: string | null, targetId?: number | null): void {
  if (targetType && typeof targetId === 'number' && Number.isFinite(targetId)) {
    const prefix = `comments:${targetType}:${targetId}:`
    for (const key of heavyEntries.keys()) {
      if (key.startsWith(prefix)) {
        bumpKeyEpoch(key)
        heavyEntries.delete(key)
      }
    }
    for (const key of genericInFlight.keys()) {
      if (key.startsWith(prefix)) {
        bumpKeyEpoch(key)
        genericInFlight.delete(key)
      }
    }
    return
  }
  invalidateCacheByPrefix('comments:')
}

export function invalidateTaxonomyListCache(): void {
  invalidateCacheByPrefix('taxlist:')
  invalidateTaxonomyStatsCache()
}

export function invalidateUnreadCountCache(userId?: number | null): void {
  if (typeof userId === 'number' && Number.isFinite(userId)) {
    const key = `unread:${userId}`
    bumpKeyEpoch(key)
    genericEntries.delete(key)
    genericInFlight.delete(key)
    return
  }
  invalidateCacheByPrefix('unread:')
}

export function invalidateUserHistoryCache(userId?: number | null): void {
  if (typeof userId === 'number' && Number.isFinite(userId)) {
    const prefix = `history:${userId}:`
    for (const key of ephemeralEntries.keys()) {
      if (key.startsWith(prefix)) {
        bumpKeyEpoch(key)
        ephemeralEntries.delete(key)
      }
    }
    for (const key of genericInFlight.keys()) {
      if (key.startsWith(prefix)) {
        bumpKeyEpoch(key)
        genericInFlight.delete(key)
      }
    }
    return
  }
  invalidateCacheByPrefix('history:')
}

export function invalidateFollowingPingCache(userId?: number | null): void {
  if (typeof userId === 'number' && Number.isFinite(userId)) {
    const key = `following:ping:${userId}`
    bumpKeyEpoch(key)
    genericEntries.delete(key)
    genericInFlight.delete(key)
    return
  }
  invalidateCacheByPrefix('following:')
}

export function invalidateCreatorProfileCache(userId?: number | null): void {
  if (typeof userId === 'number' && Number.isFinite(userId)) {
    const key = `creator:profile:${userId}`
    bumpKeyEpoch(key)
    genericEntries.delete(key)
    genericInFlight.delete(key)
    return
  }
  invalidateCacheByPrefix('creator:')
}

export function invalidateMediaMetaCache(filename?: string | null, mediaId?: number | null): void {
  if (filename || (typeof mediaId === 'number' && Number.isInteger(mediaId) && mediaId > 0)) {
    if (filename) {
      for (const key of [`media:meta:${filename}`, `media:meta:access:${filename}`]) {
        bumpKeyEpoch(key)
        mediaMetaEntries.delete(key)
        genericInFlight.delete(key)
      }
    }
    if (typeof mediaId === 'number' && Number.isInteger(mediaId) && mediaId > 0) {
      const idKey = `media:meta:id:${mediaId}`
      bumpKeyEpoch(idKey)
      mediaMetaEntries.delete(idKey)
      genericInFlight.delete(idKey)
    }
    return
  }
  invalidateCacheByPrefix('media:meta:')
}

export function invalidateAllRuntimeCaches(): void {
  store.siteSettingsEpoch += 1
  store.siteSettingsEntry = null
  store.siteSettingsInFlight = null
  store.taxonomyStatsEpoch += 1
  taxonomyStatsEntries.clear()
  taxonomyStatsInFlight.clear()
  genericEntries.clear()
  heavyEntries.clear()
  ephemeralEntries.clear()
  mediaMetaEntries.clear()
  genericInFlight.clear()
  for (const ns of namespaceEpochs.keys()) {
    bumpNamespaceEpoch(ns)
  }
  keyEpochs.clear()
}
