'use client'

import { Check, CreditCard, Crown, Loader2, Wallet } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { trackEvent } from '@/lib/analytics'

export type DisplayPlan = {
  id: number
  name: string
  priceText: string
  priceCents?: number
  originalPriceText?: string | null
  originalPriceCents?: number | null
  currency: 'CNY' | 'USD'
  durationDays: number
  badge: string | null
  description: string | null
  features: string[]
}

type VipPlanGridProps = {
  plans: DisplayPlan[]
  stripeEnabled: boolean
  epayEnabled: boolean
  isLoggedIn: boolean
  isLifetimeVip?: boolean
}

function formatDailyCost(priceCents: number | undefined, currency: 'CNY' | 'USD', days: number): string | null {
  if (!priceCents || days <= 1) return null
  const perDay = priceCents / 100 / days
  const symbol = currency === 'CNY' ? '¥' : '$'
  return `折合 ${symbol}${perDay.toFixed(2)} / 天`
}

export function VipPlanGrid({
  plans,
  stripeEnabled,
  epayEnabled,
  isLoggedIn,
  isLifetimeVip = false,
}: VipPlanGridProps) {
  const router = useRouter()
  const [loadingKey, setLoadingKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleCheckout = async (
    planId: number,
    provider: 'stripe' | 'epay_alipay' | 'epay_wxpay',
  ) => {
    if (isLifetimeVip) {
      setError('您当前已拥有永久 VIP / 管理员权限，无需重复购买套餐')
      return
    }
    if (!isLoggedIn) {
      router.push('/login?redirect=/vip')
      return
    }

    const key = `${planId}:${provider}`
    setLoadingKey(key)
    setError(null)
    let redirecting = false

    try {
      const res = await fetch('/site-api/payment/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId, provider }),
      })

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        checkoutUrl?: string
        error?: string
      }

      if (!res.ok || !data.ok || !data.checkoutUrl) {
        setError(data.error || '发起支付失败，请稍后重试')
        return
      }

      redirecting = true
      trackEvent('begin_checkout', { plan_id: String(planId), provider })
      window.location.href = data.checkoutUrl
    } catch {
      setError('网络异常，无法连接支付网关')
    } finally {
      if (!redirecting) {
        setLoadingKey(null)
      }
    }
  }

  return (
    <div className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-[6px] border px-4 py-3 text-sm"
          style={{
            backgroundColor: 'var(--danger-soft)',
            borderColor: 'var(--danger)',
            color: 'var(--danger)',
          }}
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {plans.map((plan) => {
          const highlighted = Boolean(plan.badge)
          const dailyCost = formatDailyCost(plan.priceCents, plan.currency, plan.durationDays)
          return (
            <div
              key={plan.id}
              className="flex flex-col rounded-[8px] border p-6 transition-colors sm:p-7"
              style={{
                backgroundColor: highlighted ? 'var(--surface-subtle)' : 'var(--surface)',
                borderColor: highlighted ? 'var(--text)' : 'var(--border)',
                borderWidth: highlighted ? '1.5px' : '1px',
                boxShadow: highlighted ? 'var(--shadow-sm)' : 'none',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3
                    className="flex items-center gap-2 text-lg font-semibold tracking-tight"
                    style={{ color: 'var(--text)' }}
                  >
                    <span>{plan.name}</span>
                  </h3>
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                    {plan.durationDays === 0 ? '一次开通 · 永久有效' : `有效期 ${plan.durationDays} 天`}
                  </p>
                </div>

                {plan.badge && (
                  <span
                    className="inline-flex shrink-0 items-center gap-1 rounded-[4px] px-2.5 py-1 text-[11px] font-semibold tracking-wide"
                    style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
                  >
                    <Crown className="h-3 w-3" />
                    {plan.badge}
                  </span>
                )}
              </div>

              <div className="mt-5">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span
                    className="tabular-nums text-[32px] font-semibold tracking-tight"
                    style={{ color: 'var(--text)' }}
                  >
                    {plan.priceText}
                  </span>
                  <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    / {plan.durationDays === 0 ? '永久' : `${plan.durationDays}天`}
                  </span>
                  {plan.originalPriceText &&
                    plan.originalPriceCents &&
                    plan.priceCents &&
                    plan.originalPriceCents > plan.priceCents && (
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="tabular-nums text-[13px] line-through"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {plan.originalPriceText}
                        </span>
                        <span
                          className="tabular-nums rounded-[4px] border px-1.5 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'var(--surface-subtle)',
                            borderColor: 'var(--border)',
                            color: 'var(--text)',
                          }}
                        >
                          省 {Math.round(((plan.originalPriceCents - plan.priceCents) / plan.originalPriceCents) * 100)}%
                        </span>
                      </span>
                    )}
                </div>
                {dailyCost && (
                  <p className="tabular-nums mt-1 text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {dailyCost}
                  </p>
                )}
              </div>

              {plan.description && (
                <p className="mt-3 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {plan.description}
                </p>
              )}

              {plan.features.length > 0 && (
                <ul
                  className="mt-6 space-y-3 border-t pt-5 text-sm"
                  style={{ borderColor: 'var(--border)', color: 'var(--text-body)' }}
                >
                  {plan.features.map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <Check
                        className="mt-0.5 h-4 w-4 shrink-0"
                        style={{ color: 'var(--text)' }}
                      />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-auto pt-6">
              <div
                className="space-y-2.5 border-t pt-5"
                style={{ borderColor: 'var(--border)' }}
              >
                {isLifetimeVip ? (
                  <div
                    className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] border px-4 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--vip-soft)',
                      borderColor: 'var(--vip-border)',
                      color: 'var(--vip-text)',
                    }}
                  >
                    <Crown className="h-4 w-4" />
                    <span>当前已是永久 VIP，无需重复购买</span>
                  </div>
                ) : (
                  <>
                    {stripeEnabled && (
                      <button
                        type="button"
                        disabled={loadingKey !== null}
                        onClick={() => handleCheckout(plan.id, 'stripe')}
                        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] px-4 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-60"
                        style={
                          highlighted
                            ? { backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }
                            : { backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }
                        }
                      >
                        {loadingKey === `${plan.id}:stripe` ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <CreditCard className="h-4 w-4" />
                        )}
                        <span>使用 Stripe 信用卡支付</span>
                      </button>
                    )}

                    {epayEnabled && plan.currency === 'CNY' && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={loadingKey !== null}
                          onClick={() => handleCheckout(plan.id, 'epay_alipay')}
                          className="btn-outline min-h-11 px-3 text-sm disabled:opacity-60"
                        >
                          {loadingKey === `${plan.id}:epay_alipay` ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Wallet className="h-4 w-4" />
                          )}
                          <span>支付宝</span>
                        </button>
                        <button
                          type="button"
                          disabled={loadingKey !== null}
                          onClick={() => handleCheckout(plan.id, 'epay_wxpay')}
                          className="btn-outline min-h-11 px-3 text-sm disabled:opacity-60"
                        >
                          {loadingKey === `${plan.id}:epay_wxpay` ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Wallet className="h-4 w-4" />
                          )}
                          <span>微信支付</span>
                        </button>
                      </div>
                    )}

                    {!stripeEnabled && !(epayEnabled && plan.currency === 'CNY') && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!isLoggedIn) {
                            router.push('/login?redirect=/vip')
                            return
                          }
                          document.getElementById('redeem')?.scrollIntoView({ behavior: 'smooth' })
                        }}
                        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] px-4 text-sm font-medium transition-opacity hover:opacity-90"
                        style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
                      >
                        <Crown className="h-4 w-4" />
                        <span>使用卡密兑换码激活</span>
                      </button>
                    )}
                  </>
                )}
              </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
