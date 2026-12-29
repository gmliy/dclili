'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import React, { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input } from '@/components/ui/FormControls'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSuccessMsg(null)
    setSubmitting(true)
    try {
      const res = await fetch('/site-api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; message?: string }
      if (!res.ok || !data.ok) {
        setError(data.error || '发送失败，请稍后重试')
        setResetSignal((n) => n + 1)
        return
      }
      setSuccessMsg(data.message || '重置邮件已发送，请查收邮箱。')
      setEmail('')
      setResetSignal((n) => n + 1)
    } catch {
      setError('网络异常，请稍后重试')
      setResetSignal((n) => n + 1)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-[400px] py-8 sm:py-14">
      <div className="card-surface p-6 sm:p-8" style={{ boxShadow: 'var(--shadow-xs)' }}>
        <div className="mb-6 space-y-1.5 text-center">
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
            找回密码
          </h1>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            输入注册邮箱，我们将向你发送密码重置链接
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <FieldLabel htmlFor="forgot-email">注册邮箱</FieldLabel>
            <Input
              id="forgot-email"
              type="email"
              controlSize="lg"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
            />
          </div>

          <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

          {error && <FormAlert tone="error">{error}</FormAlert>}
          {successMsg && <FormAlert tone="success">{successMsg}</FormAlert>}

          <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting}>
            {submitting ? '发送中...' : '发送重置邮件'}
          </Button>
        </form>

        <p className="mt-6 border-t pt-5 text-center text-[13px]" style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
          想起密码了？{' '}
          <Link prefetch={false} href="/login" className="font-semibold underline underline-offset-4" style={{ color: 'var(--text)' }}>
            返回登录
          </Link>
        </p>
      </div>
    </div>
  )
}
