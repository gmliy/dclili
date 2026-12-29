'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import React, { Suspense, useEffect, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input, PasswordInput } from '@/components/ui/FormControls'
import { trackEvent } from '@/lib/analytics'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

function LoginForm({ allowRegistration }: { allowRegistration: boolean }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const rawRedirect = searchParams.get('redirect') || '/account'
  const redirect =
    rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') && !rawRedirect.startsWith('/\\')
      ? rawRedirect
      : '/account'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null)
  const [resending, setResending] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [resendNotice, setResendNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendCooldown])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setUnverifiedEmail(null)
    setResendNotice(null)
    setSubmitting(true)
    try {
      const res = await fetch('/site-api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        code?: string
        email?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        if (data.code === 'EMAIL_NOT_VERIFIED') {
          setUnverifiedEmail(data.email || email.trim().toLowerCase())
        }
        setError(data.error || '登录失败，请检查邮箱和密码')
        setResetSignal((n) => n + 1)
        return
      }
      trackEvent('login', { method: 'email' })
      router.push(redirect)
      router.refresh()
    } catch {
      setError('网络异常，请稍后重试')
      setResetSignal((n) => n + 1)
    } finally {
      setSubmitting(false)
    }
  }

  const handleResendVerification = async () => {
    if (!unverifiedEmail || resending || resendCooldown > 0) return
    setResending(true)
    setResendNotice(null)
    try {
      const res = await fetch('/site-api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: unverifiedEmail, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setResendNotice({ type: 'err', text: data.error || '重发验证邮件失败，请稍后重试' })
        setResetSignal((n) => n + 1)
        return
      }
      setResendNotice({ type: 'ok', text: data.message || '验证邮件已重新发送，请查收邮箱。' })
      setResendCooldown(60)
      setResetSignal((n) => n + 1)
    } catch {
      setResendNotice({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setResending(false)
    }
  }

  return (
    <div className="mx-auto max-w-[360px] py-10 sm:py-16">
      <div className="mb-8 space-y-1.5 text-center">
        <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
          登录账号
        </h1>
        <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          输入邮箱和密码继续浏览
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <FieldLabel htmlFor="login-email">邮箱</FieldLabel>
          <Input
            id="login-email"
            type="email"
            controlSize="lg"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
          />
        </div>

        <div className="space-y-1.5">
          <FieldLabel
            htmlFor="login-password"
            hint={
              <Link
                prefetch={false}
                href="/forgot-password"
                className="transition-colors hover:text-[var(--text)]"
              >
                忘记密码？
              </Link>
            }
          >
            密码
          </FieldLabel>
          <PasswordInput
            id="login-password"
            controlSize="lg"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="请输入密码"
          />
        </div>

        <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

        {error && <FormAlert tone="error">{error}</FormAlert>}

        {unverifiedEmail && (
          <div className="space-y-2">
            <Button
              type="button"
              variant="outline"
              size="lg"
              fullWidth
              loading={resending}
              disabled={resendCooldown > 0}
              onClick={handleResendVerification}
            >
              {resendCooldown > 0
                ? `${resendCooldown}s 后可重发验证邮件`
                : '重新发送验证邮件'}
            </Button>
            {resendNotice && (
              <FormAlert tone={resendNotice.type === 'ok' ? 'success' : 'error'}>
                {resendNotice.text}
              </FormAlert>
            )}
          </div>
        )}

        <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting}>
          {submitting ? '登录中...' : '登录'}
        </Button>
      </form>

      {allowRegistration && (
        <p className="mt-6 text-center text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          还没有账号？{' '}
          <Link
            prefetch={false}
            href={`/register?redirect=${encodeURIComponent(redirect)}`}
            className="font-medium underline underline-offset-4 transition-opacity hover:opacity-75"
            style={{ color: 'var(--text)' }}
          >
            免费注册
          </Link>
        </p>
      )}
    </div>
  )
}

export function LoginClient({ allowRegistration }: { allowRegistration: boolean }) {
  return (
    <Suspense fallback={<div className="py-16 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>正在加载登录页...</div>}>
      <LoginForm allowRegistration={allowRegistration} />
    </Suspense>
  )
}
