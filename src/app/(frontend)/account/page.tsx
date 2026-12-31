import {
  Bookmark as BookmarkIcon,
  CheckCircle2,
  Crown,
  FileText,
  Film,
  Heart,
  History,
  Images,
  ReceiptText,
  Upload,
  Users,
} from 'lucide-react'
import type { Metadata } from 'next'
import nextDynamic from 'next/dynamic'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import React from 'react'

import type { AccountBookmarkCardItem } from '@/components/AccountBookmarksManager'
import { AccountTabs, type AccountTabKey } from '@/components/AccountTabs'
import { ClearHistoryButton } from '@/components/ClearHistoryButton'
import { CreatorCard } from '@/components/CreatorCard'
import { getUnreadNotificationCount } from '@/lib/notifications'
import { formatPrice } from '@/lib/payment'
import {
  extractCategories,
  fetchArticlesForList,
  fetchGalleriesForList,
  fetchVideosForList,
  formatDate,
  formatDateTime,
  getCurrentUser,
  getDisplayName,
  getMediaUrl,
  getPayloadClient,
  getPublishedWhere,
  getSiteSettings,
  getVipRemainingDays,
  hasVipAccess,
  hydrateCreatorAvatars,
  resolveMediaUrl,
} from '@/lib/payload'
import type {
  Article,
  Bookmark,
  Follow,
  Gallery,
  Like,
  Order,
  TargetCollection,
  User,
  Video,
  ViewHistoryItem,
} from '@/payload-types'

const AccountProfilePanel = nextDynamic(() =>
  import('@/components/AccountPanels').then((m) => m.AccountProfilePanel),
)
const AccountSecurityPanel = nextDynamic(() =>
  import('@/components/AccountPanels').then((m) => m.AccountSecurityPanel),
)
const OrderStatusPoller = nextDynamic(() =>
  import('@/components/OrderStatusPoller').then((m) => m.OrderStatusPoller),
)
const AccountBookmarksManager = nextDynamic(() =>
  import('@/components/AccountBookmarksManager').then((m) => m.AccountBookmarksManager),
)

export const dynamic = 'force-dynamic'

const PENDING_ORDER_TTL_MS = 24 * 60 * 60 * 1000

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'
  return {
    title: '个人中心',
    description: `管理 ${siteName} 账号资料、会员、收藏、点赞、关注与投稿记录`,
    alternates: { canonical: '/account' },
    robots: { index: false, follow: false },
  }
}

async function resolveTargetItemGroups(
  groups: Array<Array<{ targetType: TargetCollection; targetId: number }>>,
) {
  const videoIdSet = new Set<number>()
  const galleryIdSet = new Set<number>()
  const articleIdSet = new Set<number>()
  for (const entries of groups) {
    for (const e of entries) {
      if (e.targetType === 'videos') videoIdSet.add(e.targetId)
      else if (e.targetType === 'galleries') galleryIdSet.add(e.targetId)
      else if (e.targetType === 'articles') articleIdSet.add(e.targetId)
    }
  }

  const videoIds = Array.from(videoIdSet)
  const galleryIds = Array.from(galleryIdSet)
  const articleIds = Array.from(articleIdSet)
  const publishedWhere = getPublishedWhere()

  const [videosRes, galleriesRes, articlesRes] = await Promise.all([
    videoIds.length > 0
      ? fetchVideosForList({
          where: { and: [{ id: { in: videoIds } }, publishedWhere] },
          limit: Math.max(videoIds.length, 30),
          pagination: false,
        })
      : Promise.resolve({ docs: [] }),
    galleryIds.length > 0
      ? fetchGalleriesForList({
          where: { and: [{ id: { in: galleryIds } }, publishedWhere] },
          limit: Math.max(galleryIds.length, 30),
          pagination: false,
        })
      : Promise.resolve({ docs: [] }),
    articleIds.length > 0
      ? fetchArticlesForList({
          where: { and: [{ id: { in: articleIds } }, publishedWhere] },
          limit: Math.max(articleIds.length, 30),
          pagination: false,
        })
      : Promise.resolve({ docs: [] }),
  ])

  const videoMap = new Map((videosRes.docs as Video[]).map((v) => [v.id, v]))
  const galleryMap = new Map((galleriesRes.docs as Gallery[]).map((g) => [g.id, g]))
  const articleMap = new Map((articlesRes.docs as Article[]).map((a) => [a.id, a]))

  return groups.map((entries) => ({
    videos: entries
      .filter((e) => e.targetType === 'videos')
      .map((e) => videoMap.get(e.targetId))
      .filter((v): v is Video => Boolean(v)),
    galleries: entries
      .filter((e) => e.targetType === 'galleries')
      .map((e) => galleryMap.get(e.targetId))
      .filter((g): g is Gallery => Boolean(g)),
    articles: entries
      .filter((e) => e.targetType === 'articles')
      .map((e) => articleMap.get(e.targetId))
      .filter((a): a is Article => Boolean(a)),
  }))
}

