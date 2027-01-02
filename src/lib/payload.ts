import config from '@payload-config'
import { headers } from 'next/headers'
import { getPayload, type Where } from 'payload'
import { cache } from 'react'

import {
  extractJwtSessionVersionFromHeaders,
  isVipOrAdminUser,
  verifyPayloadJwtFromHeaders,
} from '@/access/roles'
import {
  getCachedOrCompute,
  getSiteSettingsCacheEntry,
  getSiteSettingsEpoch,
  getSiteSettingsInFlight,
  invalidateSiteSettingsCache,
  peekCachedValue,
  setCachedValue,
  setSiteSettingsCacheEntry,
  setSiteSettingsInFlight,
} from '@/lib/runtimeCache'
import { createPresignedS3GetUrl, isS3SignedUrlEnabled } from '@/lib/s3Presign'
import {
  DEFAULT_MOBILE_BOTTOM_NAV_ITEMS,
  applyChannelLabelToHref,
  mergeHeaderNavItems,
  sanitizeMobileBottomNavItems,
  sanitizeNavItems,
  type BottomNavTab,
  type ChannelLabelOverrides,
  type NavItem,
} from '@/lib/navigation'
import { sanitizeHref } from '@/lib/url'
import { getAccountBanStatus } from '@/lib/userRestrictions'
import type {
  AccessLevel,
  Article,
  Category,
  Gallery,
  Media,
  SiteSetting,
  Tag,
  TargetCollection,
  User,
  Video,
  ViewHistoryItem,
} from '@/payload-types'

export function getServerUrl(): string {
  return (process.env.SERVER_URL || process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000').replace(/\/+$/, '')
}

export async function getPayloadClient() {
  return getPayload({ config })
}

/**
 * 定时发布统一过滤条件：仅返回已发布且发布时间为空或已到达当前时间的内容
 */
export function getPublishedWhere(nowIso = new Date().toISOString()): Where {
  return {
    and: [
      { status: { equals: 'published' } },
      {
        or: [
          { publishedAt: { exists: false } },
          { publishedAt: { less_than_equal: nowIso } },
        ],
      },
    ],
  }
}

export function isDocScheduledForFuture(doc: { publishedAt?: string | null } | null | undefined): boolean {
  if (!doc?.publishedAt) return false
  const ms = new Date(doc.publishedAt).getTime()
  return Number.isFinite(ms) && ms > Date.now()
}

const DEFAULT_SITE_SETTINGS: SiteSetting = {
  id: 0,
  siteName: 'DCLILI',
  logoText: 'DC',
  siteTagline: '视频、高清图集与深度文章综合内容平台',
  announcement: '',
  announcementLink: '',
  heroTitle: '视频、高清图集与深度文章',
  heroDescription: '一站式聚合多形态内容，支持 HLS 流媒体播放、全屏图集灯箱与移动端舒适阅读。',
  homeHeroVideo: null,
  homeHeroGalleries: [],
  homeFeaturedVideos: [],
  homeHotGalleries: [],
  homeFeaturedArticles: [],
  headerNavItems: [],
  mobileBottomNavItems: [],
  heroBanners: [],
  hotSearchKeywords: '',
  footerText: '视频 / 图集 / 文章综合内容平台',
  allowRegistration: true,
  requireEmailVerification: false,
  commentRequireApproval: false,
  allowUserSubmissions: true,
  allowComments: true,
  blockedEmailDomains: '',
  commentBlockedWords: '',
  vipDailyZipDownloadLimit: 20,
  seoHomeTitle: '',
  seoPhotosTitle: '',
  seoPhotosDescription: '',
  seoVideosTitle: '',
  seoVideosDescription: '',
  seoArticlesTitle: '',
  seoArticlesDescription: '',
  seoSeriesTitle: '',
  seoSeriesDescription: '',
  photosLabel: '',
  videosLabel: '',
  articlesLabel: '',
  seoDefaultImage: null,
  seoDefaultDescription: '',
  seoTitleSuffix: '',
  seoNoindex: false,
  seoDefaultKeywords: '',
  googleSiteVerification: '',
  bingSiteVerification: '',
  baiduSiteVerification: '',
  yandexSiteVerification: '',
  indexNowKey: '',
  twitterHandle: '',
  telegramChannel: '',
  instagramUrl: '',
  socialOtherUrls: '',
  umamiScriptUrl: '',
  umamiWebsiteId: '',
  googleAnalyticsId: '',
  cloudflareBeaconToken: '',
  clarityProjectId: '',
  baiduTongjiId: '',
  imageAutoCompress: true,
  imageMaxDimension: 2400,
  imageWebpQuality: 80,
  imageKeepOriginal: false,
  deleteImportArchiveAfterSuccess: true,
  bulkImportDuplicateStrategy: 'skip',
  maintenanceMode: false,
  maintenanceTitle: '',
  maintenanceMessage: '',
  maintenanceEta: '',
  maintenanceContactLabel: '',
  maintenanceContactUrl: '',
}

const SITE_SETTINGS_CACHE_TTL_MS = 60_000

export { invalidateSiteSettingsCache }

export function extractRelationId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value
  if (value && typeof value === 'object' && 'id' in value) {
    const id = Number((value as { id?: unknown }).id)
    if (Number.isInteger(id) && id > 0) return id
  }
  return null
}

