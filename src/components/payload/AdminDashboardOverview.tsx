import Link from 'next/link'
import type { ServerProps } from 'payload'
import React from 'react'

import { getEffectiveEmailConfig } from '@/lib/integrations'
import { getPublishedWhere, getSiteSettings } from '@/lib/payload'

type PendingItem = {
  key: string
  badge: string
  title: string
  meta: string
  href: string
}

const REPORT_REASON_LABELS: Record<string, string> = {
  broken_link: '链接或资源失效',
  inappropriate: '违规或不当内容',
  copyright: '侵权/版权问题',
  spam: '垃圾广告',
  other: '其他问题',
}

const TARGET_TYPE_LABELS: Record<string, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
  comments: '评论',
}

function formatCents(cnyCents: number, usdCents: number): string {
  const parts: string[] = []
  if (cnyCents > 0 || usdCents === 0) parts.push(`¥${(cnyCents / 100).toFixed(2)}`)
  if (usdCents > 0) parts.push(`$${(usdCents / 100).toFixed(2)}`)
  return parts.join(' · ')
}

export async function AdminDashboardOverview(props: ServerProps) {
  const { payload, user } = props
  const nowIso = new Date().toISOString()
  const publishedWhere = getPublishedWhere(nowIso)

  let usersCount = 0
  let activeVipCount = 0
  let unverifiedCount = 0
  let videosCount = 0
  let galleriesCount = 0
  let articlesCount = 0
  let mediaCount = 0
  let draftCount = 0
  let pendingCommentsCount = 0
  let pendingReportsCount = 0
  let paidOrdersCount = 0
  let revenueCnyCents = 0
  let revenueUsdCents = 0
  let pendingItems: PendingItem[] = []
  let emailConfigured = false
  let emailProvider = 'none'
  let allowRegistration = true
  let requireEmailVerification = false
  let siteName = 'DCLILI'

  try {
    const [
      settings,
      emailCfg,
      uRes,
      vipRes,
      unverRes,
      vRes,
      gRes,
      aRes,
      mRes,
      dvRes,
      dgRes,
      daRes,
      pcRes,
      prRes,
      ordersRes,
    ] = await Promise.all([
      getSiteSettings(),
      getEffectiveEmailConfig(),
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
      payload.count({
        collection: 'users',
        where: { emailVerified: { equals: false } },
        overrideAccess: true,
      }),
      payload.count({ collection: 'videos', where: publishedWhere, overrideAccess: true }),
      payload.count({ collection: 'galleries', where: publishedWhere, overrideAccess: true }),
      payload.count({ collection: 'articles', where: publishedWhere, overrideAccess: true }),
      payload.count({ collection: 'media', overrideAccess: true }),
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

    siteName = settings.siteName || 'DCLILI'
    allowRegistration = settings.allowRegistration !== false
    requireEmailVerification = settings.requireEmailVerification === true
    emailConfigured = emailCfg.configured
    emailProvider = emailCfg.provider

    usersCount = uRes.totalDocs
    activeVipCount = vipRes.totalDocs
    unverifiedCount = unverRes.totalDocs
    videosCount = vRes.totalDocs
    galleriesCount = gRes.totalDocs
    articlesCount = aRes.totalDocs
    mediaCount = mRes.totalDocs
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
    for (const r of prRes.docs as Array<{ id: number; reason?: string | null; targetType?: string | null; targetId?: number | null }>) {
      const targetLabel = (r.targetType && TARGET_TYPE_LABELS[r.targetType]) || r.targetType || '内容'
      const reasonLabel = (r.reason && REPORT_REASON_LABELS[r.reason]) || r.reason || '待核查'
      items.push({
        key: `rep-${r.id}`,
        badge: '举报',
        title: `待处理举报 #${r.id}（${targetLabel} #${r.targetId ?? '-'}）`,
        meta: reasonLabel,
        href: `/admin/collections/reports/${r.id}`,
      })
    }
    for (const v of dvRes.docs as Array<{ id: number; title?: string | null }>) {
      items.push({
        key: `v-${v.id}`,
        badge: '视频草稿',
        title: v.title || `未命名视频 #${v.id}`,
        meta: '待审核 / 发布',
        href: `/admin/collections/videos/${v.id}`,
      })
    }
    for (const g of dgRes.docs as Array<{ id: number; title?: string | null }>) {
      items.push({
        key: `g-${g.id}`,
        badge: '图集草稿',
        title: g.title || `未命名图集 #${g.id}`,
        meta: '待审核 / 发布',
        href: `/admin/collections/galleries/${g.id}`,
      })
    }
    for (const a of daRes.docs as Array<{ id: number; title?: string | null }>) {
      items.push({
        key: `a-${a.id}`,
        badge: '文章草稿',
        title: a.title || `未命名文章 #${a.id}`,
        meta: '待审核 / 发布',
        href: `/admin/collections/articles/${a.id}`,
      })
    }
    pendingItems = items.slice(0, 5)
  } catch (err) {
    console.error('[AdminDashboardOverview] failed to load metrics:', err)
  }

  const totalContent = videosCount + galleriesCount + articlesCount
  const totalPending = draftCount + pendingCommentsCount + pendingReportsCount
  const adminEmail = typeof user?.email === 'string' ? user.email : '管理员'

  return (
    <section className="dc-dash" aria-label="控制台概览">
      {/* 顶部欢迎栏与快捷新建操作 */}
      <div className="dc-dash__hero">
        <div className="dc-dash__hero-copy">
          <div className="dc-dash__eyebrow">
            <span>{siteName} 管理控制台</span>
            <span className="dc-dash__dot" aria-hidden="true" />
            <span>{adminEmail}</span>
          </div>
          <h1 className="dc-dash__title">工作台概览</h1>
          <div className="dc-dash__status-row">
            <Link href="/admin-tools?tab=integrations" prefetch={false} className="dc-dash__pill">
              <span className={`dc-dash__indicator ${emailConfigured ? 'is-ok' : 'is-warn'}`} />
              <span>{emailConfigured ? `邮件发信就绪（${emailProvider === 'resend' ? 'Resend' : 'SMTP'}）` : '邮件发信未配置'}</span>
            </Link>
            <Link href="/admin-tools?tab=notify" prefetch={false} className="dc-dash__pill">
              <span className={`dc-dash__indicator ${allowRegistration ? 'is-ok' : 'is-muted'}`} />
              <span>
                注册{allowRegistration ? '开放' : '关闭'}
                {requireEmailVerification ? ' · 需邮箱验证' : ''}
              </span>
            </Link>
          </div>
        </div>

        <div className="dc-dash__actions">
          <Link href="/admin/collections/videos/create" prefetch={false} className="dc-dash__btn dc-dash__btn--primary">
            + 发布视频
          </Link>
          <Link href="/admin/collections/galleries/create" prefetch={false} className="dc-dash__btn">
            + 新建图集
          </Link>
          <Link href="/admin/collections/articles/create" prefetch={false} className="dc-dash__btn">
            + 新建文章
          </Link>
          <Link href="/admin-tools?tab=bulk" prefetch={false} className="dc-dash__btn">
            批量导入
          </Link>
        </div>
      </div>

      {/* 核心数据指标卡片 */}
      <div className="dc-dash__kpis">
        <Link href="/admin/collections/users" prefetch={false} className="dc-dash__kpi">
          <span className="dc-dash__kpi-label">注册用户</span>
          <strong className="dc-dash__kpi-value">{usersCount}</strong>
          <span className="dc-dash__kpi-sub">
            有效 VIP {activeVipCount}
            {unverifiedCount > 0 ? ` · 未验证 ${unverifiedCount}` : ''}
          </span>
        </Link>

        <Link href="/admin-tools?tab=manage" prefetch={false} className="dc-dash__kpi">
          <span className="dc-dash__kpi-label">已发布内容</span>
          <strong className="dc-dash__kpi-value">{totalContent}</strong>
          <span className="dc-dash__kpi-sub">
            视频 {videosCount} · 图集 {galleriesCount} · 文章 {articlesCount}
          </span>
        </Link>

        <Link href="/admin-tools?tab=review" prefetch={false} className={`dc-dash__kpi ${totalPending > 0 ? 'dc-dash__kpi--alert' : ''}`}>
          <span className="dc-dash__kpi-label">待审待办</span>
          <strong className="dc-dash__kpi-value">{totalPending}</strong>
          <span className="dc-dash__kpi-sub">
            草稿 {draftCount} · 评论 {pendingCommentsCount} · 举报 {pendingReportsCount}
          </span>
        </Link>

        <Link href="/admin/collections/orders" prefetch={false} className="dc-dash__kpi">
          <span className="dc-dash__kpi-label">已付订单 / 营收</span>
          <strong className="dc-dash__kpi-value">{paidOrdersCount}</strong>
          <span className="dc-dash__kpi-sub">{formatCents(revenueCnyCents, revenueUsdCents)}</span>
        </Link>

        <Link href="/admin/collections/media" prefetch={false} className="dc-dash__kpi">
          <span className="dc-dash__kpi-label">媒体库资源</span>
          <strong className="dc-dash__kpi-value">{mediaCount}</strong>
          <span className="dc-dash__kpi-sub">点击浏览媒体与孤儿清理</span>
        </Link>
      </div>

      {/* 双栏工作区：待办队列 + 高频运营工具直达 */}
      <div className="dc-dash__panels">
        <div className="dc-dash__panel">
          <div className="dc-dash__panel-head">
            <h2>待处理队列</h2>
            <Link href="/admin-tools?tab=review" prefetch={false} className="dc-dash__panel-more">
              全部待办 →
            </Link>
          </div>

          {pendingItems.length === 0 ? (
            <div className="dc-dash__empty">
              <p>当前没有待审核稿件或未处理举报，一切运行正常。</p>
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
            <h2>高频运营直达</h2>
            <Link href="/admin-tools" prefetch={false} className="dc-dash__panel-more">
              打开工具箱 →
            </Link>
          </div>

          <div className="dc-dash__shortcuts">
            <Link href="/admin-tools?tab=notify" prefetch={false} className="dc-dash__shortcut">
              <strong>站点设置与注册开关</strong>
              <span>基础信息、邮箱验证开关、公告与 SEO</span>
            </Link>
            <Link href="/admin-tools?tab=integrations" prefetch={false} className="dc-dash__shortcut">
              <strong>邮件 SMTP 与服务密钥</strong>
              <span>SMTP/Resend 发信校验、支付、Turnstile、R2</span>
            </Link>
            <Link href="/admin-tools?tab=analytics" prefetch={false} className="dc-dash__shortcut">
              <strong>数据看板与定时排期</strong>
              <span>日趋势转化、热门搜索词与 VIP 到期提醒</span>
            </Link>
            <Link href="/admin-tools?tab=vip" prefetch={false} className="dc-dash__shortcut">
              <strong>VIP 卡密与会员发放</strong>
              <span>批量制卡、渠道核销报表与手动赠 VIP</span>
            </Link>
            <Link href="/admin-tools?tab=media" prefetch={false} className="dc-dash__shortcut">
              <strong>媒体瘦身与孤儿清理</strong>
              <span>WebP 压缩策略、历史大图瘦身与系统维护</span>
            </Link>
            <Link href="/admin-tools?tab=links" prefetch={false} className="dc-dash__shortcut">
              <strong>资源巡检与死链测活</strong>
              <span>全站缺图/404 封面检测与视频线路巡检</span>
            </Link>
          </div>
        </div>
      </div>

      <div className="dc-dash__divider-label">
        <span>数据模型与全部模块</span>
      </div>
    </section>
  )
}
