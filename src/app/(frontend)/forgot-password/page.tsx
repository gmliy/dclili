'use client'

import { MailCheck } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import React, { useEffect, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input } from '@/components/ui/FormControls'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sentEmail, setSentEmail] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const sendResetEmail = async (targetEmail: string) => {
    setError(null)
    setSuccessMsg(null)
    setSubmitting(true)
    try {
      const res = await fetch('/site-api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; message?: string }
      if (!res.ok || !data.ok) {
        setError(data.error || '发送失败，请稍后重试')
        setResetSignal((n) => n + 1)
        return
      }
      setSentEmail(targetEmail.trim().toLowerCase())
      setSuccessMsg(data.message || '如果该邮箱已注册，重置密码邮件已发送，请查收邮箱。')
      setCooldown(60)
      setResetSignal((n) => n + 1)
    } catch {
      setError('网络异常，请稍后重试')
      setResetSignal((n) => n + 1)
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (cooldown > 0) return
    await sendResetEmail(email)
  }

  return (
    <div className="mx-auto max-w-[420px] py-8 sm:py-14">
      <div className="card-surface p-6 sm:p-8" style={{ boxShadow: 'var(--shadow-xs)' }}>
        <div className="mb-6 space-y-2 text-center">
          {sentEmail && (
            <div
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-[10px] border"
              style={{
                backgroundColor: 'var(--success-soft)',
                borderColor: 'var(--success-border, var(--success))',
                color: 'var(--success)',
              }}
            >
              <MailCheck className="h-5 w-5" />
            </div>
          )}
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
            {sentEmail ? '重置邮件已发送' : '找回密码'}
          </h1>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {sentEmail ? (
              <>
                若 <strong style={{ color: 'var(--text)' }}>{sentEmail}</strong> 已在本站注册，重置链接已发送至该邮箱
              </>
            ) : (
              '输入你的注册邮箱，系统将发送一封包含一次性重置链接的邮件'
            )}
          </p>
        </div>

        {sentEmail ? (
          <div className="space-y-4">
            {successMsg && <FormAlert tone="success">{successMsg}</FormAlert>}
            {error && <FormAlert tone="error">{error}</FormAlert>}

            <div
              className="space-y-1.5 rounded-[8px] border p-3.5 text-[12px] leading-relaxed"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              <p className="font-medium" style={{ color: 'var(--text)' }}>
                收信小贴士
              </p>
              <p>1. 邮件通常在 1 分钟内送达，重置链接在 1 小时内有效。</p>
              <p>2. 若收件箱未看到，请检查「垃圾邮件 / 广告邮件」文件夹。</p>
              <p>3. 多次发送时，请以最新收到的那封邮件中的链接为准。</p>
            </div>

            <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

            <div className="space-y-2.5">
              <Button
                type="button"
                variant="outline"
                size="lg"
                fullWidth
                loading={submitting}
                disabled={cooldown > 0}
                onClick={() => void sendResetEmail(sentEmail)}
              >
                {cooldown > 0 ? `未收到？${cooldown} 秒后可重新发送` : '重新发送重置邮件'}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setSentEmail(null)
                  setSuccessMsg(null)
                  setError(null)
                }}
                className="w-full py-1.5 text-center text-xs transition-opacity hover:opacity-75"
                style={{ color: 'var(--text-muted)' }}
              >
                更换其他邮箱重新找回
              </button>
            </div>
          </div>
        ) : (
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

            <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting}>
              {submitting ? '正在发送...' : '发送重置邮件'}
            </Button>
          </form>
        )}

        <p
          className="mt-6 border-t pt-5 text-center text-[13px]"
          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
        >
          想起密码了？{' '}
          <Link
            prefetch={false}
            href="/login"
            className="font-semibold underline underline-offset-4"
            style={{ color: 'var(--text)' }}
          >
            返回登录
          </Link>
        </p>
      </div>
    </div>
  )
}