export function extractRelationIds(items: unknown): number[] {
  if (!Array.isArray(items)) return []
  const ids: number[] = []
  const seen = new Set<number>()
  for (const item of items) {
    const id = extractRelationId(item)
    if (id !== null && !seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  }
  return ids
}

export function getDefaultPinnedLatestSort(): string[] {
  return ['-isPinned', '-pinOrder', '-publishedAt']
}

async function hydrateMediaByIds(ids: Iterable<number>): Promise<Map<number, Media>> {
  const uniqueIds = Array.from(new Set(ids)).filter((id) => Number.isInteger(id) && id > 0)
  const mediaMap = new Map<number, Media>()
  if (uniqueIds.length === 0) return mediaMap

  const missedIds: number[] = []
  for (const id of uniqueIds) {
    const cached = peekCachedValue<Media | null>(`media:meta:id:${id}`)
    if (cached !== undefined) {
      if (cached) mediaMap.set(id, cached)
    } else {
      missedIds.push(id)
    }
  }

  if (missedIds.length > 0) {
    const payload = await getPayloadClient()
    const mediaRes = await payload.find({
      collection: 'media',
      where: { id: { in: missedIds } },
      limit: missedIds.length,
      pagination: false,
      depth: 0,
      select: {
        url: true,
        filename: true,
        alt: true,
        width: true,
        height: true,
        accessLevel: true,
        prefix: true,
        sizes: true,
      } as never,
      overrideAccess: true,
    })
    for (const m of mediaRes.docs as Media[]) {
      mediaMap.set(m.id, m)
      setCachedValue(`media:meta:id:${m.id}`, m, 120_000, { staleWhileRevalidateMs: 300_000 })
    }
    for (const id of missedIds) {
      if (!mediaMap.has(id)) {
        setCachedValue(`media:meta:id:${id}`, null, 60_000, { staleWhileRevalidateMs: 120_000 })
      }
    }
  }

  return mediaMap
}

async function loadSiteSettingsFromDb(epochAtStart: number): Promise<SiteSetting> {
  try {
    const payload = await getPayloadClient()
    // 使用 depth: 0 避免把首页推荐关联的完整图集 images[] 与文章富文本 content 拖入全站设置缓存，
    // 仅按需轻量补全导航分类与封面媒体对象
    const settings = (await payload.findGlobal({
      slug: 'site-settings',
      depth: 0,
    })) as SiteSetting | null

    if (!settings) return DEFAULT_SITE_SETTINGS

    let headerNavItems = settings.headerNavItems || []
    let mobileBottomNavItems = settings.mobileBottomNavItems || []
    let heroBanners = settings.heroBanners || []
    let seoDefaultImage = settings.seoDefaultImage ?? null

    const hasUnpopulatedNavCategory =
      headerNavItems.some(
        (item) =>
          typeof item?.category === 'number' ||
          (Array.isArray(item?.children) && item.children.some((c) => typeof c?.category === 'number')),
      ) || mobileBottomNavItems.some((item) => typeof item?.category === 'number')

    const mediaIdsToHydrate = new Set<number>()
    if (typeof seoDefaultImage === 'number' && seoDefaultImage > 0) {
      mediaIdsToHydrate.add(seoDefaultImage)
    }
    for (const banner of heroBanners) {
      if (typeof banner?.image === 'number' && banner.image > 0) {
        mediaIdsToHydrate.add(banner.image)
      }
    }

    const [cats, mediaMap] = await Promise.all([
      hasUnpopulatedNavCategory ? getCachedCategories().catch(() => []) : Promise.resolve([] as Category[]),
      mediaIdsToHydrate.size > 0 ? hydrateMediaByIds(mediaIdsToHydrate).catch(() => new Map<number, Media>()) : Promise.resolve(new Map<number, Media>()),
    ])

    if (hasUnpopulatedNavCategory && cats.length > 0) {
      const catById = new Map<number, Category>()
      for (const c of cats) catById.set(c.id, c)
      const resolveCat = (ref: number | Category | null | undefined) =>
        typeof ref === 'number' ? (catById.get(ref) ?? ref) : ref

      headerNavItems = headerNavItems.map((item) => ({
        ...item,
        category: resolveCat(item.category),
        ...(Array.isArray(item.children)
          ? {
              children: item.children.map((c) => ({
                ...c,
                category: resolveCat(c.category),
              })),
            }
          : {}),
      }))
      mobileBottomNavItems = mobileBottomNavItems.map((item) => ({
        ...item,
        category: resolveCat(item.category),
      }))
    }

    if (typeof seoDefaultImage === 'number') {
      seoDefaultImage = mediaMap.get(seoDefaultImage) ?? seoDefaultImage
    }
    if (heroBanners.length > 0 && mediaMap.size > 0) {
      heroBanners = heroBanners.map((banner) => ({
        ...banner,
        image:
          typeof banner.image === 'number'
            ? (mediaMap.get(banner.image) ?? banner.image)
            : banner.image,
      }))
    }

    const normalized: SiteSetting = {
      ...DEFAULT_SITE_SETTINGS,
      ...settings,
      siteName: settings.siteName?.trim() || DEFAULT_SITE_SETTINGS.siteName,
      logoText: settings.logoText?.trim() || DEFAULT_SITE_SETTINGS.logoText,
      siteTagline: settings.siteTagline?.trim() || DEFAULT_SITE_SETTINGS.siteTagline,
      heroTitle: settings.heroTitle?.trim() || DEFAULT_SITE_SETTINGS.heroTitle,
      heroDescription: settings.heroDescription?.trim() || DEFAULT_SITE_SETTINGS.heroDescription,
      homeHeroVideo: extractRelationId(settings.homeHeroVideo),
      homeHeroGalleries: extractRelationIds(settings.homeHeroGalleries).slice(0, 2),
      homeFeaturedVideos: extractRelationIds(settings.homeFeaturedVideos),
      homeHotGalleries: extractRelationIds(settings.homeHotGalleries),
      homeFeaturedArticles: extractRelationIds(settings.homeFeaturedArticles),
      hotSearchKeywords:
        typeof settings.hotSearchKeywords === 'string' && settings.hotSearchKeywords.trim()
          ? settings.hotSearchKeywords.trim()
          : DEFAULT_SITE_SETTINGS.hotSearchKeywords,
      footerText: settings.footerText?.trim() || DEFAULT_SITE_SETTINGS.footerText,
      headerNavItems,
      mobileBottomNavItems,
      heroBanners,
      seoDefaultImage,
      allowRegistration: settings.allowRegistration !== false,
      requireEmailVerification: settings.requireEmailVerification === true,
      commentRequireApproval: settings.commentRequireApproval === true,
      allowUserSubmissions: settings.allowUserSubmissions !== false,
      allowComments: settings.allowComments !== false,
      blockedEmailDomains:
        typeof settings.blockedEmailDomains === 'string' ? settings.blockedEmailDomains : '',
      commentBlockedWords:
        typeof settings.commentBlockedWords === 'string' ? settings.commentBlockedWords : '',
      vipDailyZipDownloadLimit:
        typeof settings.vipDailyZipDownloadLimit === 'number' &&
        Number.isFinite(settings.vipDailyZipDownloadLimit) &&
        settings.vipDailyZipDownloadLimit >= 0
          ? Math.floor(settings.vipDailyZipDownloadLimit)
          : DEFAULT_SITE_SETTINGS.vipDailyZipDownloadLimit,
      seoHomeTitle:
        typeof settings.seoHomeTitle === 'string' ? settings.seoHomeTitle : '',
      seoPhotosTitle:
        typeof settings.seoPhotosTitle === 'string' ? settings.seoPhotosTitle : '',
      seoPhotosDescription:
        typeof settings.seoPhotosDescription === 'string' ? settings.seoPhotosDescription : '',
      seoVideosTitle:
        typeof settings.seoVideosTitle === 'string' ? settings.seoVideosTitle : '',
      seoVideosDescription:
        typeof settings.seoVideosDescription === 'string' ? settings.seoVideosDescription : '',
      seoArticlesTitle:
        typeof settings.seoArticlesTitle === 'string' ? settings.seoArticlesTitle : '',
      seoArticlesDescription:
        typeof settings.seoArticlesDescription === 'string' ? settings.seoArticlesDescription : '',
      seoSeriesTitle:
        typeof settings.seoSeriesTitle === 'string' ? settings.seoSeriesTitle : '',
      seoSeriesDescription:
        typeof settings.seoSeriesDescription === 'string' ? settings.seoSeriesDescription : '',
      photosLabel:
        typeof settings.photosLabel === 'string' ? settings.photosLabel.trim() : '',
      videosLabel:
        typeof settings.videosLabel === 'string' ? settings.videosLabel.trim() : '',
      articlesLabel:
        typeof settings.articlesLabel === 'string' ? settings.articlesLabel.trim() : '',
      seoDefaultDescription:
        typeof settings.seoDefaultDescription === 'string' ? settings.seoDefaultDescription : '',
      seoTitleSuffix:
        typeof settings.seoTitleSuffix === 'string' ? settings.seoTitleSuffix : '',
      seoNoindex: settings.seoNoindex === true,
      bulkImportDuplicateStrategy:
        settings.bulkImportDuplicateStrategy === 'overwrite' ? 'overwrite' : 'skip',
      maintenanceMode: settings.maintenanceMode === true,
      maintenanceTitle:
        typeof settings.maintenanceTitle === 'string' ? settings.maintenanceTitle.trim() : '',
      maintenanceMessage:
        typeof settings.maintenanceMessage === 'string' ? settings.maintenanceMessage : '',
      maintenanceEta: typeof settings.maintenanceEta === 'string' ? settings.maintenanceEta : '',
      maintenanceContactLabel:
        typeof settings.maintenanceContactLabel === 'string'
          ? settings.maintenanceContactLabel.trim()
          : '',
      maintenanceContactUrl:
        typeof settings.maintenanceContactUrl === 'string' ? settings.maintenanceContactUrl.trim() : '',
    }
    setSiteSettingsCacheEntry(normalized, SITE_SETTINGS_CACHE_TTL_MS, undefined, epochAtStart)
    return normalized
  } catch {
    return getSiteSettingsCacheEntry<SiteSetting>()?.data ?? DEFAULT_SITE_SETTINGS
  }
}

export const getSiteSettings = cache(async (): Promise<SiteSetting> => {
  const now = Date.now()
  const cached = getSiteSettingsCacheEntry<SiteSetting>()
  if (cached && cached.expiresAt > now) {
    return cached.data
  }
  const startRefresh = (): Promise<SiteSetting> => {
    const inFlight = getSiteSettingsInFlight<SiteSetting>()
    if (inFlight) return inFlight
    const epochAtStart = getSiteSettingsEpoch()
    const promise = loadSiteSettingsFromDb(epochAtStart).finally(() => {
      if (getSiteSettingsInFlight<SiteSetting>() === promise) {
        setSiteSettingsInFlight(null)
      }
    })
    setSiteSettingsInFlight(promise)
    return promise
  }
  // SWR：刚过软过期线时先立即返回旧配置，后台静默刷新，消除整站周期性卡顿
  if (cached && cached.staleUntil && cached.staleUntil > now) {
    void startRefresh().catch(() => {
      // 后台刷新偶发失败时继续沿用旧缓存
    })
    return cached.data
  }
  return startRefresh()
})

const getCurrentUserCached = cache(async (): Promise<User | null> => {
  try {
    const requestHeaders = await headers()
    const { present, payload: jwtPayload } = verifyPayloadJwtFromHeaders(requestHeaders)
    // 匿名游客或签名无效/过期令牌直接短路返回 null，跳过 payload.auth() 全集合权限计算
    if (!present || !jwtPayload || jwtPayload.collection !== 'users' || !jwtPayload.id) {
      return null
    }
    const userId = Number(jwtPayload.id)
    if (!Number.isInteger(userId) || userId <= 0) {
      return null
    }

    const payload = await getPayloadClient()
    const typedUser = (await payload
      .findByID({
        collection: 'users',
        id: userId,
        depth: 0,
        select: {
          email: true,
          nickname: true,
          bio: true,
          avatar: true,
          role: true,
          vipExpiresAt: true,
          followersCount: true,
          emailVerified: true,
          emailVerifiedAt: true,
          sessionVersion: true,
          bannedUntil: true,
          commentBannedUntil: true,
          submitBannedUntil: true,
          lockUntil: true,
          sessions: true,
          createdAt: true,
          updatedAt: true,
        } as never,
        overrideAccess: true,
      })
      .catch(() => null)) as (User & {
      lockUntil?: string | null
      sessions?: Array<{ id?: string; expiresAt?: string | null }> | null
    }) | null
    if (!typedUser) return null

    // 校验 Payload 原生 sid 会话（若令牌携带 sid，要求该会话仍在有效期内）
    if (jwtPayload.sid) {
      const sessions = Array.isArray(typedUser.sessions) ? typedUser.sessions : []
      const matchedSession = sessions.find((s) => s?.id === jwtPayload.sid)
      if (!matchedSession) {
        return null
      }
      if (matchedSession.expiresAt) {
        const expMs = Date.parse(matchedSession.expiresAt)
        if (Number.isFinite(expMs) && expMs <= Date.now()) {
          return null
        }
      }
    }

    // 已封禁/锁定的账号立即失效会话（支持 bannedUntil 与旧版 lockUntil）
    if (getAccountBanStatus(typedUser).active) {
      return null
    }
    const lockUntilRaw = typedUser.lockUntil
    if (lockUntilRaw) {
      const lockMs = Date.parse(lockUntilRaw)
      if (Number.isFinite(lockMs) && lockMs > Date.now()) {
        return null
      }
    }

    // 校验 sessionVersion：修改或重置密码后，旧设备持有的历史 JWT（Cookie 或 Authorization 头）自动失效
    const dbSessionVersion = Number(typedUser.sessionVersion ?? 0)
    if (dbSessionVersion > 0) {
      const tokenVersion = Number(jwtPayload.sessionVersion ?? 0)
      if (!Number.isFinite(tokenVersion) || tokenVersion !== dbSessionVersion) {
        return null
      }
    }

    // 开启注册邮箱验证时，未验证邮箱的非管理员会话拒绝放行
    if (typedUser.role !== 'admin' && typedUser.emailVerified === false) {
      const settings = await getSiteSettings()
      if (settings.requireEmailVerification) {
        return null
      }
    }

    return typedUser as User
  } catch {
    return null
  }
})

export async function getCurrentUser(): Promise<User | null> {
  return getCurrentUserCached()
}

export function hasVipAccess(user: User | null | undefined): boolean {
  return isVipOrAdminUser(user)
}

/**
 * 计算定时 VIP 的剩余有效天数（仅对有到期时间的 VIP 返回正整数，永久 VIP / 管理员 / 已过期返回 null）
 */
export function getVipRemainingDays(user: User | null | undefined): number | null {
  if (!user || user.role !== 'vip' || !user.vipExpiresAt) return null
  const expiresMs = new Date(user.vipExpiresAt).getTime()
  if (!Number.isFinite(expiresMs)) return null
  const diffMs = expiresMs - Date.now()
  if (diffMs <= 0) return null
  return Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)))
}

