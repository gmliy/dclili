import {
  BarChart3,
  CheckCircle2,
  KeyRound,
  Layers,
  Settings,
  Ticket,
  Wrench,
} from 'lucide-react'
import Link from 'next/link'
import type { ServerProps } from 'payload'
import React from 'react'

import { getPublishedWhere } from '@/lib/payload'
import { getReportReasonLabel, getReportTargetTypeLabel } from '@/lib/reportLabels'

type PendingItem = {
  key: string
  badge: string
  title: string
  meta: string
  href: string
}

function formatCents(cnyCents: number, usdCents: number): string {
  const parts: string[] = []
  if (cnyCents > 0 || usdCents === 0) parts.push(`¥${(cnyCents / 100).toFixed(2)}`)
  if (usdCents > 0) parts.push(`$${(usdCents / 100).toFixed(2)}`)
  return parts.join(' · ')
}

export async function AdminDashboardOverview(props: ServerProps) {
  const { payload } = props
  const nowIso = new Date().toISOString()
  const publishedWhere = getPublishedWhere(nowIso)

  let usersCount = 0
  let activeVipCount = 0
  let videosCount = 0
  let galleriesCount = 0
  let articlesCount = 0
  let draftCount = 0
  let pendingCommentsCount = 0
  let pendingReportsCount = 0
  let paidOrdersCount = 0
  let revenueCnyCents = 0
  let revenueUsdCents = 0
  let pendingItems: PendingItem[] = []

  try {
    const [
      uRes,
      vipRes,
      vRes,
      gRes,
      aRes,
      dvRes,
      dgRes,
      daRes,
      pcRes,
      prRes,
      ordersRes,
    ] = await Promise.all([
      payload.count({ collection: 'users', overrideAccess: true }),
      payload.count({
        collection: 'users',
        where: {
          and: [
            { role: { equals: 'vip' } },
            {
              or: [
                { vipExpiresAt: { exists: false } },
                { vipExpiresAt: { greater_than: nowIso } },
              ],
            },
          ],
        },
        overrideAccess: true,
      }),
      payload.count({ collection: 'videos', where: publishedWhere, overrideAccess: true }),
      payload.count({ collection: 'galleries', where: publishedWhere, overrideAccess: true }),
      payload.count({ collection: 'articles', where: publishedWhere, overrideAccess: true }),
      payload.find({
        collection: 'videos',
        where: { status: { equals: 'draft' } },
        sort: '-updatedAt',
        limit: 3,
        depth: 0,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'galleries',
        where: { status: { equals: 'draft' } },
        sort: '-updatedAt',
        limit: 3,
        depth: 0,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'articles',
        where: { status: { equals: 'draft' } },
        sort: '-updatedAt',
        limit: 3,
        depth: 0,
        overrideAccess: true,
      }),
      payload.count({
        collection: 'comments',
        where: { approved: { equals: false } },
        overrideAccess: true,
      }),
      payload.find({
        collection: 'reports',
        where: { status: { equals: 'pending' } },
        sort: '-createdAt',
        limit: 3,
        depth: 0,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'orders',
        where: { status: { equals: 'paid' } },
        limit: 200,
        pagination: false,
        depth: 0,
        overrideAccess: true,
      }),
    ])

    usersCount = uRes.totalDocs
    activeVipCount = vipRes.totalDocs
    videosCount = vRes.totalDocs
    galleriesCount = gRes.totalDocs
    articlesCount = aRes.totalDocs
    draftCount = dvRes.totalDocs + dgRes.totalDocs + daRes.totalDocs
    pendingCommentsCount = pcRes.totalDocs
    pendingReportsCount = prRes.totalDocs

    const paidDocs = ordersRes.docs as Array<{ amountCents?: number | null; currency?: string | null }>
    paidOrdersCount = paidDocs.length
    for (const o of paidDocs) {
      const amount = Number(o.amountCents ?? 0)
      if (!Number.isFinite(amount)) continue
      if (o.currency === 'USD') revenueUsdCents += amount
      else revenueCnyCents += amount
    }

    const items: PendingItem[] = []
    for (const r of prRes.docs as Array<{
      id: number
      reason?: string | null
      targetType?: string | null
      targetId?: number | null
    }>) {
      const targetLabel = getReportTargetTypeLabel(r.targetType)
      const reasonLabel = getReportReasonLabel(r.reason, r.targetType, r.targetId)
      items.push({
        key: `rep-${r.id}`,
        badge: '举报',
        title:
          r.targetId === 0
            ? `在线留言 #${r.id}`
            : `待处理举报 #${r.id}（${targetLabel} #${r.targetId ?? '-'}）`,
        meta: reasonLabel,
        href: '/admin/moderation',
      })
    }
    for (const v of dvRes.docs as Array<{ id: number; title?: string | null }>) {
      items.push({
        key: `v-${v.id}`,
        badge: '视频',
        title: v.title || `未命名视频 #${v.id}`,
        meta: '待审核',
        href: `/admin/collections/videos/${v.id}`,
      })
    }
    for (const g of dgRes.docs as Array<{ id: number; title?: string | null }>) {
      items.push({
        key: `g-${g.id}`,
        badge: '写真',
        title: g.title || `未命名写真 #${g.id}`,
        meta: '待审核',
        href: `/admin/collections/galleries/${g.id}`,
      })
    }
    for (const a of daRes.docs as Array<{ id: number; title?: string | null }>) {
      items.push({
        key: `a-${a.id}`,
        badge: '文章',
        title: a.title || `未命名文章 #${a.id}`,
        meta: '待审核',
        href: `/admin/collections/articles/${a.id}`,
      })
    }
    pendingItems = items.slice(0, 5)
  } catch (err) {
    console.error('[AdminDashboardOverview] failed to load metrics:', err)
  }

  const totalContent = videosCount + galleriesCount + articlesCount
  const totalPending = draftCount + pendingCommentsCount + pendingReportsCount

  return (
    <section className="dc-dash" aria-label="工作台总览">
      <header className="dc-dash__hero">
        <div className="dc-dash__hero-copy">
          <h1 className="dc-dash__title">工作台</h1>
        </div>

        <div className="dc-dash__actions">
          <Link href="/admin/collections/galleries/create" prefetch={false} className="dc-dash__btn dc-dash__btn--primary">
            发写真
          </Link>
          <Link href="/admin/collections/videos/create" prefetch={false} className="dc-dash__btn">
            发视频
          </Link>
          <Link href="/admin/collections/articles/create" prefetch={false} className="dc-dash__btn">
            写文章
          </Link>
          <Link href="/admin/batch?tab=bulk" prefetch={false} className="dc-dash__btn">
            批量发布
          </Link>
        </div>
      </header>

      {/* 4 列对称指标卡：手机 2x2 / iPad 2x2 / PC 4 列等宽 */}
      <div className="dc-dash__kpis">
        <Link href="/admin/batch" prefetch={false} className="dc-dash__kpi">
          <span className="dc-dash__kpi-label">已发布内容</span>
          <strong className="dc-dash__kpi-value">{totalContent}</strong>
          <span className="dc-dash__kpi-sub">
            写真 {galleriesCount} · 视频 {videosCount} · 文章 {articlesCount}
          </span>
        </Link>

        <Link
          href="/admin/moderation"
          prefetch={false}
          className={`dc-dash__kpi ${totalPending > 0 ? 'dc-dash__kpi--alert' : ''}`}
        >
          <span className="dc-dash__kpi-label">待审核处理</span>
          <strong className="dc-dash__kpi-value">{totalPending}</strong>
          <span className="dc-dash__kpi-sub">
            投稿 {draftCount} · 待审评论 {pendingCommentsCount} · 举报 {pendingReportsCount}
          </span>
        </Link>

        <Link href="/admin/collections/users" prefetch={false} className="dc-dash__kpi">
          <span className="dc-dash__kpi-label">注册用户</span>
          <strong className="dc-dash__kpi-value">{usersCount}</strong>
          <span className="dc-dash__kpi-sub">有效 VIP {activeVipCount} 人</span>
        </Link>

        <Link href="/admin/collections/orders" prefetch={false} className="dc-dash__kpi">
          <span className="dc-dash__kpi-label">已付订单</span>
          <strong className="dc-dash__kpi-value">{paidOrdersCount}</strong>
          <span className="dc-dash__kpi-sub">{formatCents(revenueCnyCents, revenueUsdCents)}</span>
        </Link>
      </div>

      {/* 严格等宽等高双栏面板 */}
      <div className="dc-dash__panels">
        <div className="dc-dash__panel">
          <div className="dc-dash__panel-head">
            <h2>待处理队列</h2>
            <Link href="/admin/moderation" prefetch={false} className="dc-dash__panel-more">
              查看全部 →
            </Link>
          </div>

          {pendingItems.length === 0 ? (
            <div className="dc-dash__empty">
              <CheckCircle2 className="dc-dash__empty-icon" strokeWidth={1.6} />
              <p className="dc-dash__empty-title">暂无待办事项</p>
              <p className="dc-dash__empty-sub">当前没有待审核稿件或未处理举报，站点运行平稳。</p>
            </div>
          ) : (
            <ul className="dc-dash__list">
              {pendingItems.map((item) => (
                <li key={item.key}>
                  <Link href={item.href} prefetch={false} className="dc-dash__list-item">
                    <span className="dc-dash__badge">{item.badge}</span>
                    <span className="dc-dash__list-title">{item.title}</span>
                    <span className="dc-dash__list-meta">{item.meta}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="dc-dash__panel">
          <div className="dc-dash__panel-head">
            <h2>常用功能直达</h2>
          </div>

          <div className="dc-dash__quick-grid">
            <Link href="/admin/globals/site-settings" prefetch={false} className="dc-dash__quick-tile">
              <span className="dc-dash__quick-icon">
                <Settings size={16} strokeWidth={1.75} />
              </span>
              <span className="dc-dash__quick-label">站点设置</span>
            </Link>

            <Link href="/admin/globals/system-integrations" prefetch={false} className="dc-dash__quick-tile">
              <span className="dc-dash__quick-icon">
                <KeyRound size={16} strokeWidth={1.75} />
              </span>
              <span className="dc-dash__quick-label">服务集成</span>
            </Link>

            <Link href="/admin/analytics" prefetch={false} className="dc-dash__quick-tile">
              <span className="dc-dash__quick-icon">
                <BarChart3 size={16} strokeWidth={1.75} />
              </span>
              <span className="dc-dash__quick-label">数据排期</span>
            </Link>

            <Link href="/admin/collections/redeem-codes" prefetch={false} className="dc-dash__quick-tile">
              <span className="dc-dash__quick-icon">
                <Ticket size={16} strokeWidth={1.75} />
              </span>
              <span className="dc-dash__quick-label">兑换码</span>
            </Link>

            <Link href="/admin/maintenance" prefetch={false} className="dc-dash__quick-tile">
              <span className="dc-dash__quick-icon">
                <Wrench size={16} strokeWidth={1.75} />
              </span>
              <span className="dc-dash__quick-label">维护巡检</span>
            </Link>

            <Link href="/admin/batch" prefetch={false} className="dc-dash__quick-tile">
              <span className="dc-dash__quick-icon">
                <Layers size={16} strokeWidth={1.75} />
              </span>
              <span className="dc-dash__quick-label">批量工具</span>
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
