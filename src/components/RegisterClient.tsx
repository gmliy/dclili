'use client'

import { MailCheck } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import React, { Suspense, useEffect, useState } from 'react'

import { Button, buttonClasses } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input, PasswordInput } from '@/components/ui/FormControls'
import { trackEvent } from '@/lib/analytics'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

function RegisterForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const rawRedirect = searchParams.get('redirect') || '/account'
  const redirect =
    rawRedirect.startsWith('/') && !rawRedirect.startsWith('//') && !rawRedirect.startsWith('/\\')
      ? rawRedirect
      : '/account'

  const [nickname, setNickname] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string | null>(null)
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null)
  const [resending, setResending] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [resendStatus, setResendStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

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

    if (password.length < 8) {
      setError('密码长度至少需要 8 位')
      return
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致')
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch('/site-api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname, email, password, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        requiresEmailVerification?: boolean
        email?: string
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setError(data.error || '注册失败，请稍后重试')
        setResetSignal((n) => n + 1)
        return
      }
      trackEvent('sign_up', { method: 'email' })
      if (data.requiresEmailVerification) {
        setPendingVerifyEmail(data.email || email.trim().toLowerCase())
        setVerifyNotice(
          data.message || '注册成功！验证邮件已发送至你的邮箱，请在 24 小时内点击链接完成验证后再登录。',
        )
        setResendCooldown(60)
        setResetSignal((n) => n + 1)
        return
      }
      router.push(redirect)
      router.refresh()
    } catch {
      setError('网络异常，请稍后重试')
      setResetSignal((n) => n + 1)
    } finally {
      setSubmitting(false)
    }
  }

  const handleResend = async () => {
    if (!pendingVerifyEmail || resending || resendCooldown > 0) return
    setResending(true)
    setResendStatus(null)
    try {
      const res = await fetch('/site-api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: pendingVerifyEmail, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setResendStatus({ type: 'err', text: data.error || '重发失败，请稍后重试' })
        setResetSignal((n) => n + 1)
        return
      }
      setResendStatus({ type: 'ok', text: data.message || '新的验证邮件已发送，请查收邮箱。' })
      setResendCooldown(60)
      setResetSignal((n) => n + 1)
    } catch {
      setResendStatus({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setResending(false)
    }
  }

  if (pendingVerifyEmail) {
    return (
      <div className="mx-auto max-w-[400px] py-10 sm:py-16">
        <div className="card-surface space-y-5 p-6 sm:p-8" style={{ boxShadow: 'var(--shadow-xs)' }}>
          <div className="space-y-2 text-center">
            <div
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-[10px] border"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              <MailCheck className="h-5 w-5" />
            </div>
            <h1 className="text-[22px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
              请前往邮箱完成验证
            </h1>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              已向 <strong style={{ color: 'var(--text)' }}>{pendingVerifyEmail}</strong> 发送验证邮件，点击邮件中的链接即可激活账号。
            </p>
          </div>

          {verifyNotice && <FormAlert tone="success">{verifyNotice}</FormAlert>}
          {resendStatus && (
            <FormAlert tone={resendStatus.type === 'ok' ? 'success' : 'error'}>
              {resendStatus.text}
            </FormAlert>
          )}

          <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

          <div className="space-y-2.5">
            <Link
              prefetch={false}
              href={`/login?redirect=${encodeURIComponent(redirect)}`}
              className={buttonClasses({ variant: 'primary', size: 'xl', fullWidth: true })}
            >
              我已完成验证，去登录
            </Link>
            <Button
              type="button"
              variant="outline"
              size="lg"
              fullWidth
              loading={resending}
              disabled={resendCooldown > 0}
              onClick={handleResend}
            >
              {resendCooldown > 0 ? `未收到？${resendCooldown}s 后可重发` : '重新发送验证邮件'}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[360px] py-10 sm:py-16">
      <div className="mb-8 space-y-1.5 text-center">
        <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
          注册账号
        </h1>
        <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          创建账号以同步收藏、足迹与关注
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <FieldLabel htmlFor="reg-nickname" hint="选填">
            昵称
          </FieldLabel>
          <Input
            id="reg-nickname"
            type="text"
            controlSize="lg"
            maxLength={32}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="希望如何称呼你"
          />
        </div>

        <div className="space-y-1.5">
          <FieldLabel htmlFor="reg-email">邮箱</FieldLabel>
          <Input
            id="reg-email"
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
          <FieldLabel htmlFor="reg-password" hint="至少 8 位">
            设置密码
          </FieldLabel>
          <PasswordInput
            id="reg-password"
            controlSize="lg"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="请输入至少 8 位密码"
          />
        </div>

        <div className="space-y-1.5">
          <FieldLabel htmlFor="reg-confirm">确认密码</FieldLabel>
          <PasswordInput
            id="reg-confirm"
            controlSize="lg"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="再次输入密码"
          />
        </div>

        <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

        {error && <FormAlert tone="error">{error}</FormAlert>}

        <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting}>
          {submitting ? '注册中...' : '注册'}
        </Button>
      </form>

      <p className="mt-6 text-center text-[13px]" style={{ color: 'var(--text-secondary)' }}>
        已有账号？{' '}
        <Link
          prefetch={false}
          href={`/login?redirect=${encodeURIComponent(redirect)}`}
          className="font-medium underline underline-offset-4 transition-opacity hover:opacity-75"
          style={{ color: 'var(--text)' }}
        >
          直接登录
        </Link>
      </p>
    </div>
  )
}

export function RegisterClient() {
  return (
    <Suspense fallback={<div className="py-16 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>正在加载注册页...</div>}>
      <RegisterForm />
    </Suspense>
  )
}