/**
 * 统一构造列表页「VIP / 免费」权限筛选条件，兼容历史 accessLevel 为空但存在 isVip 字段的旧数据。
 */
export function buildAccessFilterWhere(activeAccess: 'all' | 'free' | 'vip'): Where | null {
  if (activeAccess === 'vip') {
    return {
      or: [
        { accessLevel: { equals: 'vip' } },
        {
          and: [
            { accessLevel: { exists: false } },
            { isVip: { equals: true } },
          ],
        },
      ],
    }
  }
  if (activeAccess === 'free') {
    return {
      or: [
        { accessLevel: { equals: 'public' } },
        { accessLevel: { equals: 'login' } },
        {
          and: [
            { accessLevel: { exists: false } },
            {
              or: [
                { isVip: { equals: false } },
                { isVip: { exists: false } },
              ],
            },
          ],
        },
      ],
    }
  }
  return null
}

export function resolveAccessLevel(doc: {
  accessLevel?: AccessLevel | null
  isVip?: boolean | null
}): AccessLevel {
  if (doc.accessLevel === 'vip' || doc.accessLevel === 'login' || doc.accessLevel === 'public') {
    return doc.accessLevel
  }
  return doc.isVip ? 'vip' : 'public'
}

export function canAccessContent(
  doc: { accessLevel?: AccessLevel | null; isVip?: boolean | null },
  user: User | null | undefined,
): { allowed: boolean; reason: 'ok' | 'login_required' | 'vip_required' } {
  const level = resolveAccessLevel(doc)
  if (level === 'public') return { allowed: true, reason: 'ok' }
  if (level === 'login') {
    return user ? { allowed: true, reason: 'ok' } : { allowed: false, reason: 'login_required' }
  }
  return hasVipAccess(user)
    ? { allowed: true, reason: 'ok' }
    : { allowed: false, reason: 'vip_required' }
}

