import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  Crown,
  Film,
  Images,
  Receipt,
  ShieldCheck,
} from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { EmptyState } from '@/components/EmptyState'
import { type DisplayPlan, VipPlanGrid } from '@/components/VipPlanGrid'
import { VipRedeemCard } from '@/components/VipRedeemCard'
import { formatPrice, getPaymentCapabilities } from '@/lib/payment'
import {
  formatDateTime,
  getCurrentUser,
  getPayloadClient,
  getServerUrl,
  getSiteSettings,
  hasVipAccess,
} from '@/lib/payload'
import { getCachedOrCompute } from '@/lib/runtimeCache'
import { buildBreadcrumbJsonLd, buildPageMetadata } from '@/lib/seo'
import type { Order, Plan } from '@/payload-types'

export const dynamic = 'force-dynamic'

const EXPIRING_SOON_MS = 7 * 24 * 60 * 60 * 1000

const ORDER_STATUS_LABEL: Record<Order['status'], string> = {
  pending: '待支付',
  paid: '已支付',
  failed: '已关闭',
  refunded: '已退款',
}

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const siteName = settings.siteName || 'DCLILI'
  return buildPageMetadata({
    title: 'VIP 会员中心',
    description: `开通或续费 ${siteName} VIP 会员，解锁全站 VIP 专属视频、高清图集与专栏文章`,
    path: '/vip',
    settings,
  })
}

const VIP_PERKS = [
  {
    icon: Film,
    title: '全站高清视频无限制',
    description: '解锁所有 VIP 专属影像与多线路高清播放源，无广告干扰，支持流畅切线与进度记忆。',
  },
  {
    icon: Images,
    title: '高清写真与原图全览',
    description: '完整浏览高分辨率摄影套图与专题合集，畅享沉浸式全屏画廊与快捷切换体验。',
  },
  {
    icon: BookOpen,
    title: '深度专栏全文畅读',
    description: '阅读所有编辑部深度特稿、人物专访与视觉文化评论，随时收藏与回看。',
  },
  {
    icon: ShieldCheck,
    title: '权益即开即用与顺延',
    description: '在线支付或卡密兑换成功后即时生效，重复续费自动在现有有效期基础上累加顺延。',
  },
]

const VIP_FAQS = [
  {
    q: '支付或兑换卡密后多久生效？',
    a: '支付完成回调或提交有效兑换码后系统立即自动开通 VIP 权限，无需人工等待。',
  },
  {
    q: '在 VIP 有效期内再次续费会覆盖原时长吗？',
    a: '不会覆盖。系统会自动在您当前剩余有效期的基础上顺延对应天数；若兑换永久卡密，则直接升级为永久 VIP。',
  },
  {
    q: '在哪里使用管理员发放的 VIP 兑换码？',
    a: '您可直接在本页下方「卡密兑换激活」区域，或前往「个人中心 → 账号与 VIP」输入如 DCLI-XXXX-XXXX-XXXX 立即激活。',
  },
]

