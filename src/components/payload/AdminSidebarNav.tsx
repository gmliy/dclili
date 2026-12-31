import type { ServerProps, VisibleEntities } from 'payload'
import React from 'react'

import { getSiteSettings } from '@/lib/payload'

import { AdminSidebarNavClient, type NavGroupDef, type NavItemDef } from './AdminSidebarNavClient'

type CustomNavProps = ServerProps & {
  visibleEntities?: VisibleEntities
}

const SHORT_COL_LABELS: Record<string, string> = {
  galleries: '写真管理',
  videos: '视频',
  articles: '文章',
  categories: '分类',
  tags: '标签',
  series: '合集',
  media: '媒体库',
  users: '用户',
  plans: '套餐',
  orders: '订单',
  'redeem-codes': '兑换码',
  comments: '评论',
  reports: '举报',
  notifications: '通知',
  likes: '点赞',
  bookmarks: '收藏',
  follows: '关注',
  'view-history': '足迹',
  'admin-audit-logs': '操作日志',
  'search-logs': '搜索日志',
}

const SHORT_GLOBAL_LABELS: Record<string, string> = {
  'site-settings': '站点设置',
  'system-integrations': '服务集成',
}

function resolveLabel(slug: string, label: unknown, shortMap: Record<string, string>): string {
  if (shortMap[slug]) return shortMap[slug]
  if (typeof label === 'string' && label.trim()) return label
  if (label && typeof label === 'object') {
    const obj = label as Record<string, unknown>
    if (typeof obj.zh === 'string' && obj.zh.trim()) return obj.zh
    if (typeof obj.en === 'string' && obj.en.trim()) return obj.en
  }
  return slug
}

export async function AdminSidebarNav(props: CustomNavProps) {
  const { payload, user, visibleEntities } = props
  const collections = payload?.config?.collections || []
  const globals = payload?.config?.globals || []

  const visibleColSet = new Set(visibleEntities?.collections || collections.map((c) => c.slug))
  const visibleGlobalSet = new Set(visibleEntities?.globals || globals.map((g) => g.slug))

  const colMap = new Map<string, NavItemDef>()
  for (const col of collections) {
    if (!visibleColSet.has(col.slug)) continue
    colMap.set(col.slug, {
      key: `col-${col.slug}`,
      label: resolveLabel(col.slug, col.labels?.plural, SHORT_COL_LABELS),
      href: `/admin/collections/${col.slug}`,
      iconKey: col.slug,
    })
  }

  const globalMap = new Map<string, NavItemDef>()
  for (const g of globals) {
    if (!visibleGlobalSet.has(g.slug)) continue
    globalMap.set(g.slug, {
      key: `global-${g.slug}`,
      label: resolveLabel(g.slug, g.label, SHORT_GLOBAL_LABELS),
      href: `/admin/globals/${g.slug}`,
      iconKey: g.slug,
    })
  }

  const pickCols = (slugs: string[]) =>
    slugs.map((s) => colMap.get(s)).filter((item): item is NavItemDef => Boolean(item))

  const pickGlobals = (slugs: string[]) =>
    slugs.map((s) => globalMap.get(s)).filter((item): item is NavItemDef => Boolean(item))

  let pendingCount = 0
  let siteName = 'DCLILI'

  try {
    const [settings, dvRes, dgRes, daRes, pcRes, prRes] = await Promise.all([
      getSiteSettings(),
      payload.count({ collection: 'videos', where: { status: { equals: 'draft' } }, overrideAccess: true }),
      payload.count({ collection: 'galleries', where: { status: { equals: 'draft' } }, overrideAccess: true }),
      payload.count({ collection: 'articles', where: { status: { equals: 'draft' } }, overrideAccess: true }),
      payload.count({ collection: 'comments', where: { approved: { equals: false } }, overrideAccess: true }),
      payload.count({ collection: 'reports', where: { status: { equals: 'pending' } }, overrideAccess: true }),
    ])
    if (settings.siteName) siteName = settings.siteName
    pendingCount =
      dvRes.totalDocs + dgRes.totalDocs + daRes.totalDocs + pcRes.totalDocs + prRes.totalDocs
  } catch {
    // fallback silently
  }

  const pinnedItems: NavItemDef[] = [
    { key: 'pin-home', label: '工作台', href: '/admin', iconKey: 'dashboard', exact: true },
    {
      key: 'pin-moderation',
      label: '审核中心',
      href: '/admin/moderation',
      iconKey: 'moderation',
      countBadge: pendingCount > 0 ? pendingCount : undefined,
    },
  ]

  const groups: NavGroupDef[] = [
    {
      id: 'content',
      label: '内容',
      defaultCollapsed: true,
      items: [
        ...pickCols(['galleries', 'videos', 'articles', 'categories', 'tags', 'series', 'media']),
        { key: 'view-batch', label: '批量工具', href: '/admin/batch', iconKey: 'batch' },
      ],
    },
    {
      id: 'member',
      label: '会员',
      defaultCollapsed: true,
      items: pickCols(['users', 'plans', 'orders', 'redeem-codes']),
    },
    {
      id: 'system',
      label: '系统',
      defaultCollapsed: true,
      items: [
        ...pickGlobals(['site-settings', 'system-integrations']),
        { key: 'view-analytics', label: '运营数据', href: '/admin/analytics', iconKey: 'analytics' },
        { key: 'view-maintenance', label: '维护巡检', href: '/admin/maintenance', iconKey: 'maintenance' },
      ],
    },
    {
      id: 'logs',
      label: '日志与记录',
      defaultCollapsed: true,
      items: pickCols([
        'comments',
        'reports',
        'notifications',
        'likes',
        'bookmarks',
        'follows',
        'view-history',
        'admin-audit-logs',
        'search-logs',
      ]),
    },
  ].filter((g) => g.items.length > 0)

  const adminEmail = typeof user?.email === 'string' ? user.email : '管理员'

  return (
    <AdminSidebarNavClient
      siteName={siteName}
      adminEmail={adminEmail}
      pinnedItems={pinnedItems}
      groups={groups}
    />
  )
}