export function getDisplayName(user: number | User | null | undefined): string {
  if (!user || typeof user === 'number') return '匿名用户'
  return user.nickname?.trim() || user.email.split('@')[0] || '用户'
}

export function getMediaUrl(
  media: number | Media | null | undefined,
  preferredSize: 'thumbnail' | 'card' | 'large' | 'original' = 'card',
  options?: { directPresign?: boolean },
): string | null {
  if (!media || typeof media === 'number') return null

  const isProtected =
    media.accessLevel === 'vip' || media.accessLevel === 'login' || media.accessLevel === 'private'

  if (isProtected && isS3SignedUrlEnabled()) {
    const targetFilename =
      preferredSize !== 'original'
        ? media.sizes?.[preferredSize]?.filename || media.filename
        : media.filename ||
          media.sizes?.large?.filename ||
          media.sizes?.card?.filename ||
          media.sizes?.thumbnail?.filename
    if (targetFilename) {
      if (options?.directPresign) {
        const mediaPrefix = (media as Media & { prefix?: string | null }).prefix
        const prefix =
          typeof mediaPrefix === 'string' && mediaPrefix.trim()
            ? `${mediaPrefix.replace(/^\/+|\/+$/g, '')}/`
            : ''
        const signed = createPresignedS3GetUrl(`${prefix}${targetFilename}`)
        if (signed) return signed
      }
      return `/site-api/media/signed/${encodeURIComponent(targetFilename)}`
    }
  }

  if (preferredSize !== 'original') {
    const sized = media.sizes?.[preferredSize]?.url
    if (sized) return sized
  }

  return media.url || media.sizes?.large?.url || media.sizes?.card?.url || media.sizes?.thumbnail?.url || null
}

