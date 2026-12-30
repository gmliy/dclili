import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  Crown,
  Film,
  Images,
  ShieldCheck,
} from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { type DisplayPlan, VipPlanGrid } from '@/components/VipPlanGrid'
import { VipRedeemCard } from '@/components/VipRedeemCard'
import { formatPrice, getPaymentCapabilities } from '@/lib/payment'
import {
  formatDateTime,
  getCurrentUser,
  getDisplayName,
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
    title: `${siteName} 会员`,
    description: `开通或续费 ${siteName} 会员，全站高清视频、原图写真与专栏文章无限制浏览`,
    path: '/vip',
    settings,
  })
}

const VIP_PERKS = [
  {
    icon: Film,
    title: '高清视频',
    description: '全站会员视频无限制观看，自动保存最近播放记录。',
  },
  {
    icon: Images,
    title: '原图写真',
    description: '完整浏览高分辨率写真套图与专题画廊。',
  },
  {
    icon: BookOpen,
    title: '专栏文章',
    description: '无限制阅读全站深度专栏与专题长文。',
  },
  {
    icon: ShieldCheck,
    title: '即时生效',
    description: '开通或兑换后立即生效，续费自动顺延剩余时长。',
  },
]

const VIP_FAQS = [
  {
    q: '开通或兑换后多久生效？',
    a: '支付完成或兑换成功后立即生效，刷新页面即可浏览全站会员内容。',
  },
  {
    q: '有效期内续费会覆盖剩余时长吗？',
    a: '不会。新购或兑换的时长会在当前剩余有效期基础上自动顺延；永久会员不受影响。',
  },
  {
    q: '兑换码如何使用？',
    a: '登录账号后，在本页「卡密兑换」或「个人中心」直接粘贴兑换码提交即可完成开通或续费。',
  },
]

