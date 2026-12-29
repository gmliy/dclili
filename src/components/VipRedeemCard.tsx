'use client'

import { Ticket } from 'lucide-react'
import { useRouter } from 'next/navigation'
import React, { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FormAlert, Input } from '@/components/ui/FormControls'
import { trackEvent } from '@/lib/analytics'

type VipRedeemCardProps = {
  isLoggedIn: boolean
}

export function VipRedeemCard({ isLoggedIn }: VipRedeemCardProps) {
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
      setMessage({ type: 'err', text: '请输入有效的 VIP 卡密兑换码' })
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
        setMessage({ type: 'err', text: data.error || '兑换失败，请核对卡密是否正确或已使用' })
      } else {
        setMessage({
          type: 'ok',
          text:
            data.durationDays === 0
              ? '兑换成功！已为你激活永久 VIP 会员权益。'
              : `兑换成功！已为你增加 ${data.durationDays} 天 VIP 会员有效期。`,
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
      className="rounded-[10px] border p-5 sm:p-6"
      style={{
        backgroundColor: 'var(--surface-subtle)',
        borderColor: 'var(--border)',
      }}
    >
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4" style={{ color: 'var(--text)' }} />
            <h2 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              卡密兑换激活
            </h2>
          </div>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            已有官方发放的 VIP 兑换码？输入卡密即可即时开通或顺延会员时长。
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex w-full flex-col gap-2 sm:flex-row lg:w-auto lg:min-w-[440px]">
          <div className="min-w-0 flex-1">
            <Input
              type="text"
              controlSize="md"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="输入兑换码（如 DCLI-XXXX-XXXX）"
              aria-label="VIP 卡密兑换码"
              className="font-mono uppercase tracking-wider"
            />
          </div>
          <Button type="submit" variant="primary" size="md" loading={submitting} className="h-[38px]">
            {!submitting && <Ticket className="h-4 w-4" />}
            <span>{isLoggedIn ? (submitting ? '兑换中...' : '立即兑换') : '登录后兑换'}</span>
          </Button>
        </form>
      </div>

      {message && (
        <div className="mt-3.5">
          <FormAlert tone={message.type === 'ok' ? 'success' : 'error'}>{message.text}</FormAlert>
        </div>
      )}
    </section>
  )
}