/**
 * 解析媒体 URL（同时兼容已填充的 Media 对象与仅含数字 ID 的关联字段，如 payload.auth() 返回的 user.avatar）。
 * 使用进程内 media:meta 缓存池，修改或删除媒体时由 Media hooks 自动失效。
 */
export async function resolveMediaUrl(
  media: number | Media | null | undefined,
  preferredSize: 'thumbnail' | 'card' | 'large' | 'original' = 'card',
  options?: { directPresign?: boolean },
): Promise<string | null> {
  if (!media) return null
  if (typeof media !== 'number') {
    return getMediaUrl(media, preferredSize, options)
  }
  if (!Number.isInteger(media) || media <= 0) return null
  try {
    const doc = await getCachedOrCompute(
      `media:meta:id:${media}`,
      120_000,
      async () => {
        const payload = await getPayloadClient()
        return (await payload
          .findByID({
            collection: 'media',
            id: media,
            depth: 0,
            select: { url: true, filename: true, accessLevel: true, prefix: true, sizes: true } as never,
            overrideAccess: true,
          })
          .catch(() => null)) as Media | null
      },
      { staleWhileRevalidateMs: 300_000 },
    )
    return getMediaUrl(doc, preferredSize, options)
  } catch {
    return null
  }
}

export function getMediaAlt(media: number | Media | null | undefined, fallback = ''): string {
  if (!media || typeof media === 'number') return fallback
  return media.alt || media.filename || fallback
}

export function extractCategories(items: (number | Category)[] | null | undefined): Category[] {
  if (!items) return []
  return items.filter((item): item is Category => typeof item !== 'number' && Boolean(item?.slug))
}

export function extractTags(items: (number | Tag)[] | null | undefined): Tag[] {
  if (!items) return []
  return items.filter((item): item is Tag => typeof item !== 'number' && Boolean(item?.slug))
}

const DATE_FORMATTER_ZH = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const DATETIME_FORMATTER_ZH = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatDate(dateString: string | null | undefined): string {
  if (!dateString) return ''
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return ''
  return DATE_FORMATTER_ZH.format(date)
}

export function formatDateTime(dateString: string | null | undefined): string {
  if (!dateString) return ''
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return ''
  return DATETIME_FORMATTER_ZH.format(date)
}

export async function getUserEngagementState(
  userId: number | null | undefined,
  targetType: TargetCollection,
  targetId: number,
  authorId?: number | null,
) {
  if (!userId) {
    return { liked: false, bookmarked: false, following: false }
  }

  const payload = await getPayloadClient()
  const uniqueTargetKey = `${userId}:${targetType}:${targetId}`

  const [likeRes, bookmarkRes, followRes] = await Promise.all([
    payload.find({
      collection: 'likes',
      where: { uniqueKey: { equals: uniqueTargetKey } },
      limit: 1,
      pagination: false,
      depth: 0,
      select: { id: true } as never,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'bookmarks',
      where: { uniqueKey: { equals: uniqueTargetKey } },
      limit: 1,
      pagination: false,
      depth: 0,
      select: { id: true } as never,
      overrideAccess: true,
    }),
    authorId && authorId !== userId
      ? payload.find({
          collection: 'follows',
          where: { uniqueKey: { equals: `${userId}:${authorId}` } },
          limit: 1,
          pagination: false,
          depth: 0,
          select: { id: true } as never,
          overrideAccess: true,
        })
      : Promise.resolve({ docs: [] }),
  ])

  return {
    liked: likeRes.docs.length > 0,
    bookmarked: bookmarkRes.docs.length > 0,
    following: followRes.docs.length > 0,
  }
}

export function parseHotSearchKeywords(raw?: string | null): string[] {
  const source = typeof raw === 'string' && raw.trim().length > 0 ? raw : ''
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of source.split(/[,，、\n]+/)) {
    const term = part.trim()
    if (!term || seen.has(term)) continue
    seen.add(term)
    result.push(term)
    if (result.length >= 12) break
  }
  return result
}

export function safeDecodeSlug(rawSlug: string): string | null {
  try {
    return decodeURIComponent(rawSlug)
  } catch {
    return null
  }
}

export function resolveChannelLabels(settings: Partial<SiteSetting>): {
  photos: string
  videos: string
  articles: string
  overrides: ChannelLabelOverrides
} {
  const photosCustom = typeof settings.photosLabel === 'string' ? settings.photosLabel.trim() : ''
  const videosCustom = typeof settings.videosLabel === 'string' ? settings.videosLabel.trim() : ''
  const articlesCustom = typeof settings.articlesLabel === 'string' ? settings.articlesLabel.trim() : ''
  return {
    photos: photosCustom || '写真',
    videos: videosCustom || '视频',
    articles: articlesCustom || '文章',
    overrides: {
      ...(photosCustom ? { photos: photosCustom } : {}),
      ...(videosCustom ? { videos: videosCustom } : {}),
      ...(articlesCustom ? { articles: articlesCustom } : {}),
    },
  }
}