const ORDER_STATUS_LABEL: Record<Order['status'], string> = {
  pending: '待支付',
  paid: '已支付',
  failed: '已关闭',
  refunded: '已退款',
}

type UnifiedMediaCardItem = {
  key: string
  targetType: TargetCollection
  title: string
  href: string
  coverUrl: string | null
  badge: string
  meta: string
}

function AccountCardEmptyState({
  icon: Icon,
  title,
  description,
  actionHref,
  actionLabel,
}: {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  title: string
  description: string
  actionHref: string
  actionLabel: string
}) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-center">
      <span
        className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border"
        style={{
          borderColor: 'var(--border)',
          backgroundColor: 'var(--surface-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <Icon className="h-5 w-5" strokeWidth={1.6} />
      </span>
      <p className="text-[14px] font-medium" style={{ color: 'var(--text)' }}>
        {title}
      </p>
      <p className="mt-1 max-w-xs text-[12.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
        {description}
      </p>
      <Link
        prefetch={false}
        href={actionHref}
        className="btn-outline mt-4 min-h-[40px] px-4 text-[13px]"
      >
        {actionLabel}
      </Link>
    </div>
  )
}

function AccountUnifiedMediaGrid({
  items,
  testId,
}: {
  items: UnifiedMediaCardItem[]
  testId: string
}) {
  return (
    <div
      data-testid={testId}
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4"
    >
      {items.map((item) => {
        const FallbackIcon =
          item.targetType === 'videos'
            ? Film
            : item.targetType === 'galleries'
              ? Images
              : FileText
        return (
          <Link
            key={item.key}
            prefetch={false}
            href={item.href}
            className="group block min-w-0 overflow-hidden rounded-[8px] transition-colors lg:rounded-[10px] lg:border lg:bg-[var(--surface)] lg:hover:border-[var(--border-strong)]"
            style={{
              borderColor: 'var(--border)',
            }}
          >
            <div
              className="relative aspect-[4/3] w-full overflow-hidden rounded-[8px] lg:rounded-none"
              style={{ backgroundColor: 'var(--surface-muted)' }}
            >
              {item.coverUrl ? (
                <img
                  src={item.coverUrl}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  className="media-zoom h-full w-full object-cover object-top"
                />
              ) : (
                <div
                  className="flex h-full w-full items-center justify-center"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <FallbackIcon className="h-6 w-6 opacity-35" />
                </div>
              )}
              <span className="tabular-nums absolute bottom-1.5 right-1.5 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-white">
                {item.badge}
              </span>
            </div>
            <div className="space-y-1 pt-2 lg:p-3">
              <h3
                className="line-clamp-2 text-[13px] font-medium leading-[1.4] transition-opacity group-hover:opacity-75"
                style={{ color: 'var(--text)' }}
              >
                {item.title}
              </h3>
              <p className="tabular-nums truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {item.meta}
              </p>
            </div>
          </Link>
        )
      })}
    </div>
  )
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ paid?: string; order?: string; tab?: string; folder?: string }>
}) {
  const [{ paid, order: paidOrderNo, tab: rawTab, folder: rawFolder }, user, payload] =
    await Promise.all([searchParams, getCurrentUser(), getPayloadClient()])
  if (!user) {
    redirect('/login?redirect=/account')
  }

  const [
    bookmarksRes,
    likesRes,
    followsRes,
    historyRes,
    ordersRes,
    myVideosRes,
    myGalleriesRes,
    myArticlesRes,
    initialAvatarUrl,
    unreadCount,
  ] = await Promise.all([
    payload.find({
      collection: 'bookmarks',
      where: { user: { equals: user.id } },
      sort: '-createdAt',
      limit: 60,
      pagination: false,
      depth: 0,
      select: { targetType: true, targetId: true, folder: true } as never,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'likes',
      where: { user: { equals: user.id } },
      sort: '-createdAt',
      limit: 30,
      pagination: false,
      depth: 0,
      select: { targetType: true, targetId: true } as never,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'follows',
      where: { follower: { equals: user.id } },
      sort: '-createdAt',
      limit: 30,
      pagination: false,
      depth: 1,
      select: { following: true } as never,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'view-history',
      where: { user: { equals: user.id } },
      sort: '-lastViewedAt',
      limit: 18,
      pagination: false,
      depth: 0,
      select: { targetType: true, targetId: true, lastViewedAt: true } as never,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'orders',
      where: { user: { equals: user.id } },
      sort: '-createdAt',
      limit: 20,
      pagination: false,
      depth: 0,
      select: {
        orderNo: true,
        planName: true,
        amountCents: true,
        currency: true,
        status: true,
        paidAt: true,
        createdAt: true,
      } as never,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'videos',
      where: { author: { equals: user.id } },
      sort: '-createdAt',
      limit: 20,
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, status: true, createdAt: true } as never,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'galleries',
      where: { author: { equals: user.id } },
      sort: '-createdAt',
      limit: 20,
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, status: true, galleryType: true, createdAt: true } as never,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'articles',
      where: { author: { equals: user.id } },
      sort: '-createdAt',
      limit: 20,
      pagination: false,
      depth: 0,
      select: { title: true, slug: true, status: true, createdAt: true } as never,
      overrideAccess: true,
    }),
    resolveMediaUrl(user.avatar, 'thumbnail'),
    getUnreadNotificationCount(user.id),
  ])

  const bookmarks = bookmarksRes.docs as Bookmark[]
  const likes = likesRes.docs as Like[]
  const follows = followsRes.docs as Follow[]
  const historyItems = historyRes.docs as ViewHistoryItem[]
  const rawOrders = ordersRes.docs as Order[]

  // 自动关闭超过 24 小时未支付的待支付订单
  const nowMs = Date.now()
  const stalePendingIds: number[] = []
  const orders: Order[] = rawOrders.map((order) => {
    const createdMs = order.createdAt ? new Date(order.createdAt).getTime() : NaN
    if (order.status === 'pending' && Number.isFinite(createdMs) && nowMs - createdMs > PENDING_ORDER_TTL_MS) {
      stalePendingIds.push(order.id)
      return { ...order, status: 'failed' }
    }
    return order
  })

  if (stalePendingIds.length > 0) {
    void Promise.all(
      stalePendingIds.map((id) =>
        payload
          .update({
            collection: 'orders',
            where: {
              and: [{ id: { equals: id } }, { status: { equals: 'pending' } }],
            },
            data: { status: 'failed' },
            context: { skipOrderVipSync: true },
            overrideAccess: true,
          })
          .catch(() => null),
      ),
    )
  }

  const rawFollowedAuthors = follows
    .map((f) => (typeof f.following === 'object' ? (f.following as User) : null))
    .filter((u): u is User => u !== null)

  const [[bookmarkedContent, likedContent, historyContent], followedAuthors] = await Promise.all([
    resolveTargetItemGroups([bookmarks, likes, historyItems]),
    hydrateCreatorAvatars(rawFollowedAuthors),
  ])

  const submissions = [
    ...(myVideosRes.docs as Video[]).map((v) => ({
      key: `video-${v.id}`,
      typeLabel: '视频',
      title: v.title,
      status: v.status,
      href: v.status === 'published' && v.slug ? `/videos/${encodeURIComponent(v.slug)}` : null,
      createdAt: v.createdAt || '',
    })),
    ...(myGalleriesRes.docs as Gallery[]).map((g) => ({
      key: `gallery-${g.id}`,
      typeLabel: g.galleryType === 'portrait' ? '写真' : '图集',
      title: g.title,
      status: g.status,
      href: g.status === 'published' && g.slug ? `/galleries/${encodeURIComponent(g.slug)}` : null,
      createdAt: g.createdAt || '',
    })),
    ...(myArticlesRes.docs as Article[]).map((a) => ({
      key: `article-${a.id}`,
      typeLabel: '文章',
      title: a.title,
      status: a.status,
      href: a.status === 'published' && a.slug ? `/articles/${encodeURIComponent(a.slug)}` : null,
      createdAt: a.createdAt || '',
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  const vipActive = hasVipAccess(user)
  const vipDaysLeft = getVipRemainingDays(user)
  const displayName = getDisplayName(user)
  const vipExpiresAtText = user.vipExpiresAt ? formatDateTime(user.vipExpiresAt) : null
  const vipExpiresDateText = user.vipExpiresAt
    ? (() => {
        const d = new Date(user.vipExpiresAt)
        if (!Number.isFinite(d.getTime())) return null
        const yyyy = d.getFullYear()
        const mm = String(d.getMonth() + 1).padStart(2, '0')
        const dd = String(d.getDate()).padStart(2, '0')
        return `${yyyy}/${mm}/${dd}`
      })()
    : null

  const bookmarkedVideoMap = new Map(bookmarkedContent.videos.map((v) => [v.id, v]))
  const bookmarkedGalleryMap = new Map(bookmarkedContent.galleries.map((g) => [g.id, g]))
  const bookmarkedArticleMap = new Map(bookmarkedContent.articles.map((a) => [a.id, a]))

  const bookmarkCardItems: AccountBookmarkCardItem[] = []
  for (const bm of bookmarks) {
    const folder = (bm.folder || '').trim() || '默认收藏'
    if (bm.targetType === 'videos') {
      const v = bookmarkedVideoMap.get(bm.targetId)
      if (!v) continue
      bookmarkCardItems.push({
        bookmarkId: bm.id,
        targetType: 'videos',
        targetId: v.id,
        folder,
        title: v.title,
        href: `/videos/${encodeURIComponent(v.slug)}`,
        coverUrl: getMediaUrl(v.coverImage, 'card') || getMediaUrl(v.coverImage, 'thumbnail'),
        meta: `${v.quality || '1080P'}${v.duration ? ` · ${v.duration}` : ''} · ${formatDate(v.publishedAt || v.createdAt)}`,
      })
    } else if (bm.targetType === 'galleries') {
      const g = bookmarkedGalleryMap.get(bm.targetId)
      if (!g) continue
      const imgCount =
        typeof g.imageCount === 'number' && g.imageCount > 0 ? g.imageCount : (g.images?.length ?? 0)
      bookmarkCardItems.push({
        bookmarkId: bm.id,
        targetType: 'galleries',
        targetId: g.id,
        folder,
        title: g.title,
        href: `/galleries/${encodeURIComponent(g.slug)}`,
        coverUrl: getMediaUrl(g.coverImage, 'card') || getMediaUrl(g.coverImage, 'thumbnail'),
        meta: `${imgCount}P · ${formatDate(g.publishedAt || g.createdAt)}`,
      })
    } else if (bm.targetType === 'articles') {
      const a = bookmarkedArticleMap.get(bm.targetId)
      if (!a) continue
      bookmarkCardItems.push({
        bookmarkId: bm.id,
        targetType: 'articles',
        targetId: a.id,
        folder,
        title: a.title,
        href: `/articles/${encodeURIComponent(a.slug)}`,
        coverUrl: getMediaUrl(a.coverImage, 'card') || getMediaUrl(a.coverImage, 'thumbnail'),
        meta: formatDate(a.publishedAt || a.createdAt),
      })
    }
  }

  const buildUnifiedCards = (
    entries: Array<{ targetType: TargetCollection; targetId: number }>,
    content: { videos: Video[]; galleries: Gallery[]; articles: Article[] },
    prefix: string,
  ): UnifiedMediaCardItem[] => {
    const vMap = new Map(content.videos.map((v) => [v.id, v]))
    const gMap = new Map(content.galleries.map((g) => [g.id, g]))
    const aMap = new Map(content.articles.map((a) => [a.id, a]))
    const seen = new Set<string>()
    const cards: UnifiedMediaCardItem[] = []

    for (const entry of entries) {
      const dedupKey = `${entry.targetType}-${entry.targetId}`
      if (seen.has(dedupKey)) continue
      seen.add(dedupKey)
      if (entry.targetType === 'videos') {
        const v = vMap.get(entry.targetId)
        if (!v) continue
        const catName = extractCategories(v.categories)[0]?.name?.trim() || '视频'
        const dateStr = formatDate(v.publishedAt || v.createdAt)
        cards.push({
          key: `${prefix}-v-${v.id}`,
          targetType: 'videos',
          title: v.title,
          href: `/videos/${encodeURIComponent(v.slug)}`,
          coverUrl: getMediaUrl(v.coverImage, 'card') || getMediaUrl(v.coverImage, 'thumbnail'),
          badge: v.duration || '视频',
          meta: dateStr ? `${catName} · ${dateStr}` : catName,
        })
      } else if (entry.targetType === 'galleries') {
        const g = gMap.get(entry.targetId)
        if (!g) continue
        const imgCount =
          typeof g.imageCount === 'number' && g.imageCount > 0 ? g.imageCount : (g.images?.length ?? 0)
        const catName =
          extractCategories(g.categories)[0]?.name?.trim() ||
          (g.galleryType === 'portrait' ? '写真' : '图集')
        const dateStr = formatDate(g.publishedAt || g.createdAt)
        cards.push({
          key: `${prefix}-g-${g.id}`,
          targetType: 'galleries',
          title: g.title,
          href: `/galleries/${encodeURIComponent(g.slug)}`,
          coverUrl: getMediaUrl(g.coverImage, 'card') || getMediaUrl(g.coverImage, 'thumbnail'),
          badge: imgCount > 0 ? `${imgCount}P` : '写真',
          meta: dateStr ? `${catName} · ${dateStr}` : catName,
        })
      } else if (entry.targetType === 'articles') {
        const a = aMap.get(entry.targetId)
        if (!a) continue
        const catName = extractCategories(a.categories)[0]?.name?.trim() || '文章'
        const dateStr = formatDate(a.publishedAt || a.createdAt)
        cards.push({
          key: `${prefix}-a-${a.id}`,
          targetType: 'articles',
          title: a.title,
          href: `/articles/${encodeURIComponent(a.slug)}`,
          coverUrl: getMediaUrl(a.coverImage, 'card') || getMediaUrl(a.coverImage, 'thumbnail'),
          badge: '文章',
          meta: dateStr ? `${catName} · ${dateStr}` : catName,
        })
      }
    }
    return cards
  }

  const unifiedHistoryCards = buildUnifiedCards(historyItems, historyContent, 'hist')
  const unifiedLikedCards = buildUnifiedCards(likes, likedContent, 'like')

  const totalBookmarked = bookmarkCardItems.length
  const totalLiked = unifiedLikedCards.length
  const totalHistory = unifiedHistoryCards.length
  const totalRecordsCount = submissions.length + orders.length

  const defaultTab: AccountTabKey =
    rawTab === 'bookmarks'
      ? 'bookmarks'
      : rawTab === 'history' || rawTab === 'activity'
        ? 'history'
        : rawTab === 'likes'
          ? 'likes'
          : rawTab === 'following'
            ? 'following'
            : rawTab === 'records' || paid === '1'
              ? 'records'
              : rawTab === 'security'
                ? 'security'
                : 'profile'

  return (
    <div className="w-full space-y-5 pb-10 lg:pb-8">
      {/* 会员即将到期提醒 */}
      {vipDaysLeft !== null && vipDaysLeft <= 7 && (
        <div
          className="flex flex-col justify-between gap-3 rounded-[10px] border px-4 py-3.5 sm:flex-row sm:items-center"
          style={{
            backgroundColor: 'var(--vip-soft)',
            borderColor: 'var(--vip-border)',
            color: 'var(--vip-text)',
          }}
        >
          <p className="text-[13px] leading-relaxed">
            <span className="font-medium">
              会员将于 {vipDaysLeft} 天后到期（{vipExpiresAtText}）
            </span>
            <span className="ml-1.5" style={{ color: 'var(--text-secondary)' }}>
              续费将自动顺延时长
            </span>
          </p>
          <Link prefetch={false} href="/vip" className="btn-primary min-h-[38px] px-4 text-[12.5px]">
            立即续费
          </Link>
        </div>
      )}

      {/* 支付结果提示 */}
      {paid === '1' &&
        (() => {
          const matchedOrder = paidOrderNo
            ? orders.find((o) => o.orderNo === paidOrderNo)
            : undefined
          const isConfirmedPaid = matchedOrder?.status === 'paid'
          return (
            <div
              className="flex items-center gap-2.5 rounded-[10px] border px-4 py-3 text-[13px]"
              style={
                isConfirmedPaid
                  ? {
                      backgroundColor: 'var(--success-soft)',
                      borderColor: 'var(--success-border)',
                      color: 'var(--success)',
                    }
                  : {
                      backgroundColor: 'var(--warning-soft)',
                      borderColor: 'var(--warning-border)',
                      color: 'var(--warning)',
                    }
              }
            >
              <OrderStatusPoller active={!isConfirmedPaid} orderNo={paidOrderNo || undefined} />
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                {isConfirmedPaid
                  ? `订单 ${matchedOrder.orderNo} 已确认到账，会员权益已生效。`
                  : `已返回支付结果页${paidOrderNo ? `（订单号 ${paidOrderNo}）` : ''}，正在确认支付状态...`}
              </span>
            </div>
          )
        })()}

      {/* 桌面端左 260px 等高名片菜单 + 右 1fr 卡片区；手机/平板端原生 App 通栏布局 */}
      <AccountTabs
        defaultTab={defaultTab}
        unreadCount={unreadCount}
        user={{
          displayName,
          email: user.email,
          avatarUrl: initialAvatarUrl,
          role: user.role,
          vipActive,
          vipExpiresAtText,
          vipExpiresDateText,
          emailVerified: user.emailVerified !== false,
        }}
        counts={{
          bookmarks: totalBookmarked,
          history: totalHistory,
          likes: totalLiked,
          following: followedAuthors.length,
          submissions: submissions.length,
          records: totalRecordsCount,
        }}
        profileSlot={
          <AccountProfilePanel
            initialNickname={user.nickname || ''}
            initialBio={user.bio || ''}
            initialAvatarUrl={initialAvatarUrl}
            displayName={displayName}
            email={user.email}
            emailVerified={user.emailVerified !== false}
            role={user.role}
            isVipActive={vipActive}
            vipExpiresAtText={vipExpiresAtText}
          />
        }
        bookmarksSlot={
          <section
            id="bookmarks"
            className="scroll-mt-24 lg:min-h-full lg:flex-1 lg:rounded-[12px] lg:border lg:bg-[var(--surface)] lg:p-6"
            style={{
              borderColor: 'var(--border)',
            }}
          >
            <div
              className="mb-5 hidden items-center justify-between gap-2 border-b pb-4 lg:flex"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center gap-2">
                <BookmarkIcon
                  className="h-4 w-4 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                  strokeWidth={1.7}
                />
                <h2 className="flex items-baseline gap-2 text-[15.5px] font-semibold" style={{ color: 'var(--text)' }}>
                  <span>我的收藏</span>
                  <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                    {totalBookmarked}
                  </span>
                </h2>
              </div>
            </div>
            <AccountBookmarksManager initialItems={bookmarkCardItems} initialFolder={rawFolder} />
          </section>
        }
        historySlot={
          <section
            id="history"
            className="scroll-mt-24 lg:min-h-full lg:flex-1 lg:rounded-[12px] lg:border lg:bg-[var(--surface)] lg:p-6"
            style={{
              borderColor: 'var(--border)',
            }}
          >
            {/* PC 端卡片头部 */}
            <div
              className="mb-5 hidden flex-wrap items-center justify-between gap-2 border-b pb-4 lg:flex"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center gap-2">
                <History
                  className="h-4 w-4 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                  strokeWidth={1.7}
                />
                <h2 className="flex items-baseline gap-2 text-[15.5px] font-semibold" style={{ color: 'var(--text)' }}>
                  <span>浏览记录</span>
                  <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                    {totalHistory}
                  </span>
                </h2>
              </div>
              {totalHistory > 0 && <ClearHistoryButton />}
            </div>

            {/* 手机/平板端轻量单行工具条（去卡片套卡片与图标大标题） */}
            {totalHistory > 0 && (
              <div className="mb-2 flex items-center justify-between gap-2 lg:hidden">
                <span className="tabular-nums text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                  共 {totalHistory} 条记录
                </span>
                <ClearHistoryButton variant="text" />
              </div>
            )}

            {totalHistory === 0 ? (
              <AccountCardEmptyState
                icon={History}
                title="暂无浏览记录"
                description="最近观看的视频、写真与文章会自动保存在这里，方便随时继续浏览"
                actionHref="/explore"
                actionLabel="去发现内容"
              />
            ) : (
              <AccountUnifiedMediaGrid items={unifiedHistoryCards} testId="account-history-grid" />
            )}
          </section>
        }
        likesSlot={
          <section
            className="lg:min-h-full lg:flex-1 lg:rounded-[12px] lg:border lg:bg-[var(--surface)] lg:p-6"
            style={{
              borderColor: 'var(--border)',
            }}
          >
            <div
              className="mb-5 hidden items-center gap-2 border-b pb-4 lg:flex"
              style={{ borderColor: 'var(--border)' }}
            >
              <Heart
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--text-muted)' }}
                strokeWidth={1.7}
              />
              <h2 className="flex items-baseline gap-2 text-[15.5px] font-semibold" style={{ color: 'var(--text)' }}>
                <span>我的点赞</span>
                <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  {totalLiked}
                </span>
              </h2>
            </div>

            {totalLiked > 0 && (
              <div className="mb-2.5 flex items-center justify-between lg:hidden">
                <span className="tabular-nums text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                  共 {totalLiked} 条记录
                </span>
              </div>
            )}

            {totalLiked === 0 ? (
              <AccountCardEmptyState
                icon={Heart}
                title="暂无点赞记录"
                description="为喜欢的视频、写真与文章点个赞，它们会统一归档在这里"
                actionHref="/explore"
                actionLabel="探索精选"
              />
            ) : (
              <AccountUnifiedMediaGrid items={unifiedLikedCards} testId="account-likes-grid" />
            )}
          </section>
        }
        followingSlot={
          <section
            className="lg:min-h-full lg:flex-1 lg:rounded-[12px] lg:border lg:bg-[var(--surface)] lg:p-6"
            style={{
              borderColor: 'var(--border)',
            }}
          >
            <div
              className="mb-5 hidden items-center gap-2 border-b pb-4 lg:flex"
              style={{ borderColor: 'var(--border)' }}
            >
              <Users
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--text-muted)' }}
                strokeWidth={1.7}
              />
              <h2 className="flex items-baseline gap-2 text-[15.5px] font-semibold" style={{ color: 'var(--text)' }}>
                <span>关注作者</span>
                <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  {followedAuthors.length}
                </span>
              </h2>
            </div>

            {followedAuthors.length > 0 && (
              <div className="mb-2.5 flex items-center justify-between lg:hidden">
                <span className="tabular-nums text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                  共 {followedAuthors.length} 位作者
                </span>
              </div>
            )}

            {followedAuthors.length === 0 ? (
              <AccountCardEmptyState
                icon={Users}
                title="暂无关注的作者"
                description="关注喜欢的创作者，第一时间追踪他们发布的最新写真与视频"
                actionHref="/creators"
                actionLabel="浏览创作者"
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {followedAuthors.map((author) => (
                  <CreatorCard key={author.id} creator={author} variant="row" />
                ))}
              </div>
            )}
          </section>
        }
        recordsSlot={
          <div className="flex min-h-full flex-1 flex-col space-y-5">
            {/* 投稿记录卡片 */}
            <section
              className="flex-1 rounded-[12px] border p-4 sm:p-5 lg:p-6"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <div
                className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-4"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="flex items-center gap-2">
                  <Upload
                    className="h-4 w-4 shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                    strokeWidth={1.7}
                  />
                  <h2 className="flex items-baseline gap-2 text-[15.5px] font-semibold" style={{ color: 'var(--text)' }}>
                    <span>投稿记录</span>
                    <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                      {submissions.length}
                    </span>
                  </h2>
                </div>
                <Link
                  prefetch={false}
                  href="/submit"
                  className="btn-outline min-h-[36px] px-3 text-[12.5px]"
                >
                  立即投稿
                </Link>
              </div>

              {submissions.length === 0 ? (
                <AccountCardEmptyState
                  icon={Upload}
                  title="暂无投稿记录"
                  description="分享你的精选视频、高清写真或原创文章，审核通过后将在站点展示"
                  actionHref="/submit"
                  actionLabel="立即投稿"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[500px] text-left text-[13px]">
                    <thead>
                      <tr className="border-b text-[12px]" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                        <th className="py-2.5 pr-4 font-medium">类型</th>
                        <th className="px-4 py-2.5 font-medium">标题</th>
                        <th className="px-4 py-2.5 font-medium">状态</th>
                        <th className="py-2.5 pl-4 text-right font-medium">时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {submissions.map((item) => (
                        <tr
                          key={item.key}
                          className="border-b last:border-b-0"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <td className="py-3 pr-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                            {item.typeLabel}
                          </td>
                          <td className="px-4 py-3 font-medium">
                            {item.href ? (
                              <Link
                                prefetch={false}
                                href={item.href}
                                className="hover:underline"
                                style={{ color: 'var(--text)' }}
                              >
                                {item.title}
                              </Link>
                            ) : (
                              <span style={{ color: 'var(--text)' }}>{item.title}</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className="rounded-[4px] px-2 py-0.5 text-[11.5px] font-medium"
                              style={
                                item.status === 'published'
                                  ? { backgroundColor: 'var(--success-soft)', color: 'var(--success)' }
                                  : { backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }
                              }
                            >
                              {item.status === 'published' ? '已发布' : '审核中'}
                            </span>
                          </td>
                          <td
                            className="tabular-nums py-3 pl-4 text-right text-[12px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {formatDateTime(item.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 订单记录卡片 */}
            <section
              className="rounded-[12px] border p-5 sm:p-6"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <div
                className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-4"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="flex items-center gap-2">
                  <ReceiptText
                    className="h-4 w-4 shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                    strokeWidth={1.7}
                  />
                  <h2 className="flex items-baseline gap-2 text-[15.5px] font-semibold" style={{ color: 'var(--text)' }}>
                    <span>订单记录</span>
                    <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                      {orders.length}
                    </span>
                  </h2>
                </div>
                <Link
                  prefetch={false}
                  href="/vip"
                  className="btn-outline min-h-[36px] px-3 text-[12.5px]"
                >
                  <Crown className="h-3.5 w-3.5" />
                  <span>查看会员权益</span>
                </Link>
              </div>

              {orders.length === 0 ? (
                <AccountCardEmptyState
                  icon={ReceiptText}
                  title="暂无订单记录"
                  description="开通会员套餐或使用卡密兑换后，相关记录将展示在这里"
                  actionHref="/vip"
                  actionLabel="查看会员权益"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-[13px]">
                    <thead>
                      <tr className="border-b text-[12px]" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                        <th className="py-2.5 pr-4 font-medium">订单号</th>
                        <th className="px-4 py-2.5 font-medium">套餐</th>
                        <th className="px-4 py-2.5 font-medium">金额</th>
                        <th className="px-4 py-2.5 font-medium">状态</th>
                        <th className="py-2.5 pl-4 text-right font-medium">时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map((order) => (
                        <tr
                          key={order.id}
                          className="border-b last:border-b-0"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <td className="py-3 pr-4 font-mono text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                            {order.orderNo}
                          </td>
                          <td className="px-4 py-3 font-medium" style={{ color: 'var(--text)' }}>
                            {order.planName}
                          </td>
                          <td className="tabular-nums px-4 py-3 font-semibold" style={{ color: 'var(--text)' }}>
                            {formatPrice(order.amountCents, order.currency)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span
                                className="rounded-[4px] px-2 py-0.5 text-[11.5px] font-medium"
                                style={
                                  order.status === 'paid'
                                    ? { backgroundColor: 'var(--success-soft)', color: 'var(--success)' }
                                    : order.status === 'pending'
                                      ? { backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }
                                      : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-muted)' }
                                }
                              >
                                {ORDER_STATUS_LABEL[order.status]}
                              </span>
                              {order.status === 'pending' && (
                                <Link
                                  prefetch={false}
                                  href="/vip"
                                  className="text-[12px] font-medium underline underline-offset-2"
                                  style={{ color: 'var(--text)' }}
                                >
                                  重新开通
                                </Link>
                              )}
                            </div>
                          </td>
                          <td
                            className="tabular-nums py-3 pl-4 text-right text-[12px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {formatDateTime(order.paidAt || order.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        }
        securitySlot={<AccountSecurityPanel />}
      />
    </div>
  )
}
