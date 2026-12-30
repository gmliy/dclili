'use client'

import { useRouter } from 'next/navigation'
import React, { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FormAlert, Input } from '@/components/ui/FormControls'
import { trackEvent } from '@/lib/analytics'

type VipRedeemCardProps = {
  isLoggedIn: boolean
  primary?: boolean
}

export function VipRedeemCard({ isLoggedIn, primary = false }: VipRedeemCardProps) {
  const router = useRouter()
  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isLoggedIn) {
      router.push('/login?redirect=/vip')
      return
    }
    const trimmed = code.trim()
    if (!trimmed) {
      setMessage({ type: 'err', text: '请输入兑换码' })
      return
    }
    setSubmitting(true)
    setMessage(null)
    try {
      const res = await fetch('/site-api/vip/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        durationDays?: number
      }
      if (!res.ok || !data.ok) {
        setMessage({ type: 'err', text: data.error || '兑换失败，请核对兑换码是否正确或已使用' })
      } else {
        setMessage({
          type: 'ok',
          text:
            data.durationDays === 0
              ? '兑换成功，已开通永久会员'
              : `兑换成功，已增加 ${data.durationDays} 天会员`,
        })
        trackEvent('vip_redeem', { status: 'success', duration_days: data.durationDays ?? 0 })
        setCode('')
        router.refresh()
      }
    } catch {
      setMessage({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section
      id="redeem"
      className={primary ? 'scroll-mt-24 space-y-4' : 'scroll-mt-24 border-t pt-8'}
      style={!primary ? { borderColor: 'var(--border)' } : undefined}
    >
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div className="space-y-1">
          <h2 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            卡密兑换
          </h2>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            输入兑换码即可开通或续费会员
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex w-full flex-col gap-2 sm:flex-row md:w-auto md:min-w-[420px]"
        >
          <div className="min-w-0 flex-1">
            <Input
              type="text"
              controlSize="md"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="输入兑换码"
              aria-label="会员兑换码"
              className="font-mono uppercase tracking-wider"
            />
          </div>
          <Button type="submit" variant="primary" size="md" loading={submitting} className="h-[38px]">
            <span>{isLoggedIn ? (submitting ? '兑换中...' : '兑换') : '登录后兑换'}</span>
          </Button>
        </form>
      </div>

      {message && (
        <div className="mt-3">
          <FormAlert tone={message.type === 'ok' ? 'success' : 'error'}>{message.text}</FormAlert>
        </div>
      )}
    </section>
  )
}