export function resolveHeaderNavItems(
  settings: SiteSetting,
  categorySlugById?: ReadonlyMap<number, string>,
): NavItem[] {
  const raw = Array.isArray(settings.headerNavItems) ? settings.headerNavItems : []
  const cleaned = sanitizeNavItems(raw, 12, 16, categorySlugById)
  const { overrides } = resolveChannelLabels(settings)
  return mergeHeaderNavItems(cleaned, 12, overrides)
}

export function resolveMobileBottomNavItems(
  settings: SiteSetting,
  categorySlugById?: ReadonlyMap<number, string>,
): BottomNavTab[] {
  const raw = Array.isArray(settings.mobileBottomNavItems) ? settings.mobileBottomNavItems : []
  const cleaned = sanitizeMobileBottomNavItems(raw, 6, categorySlugById)
  const { overrides } = resolveChannelLabels(settings)
  if (cleaned.length > 0) {
    return cleaned.map((tab) => ({
      ...tab,
      label: applyChannelLabelToHref(tab.href, tab.label, overrides),
    }))
  }
  return DEFAULT_MOBILE_BOTTOM_NAV_ITEMS.map((tab) => ({
    ...tab,
    label: applyChannelLabelToHref(tab.href, tab.label, overrides),
  }))
}

/**
 * 列表页专用视频查询：仅拉取卡片与筛选所需字段，跳过播放源数组与 SEO 等冗余字段。
 */
const VIDEO_LIST_SELECT = {
  title: true,
  slug: true,
  coverImage: true,
  description: true,
  duration: true,
  quality: true,
  categories: true,
  accessLevel: true,
  isVip: true,
  status: true,
  isPinned: true,
  pinOrder: true,
  publishedAt: true,
  viewCount: true,
  likeCount: true,
  bookmarkCount: true,
  createdAt: true,
  updatedAt: true,
} as const

export async function fetchVideosForList(options: {
  where: Where
  sort?: string | string[]
  limit?: number
  page?: number
  pagination?: boolean
  includeAuthor?: boolean
}) {
  const payload = await getPayloadClient()
  const selectFields = options.includeAuthor
    ? { ...VIDEO_LIST_SELECT, author: true }
    : VIDEO_LIST_SELECT
  const res = await payload.find({
    collection: 'videos',
    where: options.where,
    sort: Array.isArray(options.sort) ? [...options.sort] : options.sort,
    limit: options.limit,
    page: options.page,
    ...(options.pagination === false ? { pagination: false } : {}),
    depth: 1,
    select: selectFields as never,
  })
  return {
    ...res,
    docs: res.docs as Video[],
  }
}

/**
 * 列表页专用文章查询：跳过体积庞大的富文本 content 正文与 SEO 字段，显著降低数据库与内存开销。
 */
const ARTICLE_LIST_SELECT = {
  title: true,
  slug: true,
  author: true,
  coverImage: true,
  summary: true,
  categories: true,
  accessLevel: true,
  isVip: true,
  status: true,
  isPinned: true,
  pinOrder: true,
  publishedAt: true,
  viewCount: true,
  likeCount: true,
  bookmarkCount: true,
  createdAt: true,
  updatedAt: true,
} as const

export async function fetchArticlesForList(options: {
  where: Where
  sort?: string | string[]
  limit?: number
  page?: number
  pagination?: boolean
}) {
  const payload = await getPayloadClient()
  const res = await payload.find({
    collection: 'articles',
    where: options.where,
    sort: Array.isArray(options.sort) ? [...options.sort] : options.sort,
    limit: options.limit,
    page: options.page,
    ...(options.pagination === false ? { pagination: false } : {}),
    depth: 1,
    select: ARTICLE_LIST_SELECT as never,
  })
  return {
    ...res,
    docs: res.docs as Article[],
  }
}

/**
 * 列表页专用图集查询：使用 depth: 1 + select 跳过整套 images 大数组关联，
 * 避免 20 套图集把上千张图片 Media 对象全部 JOIN 进内存；
 * 对尚未回填 imageCount 或缺少独立 coverImage 的历史老数据做一次极轻补查。
 */
