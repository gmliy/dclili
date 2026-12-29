import {
  Bell,
  Bookmark as BookmarkIcon,
  CheckCircle2,
  Crown,
  FilePlus2,
  Heart,
  History,
  Receipt,
  ShieldCheck,
  Users,
} from 'lucide-react'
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
  formatDateTime,
  getCurrentUser,
  formatDate,
  getDisplayName,
  getMediaUrl,
  resolveMediaUrl,
  getPayloadClient,
  getPublishedWhere,
  getSiteSettings,
  getVipRemainingDays,
  hasVipAccess,
  hydrateCreatorAvatars,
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
    description: `管理你的 ${siteName} 账号资料、VIP 会员、订单、投稿记录、浏览足迹、收藏、点赞与关注列表`,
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
    // 页面数据已在内存中同步标记为已关闭，后台异步落库不阻塞个人中心首屏渲染
    void Promise.all(
      stalePendingIds.map((id) =>
        payload
          .update({
            collection: 'orders',
            where: {
              and: [
                { id: { equals: id } },
                { status: { equals: 'pending' } },
              ],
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
      const imgCount = typeof g.imageCount === 'number' && g.imageCount > 0 ? g.imageCount : g.images?.length ?? 0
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

  const totalBookmarked = bookmarkCardItems.length
  const totalLiked =
    likedContent.videos.length + likedContent.galleries.length + likedContent.articles.length
  const totalHistory =
    historyContent.videos.length +
    historyContent.galleries.length +
    historyContent.articles.length

  const defaultTab: AccountTabKey =
    rawTab === 'activity' || rawTab === 'history'
      ? 'activity'
      : rawTab === 'records' || paid === '1'
        ? 'records'
        : 'profile'
  const totalActivityCount = totalBookmarked + totalLiked + followedAuthors.length + totalHistory
  const totalRecordsCount = submissions.length + orders.length

  const overviewStats = [
    { label: '收藏作品', value: totalBookmarked },
    { label: '点赞记录', value: totalLiked },
    { label: '关注创作者', value: followedAuthors.length },
    { label: '原创投稿', value: submissions.length },
  ]

  return (
    <div className="space-y-8 pb-6">
      {vipDaysLeft !== null && vipDaysLeft <= 7 && (
        <div
          className="flex flex-col justify-between gap-3 rounded-[8px] border px-5 py-4 sm:flex-row sm:items-center"
          style={{
            backgroundColor: 'var(--vip-soft)',
            borderColor: 'var(--vip-border)',
            color: 'var(--vip-text)',
          }}
        >
          <div className="flex items-start gap-3">
            <Crown className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-0.5 text-sm">
              <p className="font-semibold">
                你的 VIP 会员将于 {vipDaysLeft} 天后到期（{formatDateTime(user.vipExpiresAt)}）
              </p>
              <p className="text-xs opacity-85">
                提前续费将在现有到期时间基础上自动顺延，不影响已购权益。
              </p>
            </div>
          </div>
          <Link
            prefetch={false}
            href="/vip"
            className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-[6px] px-4 text-xs font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
          >
            立即续费 VIP
          </Link>
        </div>
      )}

      {/* 极简会员工作台顶栏 */}
      <header className="space-y-6 border-b pb-6" style={{ borderColor: 'var(--border)' }}>
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            {initialAvatarUrl ? (
              <img
                src={initialAvatarUrl}
                alt={displayName}
                width={64}
                height={64}
                loading="eager"
                fetchPriority="high"
                decoding="async"
                className="h-14 w-14 shrink-0 rounded-full border object-cover sm:h-16 sm:w-16"
                style={{ borderColor: 'var(--border)' }}
              />
            ) : (
              <span
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-lg font-semibold sm:h-16 sm:w-16"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {displayName.slice(0, 1).toUpperCase()}
              </span>
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-[22px] font-semibold tracking-tight sm:text-[26px]" style={{ color: 'var(--text)' }}>
                  {displayName}
                </h1>
                <span
                  className="inline-flex items-center gap-1 rounded-[5px] px-2 py-0.5 text-[11px] font-semibold"
                  style={
                    vipActive
                      ? { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                      : { backgroundColor: 'var(--surface-muted)', color: 'var(--text-muted)' }
                  }
                >
                  {vipActive && <Crown className="h-3 w-3" />}
                  {user.role === 'admin' ? '管理员' : vipActive ? 'VIP 会员' : '普通会员'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
                  {user.email}
                  {vipActive && user.vipExpiresAt ? ` · VIP 有效期至 ${formatDateTime(user.vipExpiresAt)}` : ''}
                </p>
                <span
                  className="inline-flex items-center rounded-[4px] border px-1.5 py-0.5 text-[11px] font-medium"
                  style={
                    user.emailVerified !== false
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
                  {user.emailVerified !== false ? '邮箱已验证' : '邮箱未验证'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              prefetch={false}
              href="/notifications"
              className="btn-outline h-9 px-3.5 text-[13px]"
            >
              <Bell className="h-4 w-4" />
              <span>消息通知</span>
            </Link>
            <Link
              prefetch={false}
              href="/vip"
              className="inline-flex h-9 items-center gap-1.5 rounded-[7px] px-4 text-[13px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
            >
              <Crown className="h-4 w-4" />
              <span>VIP 套餐中心</span>
            </Link>
            {user.role === 'admin' && (
              <>
                <Link
                  prefetch={false}
                  href="/admin-tools"
                  className="btn-secondary h-9 px-3.5 text-[13px]"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>运营工具箱</span>
                </Link>
                <Link
                  prefetch={false}
                  href="/admin"
                  className="btn-secondary h-9 px-3.5 text-[13px]"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>内容管理后台</span>
                </Link>
              </>
            )}
          </div>
        </div>

        {/* 真实数据概览卡片条 */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {overviewStats.map((stat) => (
            <div
              key={stat.label}
              className="rounded-[9px] border px-4 py-3.5"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
              }}
            >
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {stat.label}
              </p>
              <p className="tabular-nums mt-1 text-[22px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      </header>

      {paid === '1' && (() => {
        const matchedOrder = paidOrderNo ? orders.find((o) => o.orderNo === paidOrderNo) : undefined
        const isConfirmedPaid = matchedOrder?.status === 'paid'
        return (
          <div
            className="flex items-center gap-2.5 rounded-[6px] border px-4 py-3 text-sm"
            style={
              isConfirmedPaid
                ? {
                    backgroundColor: 'var(--success-soft)',
                    borderColor: 'var(--success)',
                    color: 'var(--success)',
                  }
                : {
                    backgroundColor: 'var(--warning-soft)',
                    borderColor: 'var(--warning)',
                    color: 'var(--warning)',
                  }
            }
          >
            <OrderStatusPoller active={!isConfirmedPaid} orderNo={paidOrderNo || undefined} />
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              {isConfirmedPaid
                ? `订单 ${matchedOrder.orderNo} 已确认到账，VIP 权益已生效。`
                : `已返回支付结果页${paidOrderNo ? `（订单号 ${paidOrderNo}）` : ''}，系统正在自动刷新等待支付渠道异步回调确认...`}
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
            {/* 最近浏览足迹 */}
            {totalHistory > 0 && (
              <section id="history" className="scroll-mt-24 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--text)' }}>
                    <History className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                    <span>最近浏览足迹</span>
                    <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                      ({totalHistory})
                    </span>
                  </h2>
                  <ClearHistoryButton />
                </div>
                <div className="space-y-6">
                  {historyContent.videos.length > 0 && (
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                      {historyContent.videos.map((video) => (
                        <VideoCard key={`hist-v-${video.id}`} video={video} />
                      ))}
                    </div>
                  )}
                  {historyContent.galleries.length > 0 && (
                    <MasonryGallery galleries={historyContent.galleries} columns="compact" keyPrefix="hist-g" />
                  )}
                  {historyContent.articles.length > 0 && (
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      {historyContent.articles.map((article) => (
                        <ArticleCard key={`hist-a-${article.id}`} article={article} />
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* 我的收藏 */}
            <section className="cv-auto space-y-4">
              <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--text)' }}>
                <BookmarkIcon className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                <span>我的收藏</span>
                <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                  ({totalBookmarked})
                </span>
              </h2>
              <AccountBookmarksManager initialItems={bookmarkCardItems} initialFolder={rawFolder} />
            </section>

            {/* 我的点赞 */}
            <section className="cv-auto space-y-4">
              <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--text)' }}>
                <Heart className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                <span>我赞过的内容</span>
                <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                  ({totalLiked})
                </span>
              </h2>
              {totalLiked === 0 ? (
                <p
                  className="rounded-[8px] border p-6 text-sm"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-muted)',
                  }}
                >
                  还没有点赞记录。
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
            <section className="space-y-4">
              <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--text)' }}>
                <Users className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                <span>我关注的作者</span>
                <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                  ({followedAuthors.length})
                </span>
              </h2>
              {followedAuthors.length === 0 ? (
                <p
                  className="rounded-[8px] border p-6 text-sm"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-muted)',
                  }}
                >
                  还没有关注任何作者。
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
            {/* 我的投稿记录 */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--text)' }}>
                  <FilePlus2 className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                  <span>我的投稿记录</span>
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({submissions.length})
                  </span>
                </h2>
                <Link
                  prefetch={false}
                  href="/submit"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3.5 text-xs font-medium transition-opacity hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text)',
                  }}
                >
                  去发布新投稿
                </Link>
              </div>
              {submissions.length === 0 ? (
                <p
                  className="rounded-[8px] border p-6 text-sm"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-muted)',
                  }}
                >
                  还没有投稿记录，点击右上角「去发布新投稿」提交你的原创视频或文章。
                </p>
              ) : (
                <div
                  className="overflow-x-auto rounded-[8px] border"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead style={{ backgroundColor: 'var(--surface-subtle)' }}>
                      <tr className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        <th className="px-4 py-3 font-medium">类型</th>
                        <th className="px-4 py-3 font-medium">标题</th>
                        <th className="px-4 py-3 font-medium">审核状态</th>
                        <th className="px-4 py-3 font-medium">提交时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {submissions.map((item) => (
                        <tr
                          key={item.key}
                          className="border-t"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <td className="px-4 py-3 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                            {item.typeLabel}
                          </td>
                          <td className="px-4 py-3 font-medium">
                            {item.href ? (
                              <Link prefetch={false} href={item.href} className="hover:underline" style={{ color: 'var(--text)' }}>
                                {item.title}
                              </Link>
                            ) : (
                              <span style={{ color: 'var(--text)' }}>{item.title}</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className="rounded-[4px] px-2 py-0.5 text-xs font-medium"
                              style={
                                item.status === 'published'
                                  ? { backgroundColor: 'var(--success-soft)', color: 'var(--success)' }
                                  : { backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }
                              }
                            >
                              {item.status === 'published' ? '已发布' : '审核中'}
                            </span>
                          </td>
                          <td className="tabular-nums px-4 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                            {formatDateTime(item.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 我的订单记录 */}
            {orders.length > 0 && (
              <section className="cv-auto space-y-4">
                <h2 className="flex items-center gap-2 text-lg font-semibold" style={{ color: 'var(--text)' }}>
                  <Receipt className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                  <span>我的订单记录</span>
                  <span className="tabular-nums text-xs font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({orders.length})
                  </span>
                </h2>
                <div
                  className="overflow-x-auto rounded-[8px] border"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <table className="w-full min-w-[540px] text-left text-sm">
                    <thead style={{ backgroundColor: 'var(--surface-subtle)' }}>
                      <tr className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        <th className="px-4 py-3 font-medium">订单号</th>
                        <th className="px-4 py-3 font-medium">套餐</th>
                        <th className="px-4 py-3 font-medium">金额</th>
                        <th className="px-4 py-3 font-medium">状态</th>
                        <th className="px-4 py-3 font-medium">时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map((order) => (
                        <tr
                          key={order.id}
                          className="border-t"
                          style={{ borderColor: 'var(--border)' }}
                        >
                          <td className="px-4 py-3 font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>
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
                                className="rounded-[4px] px-2 py-0.5 text-xs font-medium"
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
                                  className="text-xs font-medium underline underline-offset-2"
                                  style={{ color: 'var(--text)' }}
                                >
                                  重新开通
                                </Link>
                              )}
                            </div>
                          </td>
                          <td className="tabular-nums px-4 py-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                            {formatDateTime(order.paidAt || order.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        }
      />
    </div>
  )
}
