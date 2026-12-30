'use client'

import { KeyRound } from 'lucide-react'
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
      data-testid="vip-redeem-card"
      className="flex h-full scroll-mt-24 flex-col justify-between rounded-[12px] border p-5 sm:p-6"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: primary ? 'var(--border-strong)' : 'var(--border)',
      }}
    >
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} strokeWidth={1.7} />
          <h2 className="text-[15.5px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
            卡密兑换
          </h2>
        </div>
        <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          支持直接粘贴兑换码，有效期内兑换自动顺延时长
        </p>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col xl:flex-row">
          <div className="min-w-0 flex-1">
            <Input
              type="text"
              controlSize="lg"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="粘贴或输入兑换码"
              aria-label="会员兑换码"
              className="font-mono uppercase tracking-wider"
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={submitting}
            className="min-h-[44px] px-5"
          >
            <span>{isLoggedIn ? (submitting ? '兑换中...' : '立即兑换') : '登录后兑换'}</span>
          </Button>
        </div>

        {message && (
          <FormAlert tone={message.type === 'ok' ? 'success' : 'error'}>{message.text}</FormAlert>
        )}
      </form>
    </section>
  )
}
