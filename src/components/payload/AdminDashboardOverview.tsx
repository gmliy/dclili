import {
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  KeyRound,
  Link2,
  Settings,
  Ticket,
} from 'lucide-react'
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
    for (const r of prRes.docs as Array<{
      id: number
      reason?: string | null
      targetType?: string | null
      targetId?: number | null
    }>) {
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
        badge: '视频',
        title: v.title || `未命名视频 #${v.id}`,
        meta: '待审核',
        href: `/admin/collections/videos/${v.id}`,
      })
    }
    for (const g of dgRes.docs as Array<{ id: number; title?: string | null }>) {
      items.push({
        key: `g-${g.id}`,
        badge: '图集',
        title: g.title || `未命名图集 #${g.id}`,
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
  const adminEmail = typeof user?.email === 'string' ? user.email : '管理员'

  return (
    <section className="dc-dash" aria-label="工作台总览">
      {/* 开放式极简页头：直接落于画布之上，告别套娃盒子 */}
      <header className="dc-dash__hero">
        <div className="dc-dash__hero-copy">
          <h1 className="dc-dash__title">工作台</h1>
          <div className="dc-dash__status-line">
            <span className="dc-dash__meta-item">{siteName}</span>
            <span className="dc-dash__sep" aria-hidden="true">·</span>
            <Link href="/admin-tools?tab=integrations" prefetch={false} className="dc-dash__status-link">
              <span className={`dc-dash__dot ${emailConfigured ? 'is-ok' : 'is-warn'}`} />
              <span>
                {emailConfigured
                  ? `邮件发信就绪（${emailProvider === 'resend' ? 'Resend' : 'SMTP'}）`
                  : '邮件发信未配置'}
              </span>
            </Link>
            <span className="dc-dash__sep" aria-hidden="true">·</span>
            <Link href="/admin/globals/site-settings" prefetch={false} className="dc-dash__status-link">
              <span className={`dc-dash__dot ${allowRegistration ? 'is-ok' : 'is-muted'}`} />
              <span>
                注册{allowRegistration ? '开放' : '关闭'}
                {requireEmailVerification ? '（需验证邮箱）' : ''}
              </span>
            </Link>
            <span className="dc-dash__sep dc-dash__sep--desktop" aria-hidden="true">·</span>
            <span className="dc-dash__meta-item dc-dash__meta-item--desktop">{adminEmail}</span>
          </div>
        </div>

        <div className="dc-dash__actions">
          <Link href="/admin/collections/videos/create" prefetch={false} className="dc-dash__btn dc-dash__btn--primary">
            新建视频
          </Link>
          <Link href="/admin/collections/galleries/create" prefetch={false} className="dc-dash__btn">
            新建图集
          </Link>
          <Link href="/admin/collections/media/create" prefetch={false} className="dc-dash__btn">
            上传媒体
          </Link>
          <Link href="/admin-tools?tab=bulk" prefetch={false} className="dc-dash__btn">
            批量导入
          </Link>
        </div>
      </header>

      {/* 5 列独立指标卡（拆分已付订单与媒体库） */}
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

        <Link
          href="/admin-tools?tab=review"
          prefetch={false}
          className={`dc-dash__kpi ${totalPending > 0 ? 'dc-dash__kpi--alert' : ''}`}
        >
          <span className="dc-dash__kpi-label">待处理事项</span>
          <strong className="dc-dash__kpi-value">{totalPending}</strong>
          <span className="dc-dash__kpi-sub">
            草稿 {draftCount} · 评论 {pendingCommentsCount} · 举报 {pendingReportsCount}
          </span>
        </Link>

        <Link href="/admin/collections/orders" prefetch={false} className="dc-dash__kpi">
          <span className="dc-dash__kpi-label">已付订单</span>
          <strong className="dc-dash__kpi-value">{paidOrdersCount}</strong>
          <span className="dc-dash__kpi-sub">{formatCents(revenueCnyCents, revenueUsdCents)}</span>
        </Link>

        <Link href="/admin/collections/media" prefetch={false} className="dc-dash__kpi">
          <span className="dc-dash__kpi-label">媒体库</span>
          <strong className="dc-dash__kpi-value">{mediaCount}</strong>
          <span className="dc-dash__kpi-sub">图片与封面资源总数</span>
        </Link>
      </div>

      {/* 宽松双栏工作区：无嵌套重边框 */}
      <div className="dc-dash__panels">
        <div className="dc-dash__panel">
          <div className="dc-dash__panel-head">
            <h2>待处理队列</h2>
            <Link href="/admin-tools?tab=review" prefetch={false} className="dc-dash__panel-more">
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
            <Link href="/admin-tools" prefetch={false} className="dc-dash__panel-more">
              打开工具箱 →
            </Link>
          </div>

          <div className="dc-dash__quick-rows">
            <Link href="/admin/globals/site-settings" prefetch={false} className="dc-dash__quick-row">
              <span className="dc-dash__quick-icon">
                <Settings size={15} strokeWidth={1.75} />
              </span>
              <div className="dc-dash__quick-copy">
                <strong>站点设置与注册策略</strong>
                <span>品牌信息、注册与邮箱验证、公告导航、SEO 与图片压缩</span>
              </div>
              <ArrowUpRight size={15} className="dc-dash__quick-arrow" />
            </Link>

            <Link href="/admin-tools?tab=integrations" prefetch={false} className="dc-dash__quick-row">
              <span className="dc-dash__quick-icon">
                <KeyRound size={15} strokeWidth={1.75} />
              </span>
              <div className="dc-dash__quick-copy">
                <strong>邮件发信与第三方密钥</strong>
                <span>SMTP / Resend 连通性校验、在线支付、人机验证与对象存储</span>
              </div>
              <ArrowUpRight size={15} className="dc-dash__quick-arrow" />
            </Link>

            <Link href="/admin-tools?tab=analytics" prefetch={false} className="dc-dash__quick-row">
              <span className="dc-dash__quick-icon">
                <BarChart3 size={15} strokeWidth={1.75} />
              </span>
              <div className="dc-dash__quick-copy">
                <strong>数据看板与定时排期</strong>
                <span>转化趋势、热门搜索词统计与定时内容发布队列</span>
              </div>
              <ArrowUpRight size={15} className="dc-dash__quick-arrow" />
            </Link>

            <Link href="/admin-tools?tab=vip" prefetch={false} className="dc-dash__quick-row">
              <span className="dc-dash__quick-icon">
                <Ticket size={15} strokeWidth={1.75} />
              </span>
              <div className="dc-dash__quick-copy">
                <strong>VIP 卡密与会员发放</strong>
                <span>批量制卡、导出核销报表与手动赠送会员时长</span>
              </div>
              <ArrowUpRight size={15} className="dc-dash__quick-arrow" />
            </Link>

            <Link href="/admin-tools?tab=inspect" prefetch={false} className="dc-dash__quick-row">
              <span className="dc-dash__quick-icon">
                <Link2 size={15} strokeWidth={1.75} />
              </span>
              <div className="dc-dash__quick-copy">
                <strong>巡检与例行维护</strong>
                <span>媒体压缩与孤儿清理、资源死链测活、过期订单与 VIP 清理</span>
              </div>
              <ArrowUpRight size={15} className="dc-dash__quick-arrow" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