export async function fetchGalleriesForList(options: {
  where: Where
  sort?: string | string[]
  limit?: number
  page?: number
  pagination?: boolean
  includeAuthor?: boolean
}) {
  const payload = await getPayloadClient()
  const res = await payload.find({
    collection: 'galleries',
    where: options.where,
    sort: Array.isArray(options.sort) ? [...options.sort] : options.sort,
    limit: options.limit,
    page: options.page,
    ...(options.pagination === false ? { pagination: false } : {}),
    depth: 1,
    select: {
      title: true,
      slug: true,
      ...(options.includeAuthor ? { author: true } : {}),
      coverImage: true,
      description: true,
      categories: true,
      galleryType: true,
      accessLevel: true,
      freePreviewCount: true,
      isVip: true,
      status: true,
      isPinned: true,
      pinOrder: true,
      publishedAt: true,
      allowDownload: true,
      imageCount: true,
      viewCount: true,
      likeCount: true,
      bookmarkCount: true,
      createdAt: true,
      updatedAt: true,
    } as never,
  })

  const docs = res.docs as Gallery[]
  const needFallbackIds = docs
    .filter((g) => {
      const missingCount = typeof g.imageCount !== 'number' || g.imageCount <= 0
      const missingCover = !g.coverImage
      return missingCount || missingCover
    })
    .map((g) => g.id)

  if (needFallbackIds.length > 0) {
    const rawFallback = await payload.find({
      collection: 'galleries',
      where: { id: { in: needFallbackIds } },
      limit: needFallbackIds.length,
      pagination: false,
      depth: 0,
      select: {
        images: true,
      } as never,
      overrideAccess: true,
    })

    const countById = new Map<number, number>()
    const firstImgIdByGallery = new Map<number, number>()
    const mediaIdsToFetch = new Set<number>()

    for (const rawDoc of rawFallback.docs as Array<{
      id: number
      images?: Array<{ image?: number | { id?: number } | null }> | null
    }>) {
      const imgs = Array.isArray(rawDoc.images) ? rawDoc.images : []
      countById.set(rawDoc.id, imgs.length)
      const firstRaw = imgs[0]?.image
      const firstId =
        typeof firstRaw === 'number'
          ? firstRaw
          : firstRaw && typeof firstRaw === 'object' && typeof firstRaw.id === 'number'
            ? firstRaw.id
            : null
      if (firstId && firstId > 0) {
        firstImgIdByGallery.set(rawDoc.id, firstId)
      }
    }

    for (const g of docs) {
      if (!g.coverImage) {
        const canPreview =
          resolveAccessLevel(g) === 'public' || Number(g.freePreviewCount ?? 2) > 0
        const firstId = canPreview ? firstImgIdByGallery.get(g.id) : undefined
        if (firstId) mediaIdsToFetch.add(firstId)
      }
    }

    const mediaMap = new Map<number, Media>()
    if (mediaIdsToFetch.size > 0) {
      const missedIds: number[] = []
      for (const id of mediaIdsToFetch) {
        const cached = peekCachedValue<Media | null>(`media:meta:id:${id}`)
        if (cached !== undefined) {
          if (cached) mediaMap.set(id, cached)
        } else {
          missedIds.push(id)
        }
      }
      if (missedIds.length > 0) {
        const mediaRes = await payload.find({
          collection: 'media',
          where: { id: { in: missedIds } },
          limit: missedIds.length,
          pagination: false,
          depth: 0,
          select: {
            url: true,
            filename: true,
            alt: true,
            width: true,
            height: true,
            accessLevel: true,
            prefix: true,
            sizes: true,
          } as never,
          overrideAccess: true,
        })
        for (const m of mediaRes.docs as Media[]) {
          mediaMap.set(m.id, m)
          setCachedValue(`media:meta:id:${m.id}`, m, 120_000, { staleWhileRevalidateMs: 300_000 })
        }
        for (const id of missedIds) {
          if (!mediaMap.has(id)) {
            setCachedValue(`media:meta:id:${id}`, null, 60_000, { staleWhileRevalidateMs: 120_000 })
          }
        }
      }
    }

    for (const g of docs) {
      const fallbackCount = countById.get(g.id)
      if (typeof fallbackCount === 'number' && (!g.imageCount || g.imageCount <= 0)) {
        g.imageCount = fallbackCount
      }
      if (!g.coverImage) {
        const canPreview =
          resolveAccessLevel(g) === 'public' || Number(g.freePreviewCount ?? 2) > 0
        const firstId = canPreview ? firstImgIdByGallery.get(g.id) : undefined
        const firstMedia = firstId ? mediaMap.get(firstId) : undefined
        if (firstMedia) {
          g.coverImage = firstMedia
        }
      }
    }
  }

  return {
    ...res,
    docs,
  }
}

/**
 * 为 depth: 1 查询得到的少量创作者对象批量补全 avatar Media 对象，避免列表查询升到 depth: 2
 */
export async function hydrateCreatorAvatars(creators: User[]): Promise<User[]> {
  const avatarIds = new Set<number>()
  for (const creator of creators) {
    if (typeof creator.avatar === 'number' && creator.avatar > 0) {
      avatarIds.add(creator.avatar)
    }
  }
  if (avatarIds.size === 0) return creators

  const mediaMap = new Map<number, Media>()
  const missedIds: number[] = []
  for (const id of avatarIds) {
    const cached = peekCachedValue<Media | null>(`media:meta:id:${id}`)
    if (cached !== undefined) {
      if (cached) mediaMap.set(id, cached)
    } else {
      missedIds.push(id)
    }
  }

  if (missedIds.length > 0) {
    const payload = await getPayloadClient()
    const mediaRes = await payload.find({
      collection: 'media',
      where: { id: { in: missedIds } },
      limit: missedIds.length,
      pagination: false,
      depth: 0,
      select: {
        url: true,
        filename: true,
        accessLevel: true,
        prefix: true,
        sizes: true,
      } as never,
      overrideAccess: true,
    })
    for (const m of mediaRes.docs as Media[]) {
      mediaMap.set(m.id, m)
      setCachedValue(`media:meta:id:${m.id}`, m, 120_000, { staleWhileRevalidateMs: 300_000 })
    }
    for (const id of missedIds) {
      if (!mediaMap.has(id)) {
        setCachedValue(`media:meta:id:${id}`, null, 60_000, { staleWhileRevalidateMs: 120_000 })
      }
    }
  }

  return creators.map((creator) => {
    if (typeof creator.avatar === 'number') {
      const media = mediaMap.get(creator.avatar)
      if (media) {
        return { ...creator, avatar: media }
      }
    }
    return creator
  })
}


const TAXONOMY_LIST_CACHE_TTL_MS = 180_000

/**
 * 缓存全站分类列表（3 分钟 TTL，分类增删改自动失效），避免首页及所有频道页重复查库
 */
export const getCachedCategories = cache(async (): Promise<Category[]> => {
  return getCachedOrCompute('taxlist:categories', TAXONOMY_LIST_CACHE_TTL_MS, async () => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'categories',
      limit: 100,
      pagination: false,
      sort: ['-isFeatured', '-sortOrder', 'name'],
      depth: 0,
      select: {
        name: true,
        slug: true,
        description: true,
        isFeatured: true,
        sortOrder: true,
        featuredContents: true,
        seoTitle: true,
        seoDescription: true,
        noIndex: true,
      } as never,
    })
    const docs = res.docs as Category[]
    return [...docs].sort(
      (a, b) =>
        Number(b.isFeatured === true) - Number(a.isFeatured === true) ||
        (Number(b.sortOrder ?? 0) || 0) - (Number(a.sortOrder ?? 0) || 0) ||
        a.name.localeCompare(b.name, 'zh-CN'),
    )
  }, { staleWhileRevalidateMs: 300_000 })
})