export default async function VipPage({
  searchParams,
}: {
  searchParams: Promise<{ canceled?: string; failed?: string; paid?: string }>
}) {
  const [{ canceled, failed, paid }, user, payload, settings] = await Promise.all([
    searchParams,
    getCurrentUser(),
    getPayloadClient(),
    getSiteSettings(),
  ])

  const siteName = settings.siteName || 'DCLILI'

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
      { name: '会员', path: '/vip' },
    ],
    getServerUrl(),
  )

  const hasPlans = plans.length > 0
  const statusLabel = !user
    ? '未登录'
    : user.role === 'admin'
      ? '管理员'
      : isLifetimeVip
        ? '永久会员'
        : isExpiringSoon
          ? `剩余 ${remainingDays} 天`
          : vipActive
            ? '会员生效中'
            : isExpired
              ? '已过期'
              : '普通账号'

  return (
    <div className="mx-auto max-w-[1040px] space-y-7 pb-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd).replace(/</g, '\\u003c') }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, '\\u003c') }}
      />

      {/* 支付结果状态反馈 */}
      {paid === '1' && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-[10px] border px-4 py-3 text-[13px]"
          style={{
            backgroundColor: 'var(--success-soft)',
            borderColor: 'var(--success-border)',
            color: 'var(--success)',
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>支付已完成，会员权益已自动生效。</span>
        </div>
      )}

      {(canceled === '1' || failed === '1') && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-[10px] border px-4 py-3 text-[13px]"
          style={{
            backgroundColor: failed === '1' ? 'var(--danger-soft)' : 'var(--warning-soft)',
            borderColor: failed === '1' ? 'var(--danger-border)' : 'var(--warning-border)',
            color: failed === '1' ? 'var(--danger)' : 'var(--warning)',
          }}
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            {failed === '1'
              ? '支付未完成，请重试或使用卡密兑换。'
              : '已取消本次支付，可随时重新开通。'}
          </span>
        </div>
      )}

      {/* 顶部核心区：左侧深炭黑哑光质感会员身份卡 + 右侧紧凑卡密兑换功能卡 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
        <section
          data-testid="vip-identity-card"
          aria-label="会员身份卡"
          className="relative flex flex-col justify-between overflow-hidden rounded-[12px] p-5 sm:p-6 lg:col-span-7"
          style={{
            backgroundColor: '#161618',
            border: '1px solid rgba(197, 165, 114, 0.34)',
            color: '#F5F5F5',
          }}
        >
          {/* 顶部克制香槟金发丝线 */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
            style={{ backgroundColor: 'rgba(197, 165, 114, 0.65)' }}
          />

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Crown className="h-4 w-4 shrink-0" style={{ color: '#D4B785' }} strokeWidth={1.8} />
                <span
                  className="text-[11.5px] font-medium tracking-[0.16em] uppercase"
                  style={{ color: '#D4B785' }}
                >
                  {siteName} MEMBERSHIP
                </span>
              </div>

              <span
                className="tabular-nums inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11.5px] font-medium"
                style={
                  isExpiringSoon
                    ? {
                        backgroundColor: 'rgba(250, 204, 21, 0.14)',
                        color: '#FDE047',
                        border: '1px solid rgba(250, 204, 21, 0.28)',
                      }
                    : vipActive
                      ? {
                          backgroundColor: 'rgba(197, 165, 114, 0.16)',
                          color: '#E6CFA3',
                          border: '1px solid rgba(197, 165, 114, 0.36)',
                        }
                      : {
                          backgroundColor: 'rgba(255, 255, 255, 0.08)',
                          color: '#B8B8BE',
                          border: '1px solid rgba(255, 255, 255, 0.12)',
                        }
                }
              >
                {isExpiringSoon && <Clock className="h-3 w-3" />}
                <span>{statusLabel}</span>
              </span>
            </div>

            <div className="space-y-1.5">
              <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-white sm:text-[26px]">
                {siteName} 会员
              </h1>
              <p className="text-[13.5px] leading-relaxed" style={{ color: '#B4B4BC' }}>
                {user
                  ? isLifetimeVip
                    ? `${getDisplayName(user)} · 已拥有全站永久访问权限`
                    : vipActive && user.vipExpiresAt
                      ? `${getDisplayName(user)} · 有效期至 ${formatDateTime(user.vipExpiresAt)}`
                      : isExpired
                        ? `${getDisplayName(user)} · 会员已到期，兑换或续费立即恢复权益`
                        : `${getDisplayName(user)} · 开通或兑换卡密，畅享全站视频、写真与专栏`
                  : '登录后开通或兑换卡密，畅享全站高清视频、原图写真与专栏文章'}
              </p>
            </div>
          </div>

          <div
            className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-3.5 text-[12.5px]"
            style={{ borderColor: 'rgba(255, 255, 255, 0.1)' }}
          >
            {user ? (
              <>
                <span className="tabular-nums truncate" style={{ color: '#9A9AA3' }}>
                  {vipActive && !isLifetimeVip && user.vipExpiresAt
                    ? `到期时间：${formatDateTime(user.vipExpiresAt)}`
                    : isLifetimeVip
                      ? '到期时间：永久有效'
                      : `当前账号：${user.email}`}
                </span>
                <Link
                  prefetch={false}
                  href="/account?tab=records"
                  className="shrink-0 font-medium transition-opacity hover:opacity-80"
                  style={{ color: '#DFC596' }}
                >
                  {recentOrders.length > 0 ? '订单记录 →' : '个人中心 →'}
                </Link>
              </>
            ) : (
              <>
                <span style={{ color: '#9A9AA3' }}>已有账号？登录后可查看当前有效期</span>
                <Link
                  prefetch={false}
                  href="/login?redirect=/vip"
                  className="inline-flex min-h-[34px] shrink-0 items-center rounded-[6px] px-3 text-[12.5px] font-medium transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: '#D4B785',
                    color: '#161618',
                  }}
                >
                  登录账号
                </Link>
              </>
            )}
          </div>
        </section>

        <div className="lg:col-span-5">
          <VipRedeemCard isLoggedIn={Boolean(user)} primary={!hasPlans} />
        </div>
      </div>

      {/* 在线套餐（仅有上架套餐时展示） */}
      {hasPlans && (
        <VipPlanGrid
          plans={plans}
          stripeEnabled={caps.stripeEnabled}
          epayEnabled={caps.epayEnabled}
          isLoggedIn={Boolean(user)}
          isLifetimeVip={isLifetimeVip}
        />
      )}

      {/* 最近订单速览（仅已登录且存在订单时展示） */}
      {user && recentOrders.length > 0 && (
        <section
          className="cv-auto rounded-[12px] border p-5"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
              最近订单
            </h2>
            <Link
              prefetch={false}
              href="/account?tab=records"
              className="text-[12.5px] transition-colors hover:text-[var(--text)]"
              style={{ color: 'var(--text-muted)' }}
            >
              全部订单 →
            </Link>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {recentOrders.map((order) => (
              <div
                key={order.id}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-medium" style={{ color: 'var(--text)' }}>
                    {order.planName}
                  </p>
                  <p className="tabular-nums mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {formatPrice(order.amountCents, order.currency)} · {formatDateTime(order.createdAt)}
                  </p>
                </div>
                <span
                  className="shrink-0 rounded-[4px] px-2 py-0.5 text-[11.5px] font-medium"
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

      {/* 会员权益：2×2 细边框卡片网格 */}
      <section className="cv-auto space-y-3.5">
        <h2 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
          会员权益
        </h2>

        <div data-testid="vip-perks-grid" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {VIP_PERKS.map((perk) => {
            const Icon = perk.icon
            return (
              <div
                key={perk.title}
                className="flex items-start gap-3.5 rounded-[10px] border p-4 sm:p-5"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                }}
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={1.65} />
                </span>
                <div className="min-w-0 space-y-1">
                  <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                    {perk.title}
                  </h3>
                  <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {perk.description}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* 常见问题（收紧间距，饱满节奏） */}
      <section className="cv-auto space-y-3">
        <h2 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
          常见问题
        </h2>

        <div
          className="divide-y rounded-[10px] border"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          {VIP_FAQS.map((item) => (
            <details key={item.q} className="group px-4 sm:px-5" style={{ borderColor: 'var(--border)' }}>
              <summary className="flex min-h-[46px] cursor-pointer list-none items-center justify-between gap-4 py-3 text-[13.5px] font-medium transition-colors hover:opacity-80 [&::-webkit-details-marker]:hidden">
                <span style={{ color: 'var(--text)' }}>{item.q}</span>
                <ChevronDown
                  className="h-4 w-4 shrink-0 transition-transform duration-200 group-open:rotate-180"
                  style={{ color: 'var(--text-muted)' }}
                />
              </summary>
              <p
                className="pb-3.5 text-[13px] leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {item.a}
              </p>
            </details>
          ))}
        </div>
      </section>
    </div>
  )
}
