import type { ServerProps, VisibleEntities } from 'payload'
import React from 'react'

import { getSiteSettings } from '@/lib/payload'

import { AdminSidebarNavClient, type NavGroupDef, type NavItemDef } from './AdminSidebarNavClient'

type CustomNavProps = ServerProps & {
  visibleEntities?: VisibleEntities
}

const CONTENT_SLUGS = ['videos', 'galleries', 'articles', 'series', 'media', 'categories', 'tags']
const MEMBER_SLUGS = ['users', 'plans', 'orders', 'comments', 'reports']
const SYSTEM_GLOBALS = ['site-settings']
const ADVANCED_GLOBALS = ['system-integrations']
const MORE_SLUGS = [
  'redeem-codes',
  'likes',
  'bookmarks',
  'follows',
  'view-history',
  'notifications',
  'admin-audit-logs',
  'search-logs',
]

function resolveLabel(label: unknown, fallback: string): string {
  if (typeof label === 'string' && label.trim()) return label
  if (label && typeof label === 'object') {
    const obj = label as Record<string, unknown>
    if (typeof obj.zh === 'string' && obj.zh.trim()) return obj.zh
    if (typeof obj.en === 'string' && obj.en.trim()) return obj.en
  }
  return fallback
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
      label: resolveLabel(col.labels?.plural, col.slug),
      href: `/admin/collections/${col.slug}`,
      iconKey: col.slug,
    })
  }

  const globalMap = new Map<string, NavItemDef>()
  for (const g of globals) {
    if (!visibleGlobalSet.has(g.slug)) continue
    globalMap.set(g.slug, {
      key: `global-${g.slug}`,
      label: resolveLabel(g.label, g.slug),
      href: `/admin/globals/${g.slug}`,
      iconKey: g.slug,
    })
  }

  const pickCols = (slugs: string[]) =>
    slugs.map((s) => colMap.get(s)).filter((item): item is NavItemDef => Boolean(item))

  const pickGlobals = (slugs: string[]) =>
    slugs.map((s) => globalMap.get(s)).filter((item): item is NavItemDef => Boolean(item))

  const usedCols = new Set([...CONTENT_SLUGS, ...MEMBER_SLUGS, ...MORE_SLUGS])
  const extraCols = Array.from(colMap.entries())
    .filter(([slug]) => !usedCols.has(slug))
    .map(([, item]) => item)

  const usedGlobals = new Set([...SYSTEM_GLOBALS, ...ADVANCED_GLOBALS])
  const extraGlobals = Array.from(globalMap.entries())
    .filter(([slug]) => !usedGlobals.has(slug))
    .map(([, item]) => item)

  const advancedItems: NavItemDef[] = [
    ...pickGlobals(ADVANCED_GLOBALS).map((item) => ({ ...item, badge: '工具箱优先' })),
    ...pickCols(MORE_SLUGS).map((item) =>
      item.iconKey === 'redeem-codes' ? { ...item, badge: '工具箱优先' } : item,
    ),
    ...extraCols,
  ]

  const groups: NavGroupDef[] = [
    {
      id: 'workspace',
      label: '工作区',
      items: [
        { key: 'ws-home', label: '工作台', href: '/admin', iconKey: 'dashboard', exact: true },
        { key: 'ws-tools', label: '运营工具箱', href: '/admin-tools', iconKey: 'tools' },
      ],
    },
    {
      id: 'content',
      label: '内容管理',
      items: pickCols(CONTENT_SLUGS),
    },
    {
      id: 'member',
      label: '会员与互动',
      items: pickCols(MEMBER_SLUGS),
    },
    {
      id: 'system',
      label: '系统设置',
      items: [...pickGlobals(SYSTEM_GLOBALS), ...extraGlobals],
    },
    {
      id: 'more',
      label: '高级与底层数据',
      hint: '服务集成与 VIP 卡密推荐在「运营工具箱」操作',
      defaultCollapsed: true,
      items: advancedItems,
    },
  ].filter((g) => g.items.length > 0)

  let siteName = 'DCLILI'
  try {
    const settings = await getSiteSettings()
    if (settings.siteName) siteName = settings.siteName
  } catch {
    // fallback to DCLILI
  }

  const adminEmail = typeof user?.email === 'string' ? user.email : '管理员'

  return <AdminSidebarNavClient siteName={siteName} adminEmail={adminEmail} groups={groups} />
}