/**
 * 缓存全站标签列表（3 分钟 TTL，标签增删改自动失效）
 */
export const getCachedTags = cache(async (): Promise<Tag[]> => {
  return getCachedOrCompute('taxlist:tags', TAXONOMY_LIST_CACHE_TTL_MS, async () => {
    const payload = await getPayloadClient()
    const res = await payload.find({
      collection: 'tags',
      limit: 500,
      pagination: false,
      sort: 'name',
      depth: 0,
      select: {
        name: true,
        slug: true,
        description: true,
        isModel: true,
        aliases: true,
        seoTitle: true,
        seoDescription: true,
        noIndex: true,
      } as never,
    })
    return res.docs as Tag[]
  }, { staleWhileRevalidateMs: 300_000 })
})

export type RecentHistoryItem = {
  key: string
  targetType: TargetCollection
  title: string
  href: string
  /** 优先显示所属分类栏目名，无分类时回退为内容类型（写真 / 视频 / 文章） */
  categoryName?: string
  badge: string
  coverUrl: string | null
  lastViewedAt: string
}

/**
 * 获取已登录用户最近浏览的少量内容（用于首页「继续观看 / 最近浏览」快捷条）
 */
export async function getRecentViewHistoryItems(
  userId: number | null | undefined,
  limit = 4,
): Promise<RecentHistoryItem[]> {
  if (!userId) return []
  return getCachedOrCompute(
    `history:${userId}:${limit}`,
    10_000,
    async () => {
  try {
    const payload = await getPayloadClient()
    const histRes = await payload.find({
      collection: 'view-history',
      where: { user: { equals: userId } },
      sort: '-lastViewedAt',
      limit: Math.max(limit * 2, 8),
      pagination: false,
      depth: 0,
      select: { targetType: true, targetId: true, lastViewedAt: true } as never,
      overrideAccess: true,
    })
    const records = histRes.docs as ViewHistoryItem[]
    if (records.length === 0) return []

    const videoIds = new Set<number>()
    const galleryIds = new Set<number>()
    const articleIds = new Set<number>()
    for (const r of records) {
      if (r.targetType === 'videos') videoIds.add(r.targetId)
      else if (r.targetType === 'galleries') galleryIds.add(r.targetId)
      else if (r.targetType === 'articles') articleIds.add(r.targetId)
    }

    const publishedWhere = getPublishedWhere()
    const [videosRes, galleriesRes, articlesRes] = await Promise.all([
      videoIds.size > 0
        ? fetchVideosForList({
            where: { and: [publishedWhere, { id: { in: Array.from(videoIds) } }] },
            limit: videoIds.size,
            pagination: false,
          })
        : Promise.resolve({ docs: [] }),
      galleryIds.size > 0
        ? fetchGalleriesForList({
            where: { and: [publishedWhere, { id: { in: Array.from(galleryIds) } }] },
            limit: galleryIds.size,
            pagination: false,
          })
        : Promise.resolve({ docs: [] }),
      articleIds.size > 0
        ? fetchArticlesForList({
            where: { and: [publishedWhere, { id: { in: Array.from(articleIds) } }] },
            limit: articleIds.size,
            pagination: false,
          })
        : Promise.resolve({ docs: [] }),
    ])

    const videoMap = new Map<number, Video>()
    for (const v of videosRes.docs as Video[]) videoMap.set(v.id, v)
    const galleryMap = new Map<number, Gallery>()
    for (const g of galleriesRes.docs as Gallery[]) galleryMap.set(g.id, g)
    const articleMap = new Map<number, Article>()
    for (const a of articlesRes.docs as Article[]) articleMap.set(a.id, a)

    const items: RecentHistoryItem[] = []
    for (const r of records) {
      if (items.length >= limit) break
      if (r.targetType === 'videos') {
        const v = videoMap.get(r.targetId)
        if (!v) continue
        const categoryName = extractCategories(v.categories)[0]?.name?.trim() || undefined
        items.push({
          key: `videos:${v.id}`,
          targetType: 'videos',
          title: v.title,
          href: `/videos/${encodeURIComponent(v.slug)}`,
          categoryName,
          badge: categoryName || '视频',
          coverUrl: getMediaUrl(v.coverImage, 'thumbnail'),
          lastViewedAt: r.lastViewedAt,
        })
      } else if (r.targetType === 'galleries') {
        const g = galleryMap.get(r.targetId)
        if (!g) continue
        const categoryName = extractCategories(g.categories)[0]?.name?.trim() || undefined
        items.push({
          key: `galleries:${g.id}`,
          targetType: 'galleries',
          title: g.title,
          href: `/photos/${encodeURIComponent(g.slug)}`,
          categoryName,
          badge: categoryName || (g.galleryType === 'portrait' ? '写真' : '图集'),
          coverUrl: getMediaUrl(g.coverImage, 'thumbnail'),
          lastViewedAt: r.lastViewedAt,
        })
      } else if (r.targetType === 'articles') {
        const a = articleMap.get(r.targetId)
        if (!a) continue
        const categoryName = extractCategories(a.categories)[0]?.name?.trim() || undefined
        items.push({
          key: `articles:${a.id}`,
          targetType: 'articles',
          title: a.title,
          href: `/articles/${encodeURIComponent(a.slug)}`,
          categoryName,
          badge: categoryName || '文章',
          coverUrl: getMediaUrl(a.coverImage, 'thumbnail'),
          lastViewedAt: r.lastViewedAt,
        })
      }
    }

    return items
  } catch {
    return []
  }
    },
    { staleWhileRevalidateMs: 0 },
  )
}
