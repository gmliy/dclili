import { CheckCircle2, Crown, FileText, Film, Images, ShieldCheck } from 'lucide-react'
import type { Metadata } from 'next'
import nextDynamic from 'next/dynamic'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import type { AccountBookmarkCardItem } from '@/components/AccountBookmarksManager'
import { AccountTabs, type AccountTabKey } from '@/components/AccountTabs'
import { ClearHistoryButton } from '@/components/ClearHistoryButton'
import { ArticleCard, VideoCard } from '@/components/ContentCards'
import { CreatorCard } from '@/components/CreatorCard'
import { MasonryGallery } from '@/components/MasonryGallery'
import { formatPrice } from '@/lib/payment'
import {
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

const AccountPanels = nextDynamic(() =>
  import('@/components/AccountPanels').then((m) => m.AccountPanels),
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
        coverUrl: getMediaUrl(v.coverImage, 'thumbnail') || getMediaUrl(v.coverImage, 'card'),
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
        coverUrl: getMediaUrl(a.coverImage, 'thumbnail') || getMediaUrl(a.coverImage, 'card'),
        meta: formatDate(a.publishedAt || a.createdAt),
      })
    }
  }

  const historyVideoMap = new Map(historyContent.videos.map((v) => [v.id, v]))
  const historyGalleryMap = new Map(historyContent.galleries.map((g) => [g.id, g]))
  const historyArticleMap = new Map(historyContent.articles.map((a) => [a.id, a]))

  const unifiedHistoryCards: Array<{
    key: string
    targetType: TargetCollection
    title: string
    href: string
    coverUrl: string | null
    badge: string
    meta: string
  }> = []
  const seenHistoryKeys = new Set<string>()
  for (const h of historyItems) {
    const dedupKey = `${h.targetType}-${h.targetId}`
    if (seenHistoryKeys.has(dedupKey)) continue
    seenHistoryKeys.add(dedupKey)
    if (h.targetType === 'videos') {
      const v = historyVideoMap.get(h.targetId)
      if (!v) continue
      unifiedHistoryCards.push({
        key: `hist-v-${v.id}`,
        targetType: 'videos',
        title: v.title,
        href: `/videos/${encodeURIComponent(v.slug)}`,
        coverUrl: getMediaUrl(v.coverImage, 'card') || getMediaUrl(v.coverImage, 'thumbnail'),
        badge: v.duration || '视频',
        meta: formatDate(v.publishedAt || v.createdAt),
      })
    } else if (h.targetType === 'galleries') {
      const g = historyGalleryMap.get(h.targetId)
      if (!g) continue
      const imgCount =
        typeof g.imageCount === 'number' && g.imageCount > 0 ? g.imageCount : (g.images?.length ?? 0)
      unifiedHistoryCards.push({
        key: `hist-g-${g.id}`,
        targetType: 'galleries',
        title: g.title,
        href: `/galleries/${encodeURIComponent(g.slug)}`,
        coverUrl: getMediaUrl(g.coverImage, 'card') || getMediaUrl(g.coverImage, 'thumbnail'),
        badge: imgCount > 0 ? `${imgCount}P` : '写真',
        meta: formatDate(g.publishedAt || g.createdAt),
      })
    } else if (h.targetType === 'articles') {
      const a = historyArticleMap.get(h.targetId)
      if (!a) continue
      unifiedHistoryCards.push({
        key: `hist-a-${a.id}`,
        targetType: 'articles',
        title: a.title,
        href: `/articles/${encodeURIComponent(a.slug)}`,
        coverUrl: getMediaUrl(a.coverImage, 'card') || getMediaUrl(a.coverImage, 'thumbnail'),
        badge: '文章',
        meta: formatDate(a.publishedAt || a.createdAt),
      })
    }
  }

  const totalBookmarked = bookmarkCardItems.length
  const totalLiked =
    likedContent.videos.length + likedContent.galleries.length + likedContent.articles.length
  const totalHistory = unifiedHistoryCards.length

  const defaultTab: AccountTabKey =
    rawTab === 'activity' || rawTab === 'history'
      ? 'activity'
      : rawTab === 'records' || paid === '1'
        ? 'records'
        : 'profile'
  const totalActivityCount = totalBookmarked + totalLiked + followedAuthors.length + totalHistory
  const totalRecordsCount = submissions.length + orders.length

  const overviewStats = [
    { label: '收藏', value: totalBookmarked },
    { label: '点赞', value: totalLiked },
    { label: '关注', value: followedAuthors.length },
    { label: '投稿', value: submissions.length },
  ]

  return (
    <div className="mx-auto max-w-[1040px] space-y-7 pb-8">
      {/* 会员即将到期提醒 */}
      {vipDaysLeft !== null && vipDaysLeft <= 7 && (
        <div
          className="flex flex-col justify-between gap-3 rounded-[8px] border px-4 py-3.5 sm:flex-row sm:items-center"
          style={{
            backgroundColor: 'var(--vip-soft)',
            borderColor: 'var(--vip-border)',
            color: 'var(--vip-text)',
          }}
        >
          <p className="text-[13px] leading-relaxed">
            <span className="font-medium">
              会员将于 {vipDaysLeft} 天后到期（{formatDateTime(user.vipExpiresAt)}）
            </span>
            <span className="ml-1.5" style={{ color: 'var(--text-secondary)' }}>
              续费将自动顺延时长
            </span>
          </p>
          <Link prefetch={false} href="/vip" className="btn-primary h-8 px-3.5 text-[12.5px]">
            立即续费
          </Link>
        </div>
      )}

      {/* 极简顶部信息 + 单行 4 列数据条 */}
      <header className="space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-3.5">
            {initialAvatarUrl ? (
              <img
                src={initialAvatarUrl}
                alt={displayName}
                width={56}
                height={56}
                loading="eager"
                fetchPriority="high"
                decoding="async"
                className="h-12 w-12 shrink-0 rounded-full border object-cover sm:h-14 sm:w-14"
                style={{ borderColor: 'var(--border)' }}
              />
            ) : (
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-semibold sm:h-14 sm:w-14"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {displayName.slice(0, 1).toUpperCase()}
              </span>
            )}

            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1
                  className="truncate text-[20px] font-semibold tracking-[-0.02em] sm:text-[24px]"
                  style={{ color: 'var(--text)' }}
                >
                  {displayName}
                </h1>
                <span
                  className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium"
                  style={
                    vipActive
                      ? { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                      : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }
                  }
                >
                  {vipActive && <Crown className="h-3 w-3" />}
                  {user.role === 'admin' ? '管理员' : vipActive ? '会员' : '普通账号'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                <span className="truncate">{user.email}</span>
                {vipActive && user.vipExpiresAt && (
                  <span className="tabular-nums">· 有效至 {formatDateTime(user.vipExpiresAt)}</span>
                )}
                {user.emailVerified === false && (
                  <span style={{ color: 'var(--warning)' }}>· 邮箱未验证</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user.role !== 'admin' && !vipActive && (
              <Link prefetch={false} href="/vip" className="btn-primary h-9 px-4 text-[13px]">
                <Crown className="h-3.5 w-3.5" />
                <span>开通会员</span>
              </Link>
            )}
            {user.role !== 'admin' && vipActive && user.vipExpiresAt && (
              <Link prefetch={false} href="/vip" className="btn-outline h-9 px-3.5 text-[13px]">
                <Crown className="h-3.5 w-3.5" />
                <span>续费会员</span>
              </Link>
            )}
            {user.role === 'admin' && (
              <>
                <Link prefetch={false} href="/admin-tools" className="btn-outline h-9 px-3 text-[13px]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>运营工具</span>
                </Link>
                <Link prefetch={false} href="/admin" className="btn-outline h-9 px-3 text-[13px]">
                  <span>后台</span>
                </Link>
              </>
            )}
          </div>
        </div>

        {/* 紧凑单行 4 列数据条 */}
        <dl
          className="grid grid-cols-4 divide-x border-y py-3"
          style={{ borderColor: 'var(--border)' }}
        >
          {overviewStats.map((stat) => (
            <div
              key={stat.label}
              className="flex flex-col items-center justify-center px-2 text-center sm:flex-row sm:items-baseline sm:gap-2"
              style={{ borderColor: 'var(--border)' }}
            >
              <dt className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {stat.label}
              </dt>
              <dd
                className="tabular-nums text-[16px] font-semibold tracking-tight sm:text-[18px]"
                style={{ color: 'var(--text)' }}
              >
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
      </header>

      {/* 支付结果提示 */}
      {paid === '1' &&
        (() => {
          const matchedOrder = paidOrderNo
            ? orders.find((o) => o.orderNo === paidOrderNo)
            : undefined
          const isConfirmedPaid = matchedOrder?.status === 'paid'
          return (
            <div
              className="flex items-center gap-2.5 rounded-[6px] border px-4 py-3 text-[13px]"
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

      <AccountTabs
        defaultTab={defaultTab}
        activityCount={totalActivityCount}
        recordsCount={totalRecordsCount}
        profileSlot={
          <AccountPanels
            initialNickname={user.nickname || ''}
            initialBio={user.bio || ''}
            initialAvatarUrl={initialAvatarUrl}
            displayName={displayName}
            email={user.email}
            emailVerified={user.emailVerified !== false}
            role={user.role}
            isVipActive={vipActive}
            vipExpiresAtText={user.vipExpiresAt ? formatDateTime(user.vipExpiresAt) : null}
          />
        }
        activitySlot={
          <>
            {/* 最近浏览 */}
            {totalHistory > 0 && (
              <section id="history" className="scroll-mt-24 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-baseline gap-2 text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                    <span>最近浏览</span>
                    <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                      {totalHistory}
                    </span>
                  </h2>
                  <ClearHistoryButton />
                </div>
                <div
                  data-testid="account-history-grid"
                  className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4"
                >
                  {unifiedHistoryCards.map((item) => {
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
                        className="group block min-w-0"
                      >
                        <div
                          className="relative aspect-[4/3] w-full overflow-hidden rounded-[10px] ring-1 ring-inset ring-black/[0.06] dark:ring-white/[0.08]"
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
                              <FallbackIcon className="h-7 w-7 opacity-35" />
                            </div>
                          )}
                          <span className="tabular-nums absolute bottom-1.5 right-1.5 rounded-[4px] bg-black/70 px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-white">
                            {item.badge}
                          </span>
                        </div>
                        <div className="pt-2 space-y-0.5">
                          <h3
                            className="line-clamp-2 text-[13px] font-medium leading-[1.4] transition-opacity group-hover:opacity-75"
                            style={{ color: 'var(--text)' }}
                          >
                            {item.title}
                          </h3>
                          <p className="tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {item.meta}
                          </p>
                        </div>
                      </Link>
                    )
                  })}
                </div>
              </section>
            )}

            {/* 我的收藏 */}
            <section
              id="bookmarks"
              className={`cv-auto scroll-mt-24 space-y-4 ${totalHistory > 0 ? 'border-t pt-8' : ''}`}
              style={totalHistory > 0 ? { borderColor: 'var(--border)' } : undefined}
            >
              <h2 className="flex items-baseline gap-2 text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                <span>收藏</span>
                <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  {totalBookmarked}
                </span>
              </h2>
              <AccountBookmarksManager initialItems={bookmarkCardItems} initialFolder={rawFolder} />
            </section>

            {/* 我的点赞 */}
            <section className="cv-auto space-y-4 border-t pt-8" style={{ borderColor: 'var(--border)' }}>
              <h2 className="flex items-baseline gap-2 text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                <span>点赞</span>
                <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  {totalLiked}
                </span>
              </h2>
              {totalLiked === 0 ? (
                <p className="py-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  暂无点赞记录
                </p>
              ) : (
                <div className="space-y-6">
                  {likedContent.videos.length > 0 && (
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                      {likedContent.videos.map((video) => (
                        <VideoCard key={`lk-v-${video.id}`} video={video} />
                      ))}
                    </div>
                  )}
                  {likedContent.galleries.length > 0 && (
                    <MasonryGallery galleries={likedContent.galleries} columns="compact" keyPrefix="lk-g" />
                  )}
                  {likedContent.articles.length > 0 && (
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      {likedContent.articles.map((article) => (
                        <ArticleCard key={`lk-a-${article.id}`} article={article} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 我的关注 */}
            <section className="space-y-4 border-t pt-8" style={{ borderColor: 'var(--border)' }}>
              <h2 className="flex items-baseline gap-2 text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                <span>关注</span>
                <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  {followedAuthors.length}
                </span>
              </h2>
              {followedAuthors.length === 0 ? (
                <p className="py-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  暂无关注的作者
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {followedAuthors.map((author) => (
                    <CreatorCard key={author.id} creator={author} variant="row" />
                  ))}
                </div>
              )}
            </section>
          </>
        }
        recordsSlot={
          <>
            {/* 投稿记录 */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-baseline gap-2 text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                  <span>投稿记录</span>
                  <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                    {submissions.length}
                  </span>
                </h2>
                <Link prefetch={false} href="/submit" className="btn-outline h-8 px-3 text-[12.5px]">
                  去投稿
                </Link>
              </div>
              {submissions.length === 0 ? (
                <p className="py-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  暂无投稿记录
                </p>
              ) : (
                <div className="overflow-x-auto border-y" style={{ borderColor: 'var(--border)' }}>
                  <table className="w-full min-w-[520px] text-left text-[13px]">
                    <thead>
                      <tr className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        <th className="py-3 pr-4 font-medium">类型</th>
                        <th className="px-4 py-3 font-medium">标题</th>
                        <th className="px-4 py-3 font-medium">状态</th>
                        <th className="py-3 pl-4 text-right font-medium">时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {submissions.map((item) => (
                        <tr
                          key={item.key}
                          className="border-t"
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

            {/* 订单记录 */}
            <section className="cv-auto space-y-4 border-t pt-8" style={{ borderColor: 'var(--border)' }}>
              <h2 className="flex items-baseline gap-2 text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                <span>订单记录</span>
                <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--text-muted)' }}>
                  {orders.length}
                </span>
              </h2>
              {orders.length === 0 ? (
                <p className="py-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  暂无订单记录
                </p>
              ) : (
                <div className="overflow-x-auto border-y" style={{ borderColor: 'var(--border)' }}>
                  <table className="w-full min-w-[540px] text-left text-[13px]">
                    <thead>
                      <tr className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                        <th className="py-3 pr-4 font-medium">订单号</th>
                        <th className="px-4 py-3 font-medium">套餐</th>
                        <th className="px-4 py-3 font-medium">金额</th>
                        <th className="px-4 py-3 font-medium">状态</th>
                        <th className="py-3 pl-4 text-right font-medium">时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map((order) => (
                        <tr
                          key={order.id}
                          className="border-t"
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
          </>
        }
      />
    </div>
  )
}
