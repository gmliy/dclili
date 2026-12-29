import type { Where } from 'payload'
import { Clock, Compass, Flame, Layers, Users } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { preloadPublicImage } from '@/lib/lcpPreload'

import { CreatorCard } from '@/components/CreatorCard'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { buildBreadcrumbJsonLd, buildCollectionPageJsonLd, buildPageMetadata } from '@/lib/seo'
import { getDisplayName, getMediaUrl, getPayloadClient, getPublishedWhere, getServerUrl, getSiteSettings } from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import type { User } from '@/payload-types'

export const dynamic = 'force-dynamic'

type CreatorSort = 'followers' | 'works' | 'latest'

type CreatorDirectoryEntry = {
  creator: User
  worksCount: number
  latestAt: string
}

type CreatorsPageProps = {
  searchParams: Promise<{ sort?: string }>
}

export async function generateMetadata({ searchParams }: CreatorsPageProps): Promise<Metadata> {
  const [{ sort }, settings] = await Promise.all([searchParams, getSiteSettings()])
  const hasSort = Boolean(sort && sort !== 'followers')
  return buildPageMetadata({
    title: '创作者广场',
    description: '发现活跃摄影师、视频创作者与专栏作者，关注你喜欢的创作者第一时间追踪新作更新。',
    path: '/creators',
    noindex: hasSort,
    follow: true,
    settings,
  })
}

function extractAuthorId(author: unknown): number | null {
  if (typeof author === 'number' && Number.isInteger(author) && author > 0) return author
  if (author && typeof author === 'object' && 'id' in author) {
    const id = Number((author as { id?: unknown }).id)
    if (Number.isInteger(id) && id > 0) return id
  }
  return null
}

async function fetchCreatorsDirectory(): Promise<CreatorDirectoryEntry[]> {
  return getCachedOrCompute(
    'creator:directory:v1',
    60_000,
    async () => {
      const payload = await getPayloadClient()
      const statsByAuthor = new Map<number, { worksCount: number; latestAt: string }>()

      // 优先走 PostgreSQL UNION ALL + GROUP BY 聚合，零 500 行截断且查询耗时更低
      let aggregatedViaSql = false
      const dbWithPool = payload.db as {
        pool?: {
          query: (
            sql: string,
            params?: unknown[],
          ) => Promise<{ rows?: Array<{ author_id?: number | string; works_count?: number | string; latest_at?: string | Date | null }> }>
        }
      }
      if (dbWithPool?.pool?.query) {
        try {
          const sqlRes = await dbWithPool.pool.query(`
            SELECT "author_id", COUNT(*)::bigint AS "works_count", MAX(COALESCE("published_at", "created_at")) AS "latest_at"
            FROM (
              SELECT "author_id", "published_at", "created_at" FROM "videos" WHERE "status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW()) AND "author_id" IS NOT NULL
              UNION ALL
              SELECT "author_id", "published_at", "created_at" FROM "galleries" WHERE "status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW()) AND "author_id" IS NOT NULL
              UNION ALL
              SELECT "author_id", "published_at", "created_at" FROM "articles" WHERE "status" = 'published' AND ("published_at" IS NULL OR "published_at" <= NOW()) AND "author_id" IS NOT NULL
            ) t
            GROUP BY "author_id"
          `)
          for (const row of sqlRes.rows || []) {
            const aid = Number(row.author_id)
            const cnt = Number(row.works_count)
            if (!Number.isInteger(aid) || aid <= 0 || !Number.isFinite(cnt) || cnt <= 0) continue
            const latestIso =
              row.latest_at instanceof Date
                ? row.latest_at.toISOString()
                : typeof row.latest_at === 'string'
                  ? row.latest_at
                  : ''
            statsByAuthor.set(aid, { worksCount: cnt, latestAt: latestIso })
          }
          aggregatedViaSql = true
        } catch {
          // 降级使用 Payload API
        }
      }

      if (!aggregatedViaSql) {
        const publishedWhere = getPublishedWhere()
        const [videosRes, galleriesRes, articlesRes] = await Promise.all([
          payload.find({
            collection: 'videos',
            where: publishedWhere,
            limit: 500,
            pagination: false,
            depth: 0,
            select: { author: true, publishedAt: true, createdAt: true } as never,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'galleries',
            where: publishedWhere,
            limit: 500,
            pagination: false,
            depth: 0,
            select: { author: true, publishedAt: true, createdAt: true } as never,
            overrideAccess: true,
          }),
          payload.find({
            collection: 'articles',
            where: publishedWhere,
            limit: 500,
            pagination: false,
            depth: 0,
            select: { author: true, publishedAt: true, createdAt: true } as never,
            overrideAccess: true,
          }),
        ])

        const recordWork = (doc: { author?: unknown; publishedAt?: string | null; createdAt?: string }) => {
          const authorId = extractAuthorId(doc.author)
          if (!authorId) return
          const ts = doc.publishedAt || doc.createdAt || ''
          const prev = statsByAuthor.get(authorId)
          if (!prev) {
            statsByAuthor.set(authorId, { worksCount: 1, latestAt: ts })
          } else {
            prev.worksCount += 1
            if (ts && (!prev.latestAt || ts > prev.latestAt)) {
              prev.latestAt = ts
            }
          }
        }

        for (const d of videosRes.docs) recordWork(d as { author?: unknown; publishedAt?: string | null; createdAt?: string })
        for (const d of galleriesRes.docs) recordWork(d as { author?: unknown; publishedAt?: string | null; createdAt?: string })
        for (const d of articlesRes.docs) recordWork(d as { author?: unknown; publishedAt?: string | null; createdAt?: string })
      }

      const activeAuthorIds = Array.from(statsByAuthor.keys())
      const userWhere: Where =
        activeAuthorIds.length > 0
          ? {
              or: [
                { id: { in: activeAuthorIds } },
                { role: { equals: 'admin' } },
              ],
            }
          : { role: { equals: 'admin' } }

      const usersRes = await payload.find({
        collection: 'users',
        where: userWhere,
        limit: 120,
        pagination: false,
        depth: 1,
        select: {
          nickname: true,
          email: true,
          role: true,
          vipExpiresAt: true,
          bio: true,
          followersCount: true,
          avatar: true,
          createdAt: true,
          updatedAt: true,
        } as never,
        overrideAccess: true,
      })

      const entries: CreatorDirectoryEntry[] = []
      for (const u of usersRes.docs as User[]) {
        const st = statsByAuthor.get(u.id)
        const worksCount = st?.worksCount ?? 0
        // 仅展示至少发布过 1 部作品，或官方管理员账号
        if (worksCount === 0 && u.role !== 'admin') continue
        entries.push({
          creator: u,
          worksCount,
          latestAt: st?.latestAt || u.updatedAt || u.createdAt,
        })
      }

      return entries
    },
    { staleWhileRevalidateMs: 120_000 },
  )
}