export default async function VipPage({
  searchParams,
}: {
  searchParams: Promise<{ canceled?: string; failed?: string; paid?: string }>
}) {
  const [{ canceled, failed, paid }, user, payload] = await Promise.all([
    searchParams,
    getCurrentUser(),
    getPayloadClient(),
  ])

  const [plansRes, recentOrdersRes] = await Promise.all([
    getCachedOrCompute(
      'plans:active',
      120_000,
      () =>
        payload.find({
          collection: 'plans',
          where: { active: { equals: true } },
          sort: 'sortOrder',
          limit: 12,
          pagination: false,
          depth: 0,
          select: {
            name: true,
            priceCents: true,
            originalPriceCents: true,
            currency: true,
            durationDays: true,
            badge: true,
            description: true,
            features: true,
          } as never,
        }),
      { staleWhileRevalidateMs: 300_000 },
    ),
    user
      ? payload.find({
          collection: 'orders',
          where: { user: { equals: user.id } },
          sort: '-createdAt',
          limit: 3,
          pagination: false,
          depth: 0,
          select: {
            planName: true,
            amountCents: true,
            currency: true,
            status: true,
            createdAt: true,
          } as never,
          overrideAccess: true,
        })
      : Promise.resolve({ docs: [] }),
  ])

  const plans: DisplayPlan[] = (plansRes.docs as Plan[]).map((p) => ({
    id: p.id,
    name: p.name,
    priceText: formatPrice(p.priceCents, p.currency),
    priceCents: p.priceCents,
    originalPriceText:
      typeof p.originalPriceCents === 'number' && p.originalPriceCents > p.priceCents
        ? formatPrice(p.originalPriceCents, p.currency)
        : null,
    originalPriceCents: p.originalPriceCents ?? null,
    currency: p.currency,
    durationDays: p.durationDays,
    badge: p.badge ?? null,
    description: p.description ?? null,
    features: (p.features || []).map((f) => f.text).filter(Boolean),
  }))

  const recentOrders = recentOrdersRes.docs as Order[]
  const caps = await getPaymentCapabilities()
  const vipActive = hasVipAccess(user)
  const isLifetimeVip = Boolean(
    user && (user.role === 'admin' || (user.role === 'vip' && !user.vipExpiresAt)),
  )

  const expiresMs = user?.vipExpiresAt ? new Date(user.vipExpiresAt).getTime() : NaN
  const nowMs = Date.now()
  const isExpiringSoon = Boolean(
    vipActive &&
      !isLifetimeVip &&
      Number.isFinite(expiresMs) &&
      expiresMs > nowMs &&
      expiresMs - nowMs <= EXPIRING_SOON_MS,
  )
  const isExpired = Boolean(
    user && !vipActive && Number.isFinite(expiresMs) && expiresMs <= nowMs,
  )
  const remainingDays =
    vipActive && Number.isFinite(expiresMs) && expiresMs > nowMs
      ? Math.max(1, Math.ceil((expiresMs - nowMs) / (24 * 60 * 60 * 1000)))
      : null

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: VIP_FAQS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  }

  const breadcrumbJsonLd = buildBreadcrumbJsonLd(
    [
      { name: '首页', path: '/' },
      { name: 'VIP 会员中心', path: '/vip' },
    ],
    getServerUrl(),
  )

  return (
    <div className="mx-auto max-w-[1160px] space-y-12 pb-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, '\\u003c') }}
      />
      {/* VIP 顶栏与实时会员状态 */}
      <section className="border-b pb-8 pt-1" style={{ borderColor: 'var(--border)' }}>
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-end">
          <div className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-[11px] font-semibold tracking-wide"
                style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
              >
                <Crown className="h-3.5 w-3.5" />
                VIP 会员
              </span>
              {vipActive && !isExpiringSoon && (
                <span
                  className="rounded-[4px] border px-2.5 py-0.5 text-[12px] font-medium"
                  style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text)' }}
                >
                  {isLifetimeVip ? '永久权益生效中' : '当前已生效'}
                </span>
              )}
              {isExpiringSoon && (
                <span
                  className="inline-flex items-center gap-1 rounded-[4px] px-2.5 py-0.5 text-[12px] font-medium"
                  style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
                >
                  <Clock className="h-3.5 w-3.5" />
                  即将到期（剩余约 {remainingDays} 天）
                </span>
              )}
              {isExpired && (
                <span
                  className="rounded-[4px] px-2.5 py-0.5 text-[12px] font-medium"
                  style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}
                >
                  会员已过期
                </span>
              )}
            </div>

            <h1 className="page-title">
              解锁全站高清影像、写真套图与深度专栏
            </h1>

            <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              一次开通，跨设备畅享全站无限制流媒体播放、原始比例高清摄影画廊与深度专栏特稿。
            </p>
          </div>

          {/* 右侧会员状态卡 */}
          <div
            className="rounded-[10px] border p-5 lg:col-span-5"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: vipActive ? 'var(--border-strong)' : 'var(--border)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>当前会员状态</span>
              <span
                className="rounded-[4px] px-2 py-0.5 text-[11px] font-semibold"
                style={
                  vipActive
                    ? { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                    : { backgroundColor: 'var(--surface)', color: 'var(--text-secondary)' }
                }
              >
                {!user
                  ? '未登录'
                  : user.role === 'admin'
                    ? '管理员'
                    : isLifetimeVip
                      ? '永久 VIP'
                      : vipActive
                        ? 'VIP 生效中'
                        : isExpired
                          ? '已过期'
                          : '普通会员'}
              </span>
            </div>

            <p className="mt-3 text-[13px] leading-relaxed" style={{ color: 'var(--text-body)' }}>
              {!user
                ? '登录账号后即可在线订阅 VIP 会员，或使用官方卡密兑换码立即激活权益。'
                : isLifetimeVip
                  ? '你当前拥有永久 VIP / 管理员权限，可无限制访问全站全部高清内容。'
                  : vipActive && user.vipExpiresAt
                    ? isExpiringSoon
                      ? `你的 VIP 权益将于 ${formatDateTime(user.vipExpiresAt)} 到期，立即续费可无缝顺延时长。`
                      : `你的 VIP 权益有效至 ${formatDateTime(user.vipExpiresAt)}，续费将自动累加时长。`
                    : isExpired && user.vipExpiresAt
                      ? `你的 VIP 会员已于 ${formatDateTime(user.vipExpiresAt)} 到期，选择下方套餐或输入兑换码即可重新激活。`
                      : '当前为普通会员账号，选择下方方案在线开通或输入卡密即可解锁全站 VIP 内容。'}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {!user ? (
                <Link prefetch={false} href="/login?redirect=/vip" className="btn-primary h-9 px-4 text-[13px]">
                  登录账号
                </Link>
              ) : (
                <Link prefetch={false} href="/account?tab=records" className="btn-outline h-9 px-3.5 text-[13px]">
                  <Receipt className="h-3.5 w-3.5" />
                  <span>查看我的订单</span>
                </Link>
              )}
              <a href="#redeem" className="btn-ghost h-9 px-3 text-[13px]">
                使用卡密兑换 ↓
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 支付结果状态反馈 */}
      {paid === '1' && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-[6px] border px-4 py-3 text-sm"
          style={{
            backgroundColor: 'var(--success-soft)',
            borderColor: 'var(--success)',
            color: 'var(--success)',
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>支付已完成，你的 VIP 会员权益已自动生效。</span>
        </div>
      )}

      {(canceled === '1' || failed === '1') && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-[6px] border px-4 py-3 text-sm"
          style={{
            backgroundColor: failed === '1' ? 'var(--danger-soft)' : 'var(--warning-soft)',
            borderColor: failed === '1' ? 'var(--danger)' : 'var(--warning)',
            color: failed === '1' ? 'var(--danger)' : 'var(--warning)',
          }}
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            {failed === '1'
              ? '本次支付未能完成，请检查支付方式后重新尝试，或使用卡密兑换。'
              : '你已取消本次支付，如需开通可随时重新选择下方会员方案。'}
          </span>
        </div>
      )}

      {/* 套餐价格网格 */}
      {plans.length > 0 ? (
        <VipPlanGrid
          plans={plans}
          stripeEnabled={caps.stripeEnabled}
          epayEnabled={caps.epayEnabled}
          isLoggedIn={Boolean(user)}
          isLifetimeVip={isLifetimeVip}
        />
      ) : (
        <EmptyState
          title="暂未上架在线会员套餐"
          description="管理员可在 /admin 后台的「会员套餐」中添加月卡/季卡/年卡套餐，或直接使用下方 VIP 卡密兑换码开通会员。"
          actionLabel={user?.role === 'admin' ? '前往后台添加套餐' : '前往个人中心'}
          actionHref={user?.role === 'admin' ? '/admin/collections/plans' : '/account#vip'}
        />
      )}

      {/* 内联卡密兑换区 */}
      <VipRedeemCard isLoggedIn={Boolean(user)} />

      {/* 最近订单状态速览（已登录且存在订单时展示） */}
      {user && recentOrders.length > 0 && (
        <section className="cv-auto space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              最近订单状态
            </h2>
            <Link
              prefetch={false}
              href="/account?tab=records"
              className="text-[13px] font-medium hover:underline"
              style={{ color: 'var(--text-secondary)' }}
            >
              全部订单 →
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {recentOrders.map((order) => (
              <div
                key={order.id}
                className="flex items-center justify-between gap-3 rounded-[8px] border px-4 py-3.5"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                }}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium" style={{ color: 'var(--text)' }}>
                    {order.planName}
                  </p>
                  <p className="tabular-nums mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {formatPrice(order.amountCents, order.currency)} · {formatDateTime(order.createdAt)}
                  </p>
                </div>
                <span
                  className="shrink-0 rounded-[4px] px-2 py-0.5 text-xs font-medium"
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
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 会员核心权益 */}
      <section className="cv-auto space-y-5 border-t pt-10" style={{ borderColor: 'var(--border)' }}>
        <h2 className="section-title">会员核心权益</h2>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {VIP_PERKS.map((perk) => {
            const Icon = perk.icon
            return (
              <div
                key={perk.title}
                className="rounded-[8px] border p-5"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--border)',
                }}
              >
                <div
                  className="mb-3.5 inline-flex h-9 w-9 items-center justify-center rounded-[6px] border"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
                  {perk.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {perk.description}
                </p>
              </div>
            )
          })}
        </div>
      </section>

      {/* 常见问题 */}
      <section className="cv-auto space-y-5 border-t pt-10" style={{ borderColor: 'var(--border)' }}>
        <h2 className="section-title">常见问题</h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {VIP_FAQS.map((item) => (
            <div
              key={item.q}
              className="rounded-[8px] border p-5"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                {item.q}
              </h3>
              <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