export default async function CreatorsPage({ searchParams }: CreatorsPageProps) {
  const [sp, rawEntries] = await Promise.all([searchParams, fetchCreatorsDirectory()])
  const activeSort: CreatorSort =
    sp.sort === 'works' || sp.sort === 'latest' ? sp.sort : 'followers'
  const entries = rawEntries.slice().sort((a, b) => {
    if (activeSort === 'works') {
      if (b.worksCount !== a.worksCount) return b.worksCount - a.worksCount
      return (b.creator.followersCount || 0) - (a.creator.followersCount || 0)
    }
    if (activeSort === 'latest') {
      const tb = new Date(b.latestAt).getTime() || 0
      const ta = new Date(a.latestAt).getTime() || 0
      if (tb !== ta) return tb - ta
      return b.worksCount - a.worksCount
    }
    const fb = b.creator.followersCount || 0
    const fa = a.creator.followersCount || 0
    if (fb !== fa) return fb - fa
    return b.worksCount - a.worksCount
  })

  const firstAvatarUrl = entries[0] ? getMediaUrl(entries[0].creator.avatar, 'thumbnail') : null
  preloadPublicImage(firstAvatarUrl)

  const sortTabs: Array<{ key: CreatorSort; label: string; href: string; icon: React.ReactNode }> = [
    { key: 'followers', label: '人气最高', href: '/creators', icon: <Flame className="h-3.5 w-3.5" /> },
    { key: 'works', label: '作品最多', href: '/creators?sort=works', icon: <Layers className="h-3.5 w-3.5" /> },
    { key: 'latest', label: '最新活跃', href: '/creators?sort=latest', icon: <Clock className="h-3.5 w-3.5" /> },
  ]

  const baseUrl = getServerUrl()
  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: '创作者广场', path: '/creators' },
    ],
    baseUrl,
  )
  const collectionJsonLd = buildCollectionPageJsonLd({
    name: '创作者广场',
    description: '发现优秀视频、图集与专栏创作者及其代表作品',
    path: '/creators',
    items: entries.map(({ creator }) => ({ name: getDisplayName(creator), path: `/r/${creator.id}` })),
    baseUrl,
  })

  return (
    <div className="space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify([breadcrumbJsonLd, collectionJsonLd]).replace(/</g, '\\u003c') }}
      />
      <PageHeader
        title="创作者广场"
        description={`共收录 ${entries.length} 位创作者，进入主页即可浏览全部作品或一键关注更新`}
        actions={
          <Link prefetch={false} href="/following" className="btn-outline h-9 px-3.5 text-[13px]">
            <Compass className="h-4 w-4" />
            <span>我的关注动态</span>
          </Link>
        }
      />

      <div
        className="inline-flex flex-wrap items-center gap-1 rounded-[10px] border p-1 shadow-[var(--shadow-xs)]"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        {sortTabs.map((tab) => {
          const active = tab.key === activeSort
          return (
            <Link
              key={tab.key}
              prefetch={false}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex h-8 items-center gap-1.5 rounded-[7px] px-3 text-[13px] font-medium transition-all ${
                active ? 'shadow-[var(--shadow-xs)]' : 'hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
              }`}
              style={
                active
                  ? {
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-ink)',
                    }
                  : {
                      color: 'var(--text-secondary)',
                    }
              }
            >
              {tab.icon}
              <span>{tab.label}</span>
            </Link>
          )
        })}
      </div>

      {entries.length === 0 ? (
        <EmptyState
          title="暂无创作者入驻"
          description="内容陆续上架中，先去发现广场看看最新精选作品吧。"
          actionLabel="逛发现广场"
          actionHref="/explore"
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {entries.map(({ creator, worksCount }) => (
            <CreatorCard
              key={creator.id}
              creator={creator}
              variant="card"
              worksCount={worksCount}
            />
          ))}
        </div>
      )}
    </div>
  )
}
