'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import React, { Suspense, useEffect, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input, PasswordInput } from '@/components/ui/FormControls'
import { trackEvent } from '@/lib/analytics'
import {
  notifyAuthChange,
  readLastLoginEmail,
  writeLastLoginEmail,
} from '@/lib/authClient'
import { sanitizeRelativeRedirect } from '@/lib/url'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

function LoginForm({ allowRegistration }: { allowRegistration: boolean }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const redirect = sanitizeRelativeRedirect(searchParams.get('redirect'), '/account')

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')

  // 退出登录后再次进入登录页：自动回填上次登录过的账号（仅邮箱，绝不回填密码）
  useEffect(() => {
    const lastEmail = readLastLoginEmail()
    if (lastEmail) {
      setEmail((prev) => (prev ? prev : lastEmail))
    }
  }, [])
  const [resetSignal, setResetSignal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [infoNotice, setInfoNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // 存量未验证账号：在当前登录页直接发送 6 位验证码并完成激活
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null)
  const [verifyCode, setVerifyCode] = useState('')
  const [resending, setResending] = useState(false)
  const [verifyingCode, setVerifyingCode] = useState(false)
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
    setInfoNotice(null)
    setUnverifiedEmail(null)
    setVerifyCode('')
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
        user?: { id: number; email: string; nickname?: string | null; role?: 'admin' | 'vip' | 'member' } | null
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
      // 记录本次登录邮箱（退出后不清除，供登录页回填）并同步客户端登录态，
      // 让底部导航 / 顶栏在软导航后立即切换为「我的」，router.refresh() 收敛服务端状态
      const loggedInEmail = (data.user?.email || email).trim().toLowerCase()
      writeLastLoginEmail(loggedInEmail)
      notifyAuthChange({
        isLoggedIn: true,
        user: data.user
          ? {
              id: data.user.id,
              email: data.user.email,
              nickname: data.user.nickname ?? null,
              role: data.user.role ?? 'member',
            }
          : { id: 0, email: loggedInEmail },
      })
      router.push(redirect)
      router.refresh()
    } catch {
      setError('网络异常，请稍后重试')
      setResetSignal((n) => n + 1)
    } finally {
      setSubmitting(false)
    }
  }

  const handleSendVerificationOtp = async () => {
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
        cooldownSeconds?: number
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setResendNotice({ type: 'err', text: data.error || '发送验证码失败，请稍后重试' })
        setResetSignal((n) => n + 1)
        return
      }
      setResendNotice({
        type: 'ok',
        text: data.message || '6 位验证码已发送至您的邮箱，10 分钟内有效。',
      })
      setResendCooldown(typeof data.cooldownSeconds === 'number' ? data.cooldownSeconds : 60)
      setResetSignal((n) => n + 1)
    } catch {
      setResendNotice({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setResending(false)
    }
  }

  const handleVerifyAccountOtp = async () => {
    if (!unverifiedEmail || verifyingCode) return
    const cleaned = verifyCode.trim()
    if (!/^\d{6}$/.test(cleaned)) {
      setResendNotice({ type: 'err', text: '请输入 6 位数字验证码' })
      return
    }
    setVerifyingCode(true)
    setResendNotice(null)
    try {
      const res = await fetch('/site-api/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: unverifiedEmail, code: cleaned }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setResendNotice({ type: 'err', text: data.error || '验证失败，请核对验证码后重试' })
        return
      }
      setUnverifiedEmail(null)
      setVerifyCode('')
      setError(null)
      setResendNotice(null)
      setInfoNotice(data.message || '邮箱验证成功！请点击下方按钮登录。')
      setResetSignal((n) => n + 1)
    } catch {
      setResendNotice({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setVerifyingCode(false)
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
            name="email"
            type="email"
            controlSize="lg"
            required
            autoComplete="username"
            className="!text-[16px]"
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
            name="password"
            controlSize="lg"
            required
            autoComplete="current-password"
            className="!text-[16px]"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="请输入密码"
          />
        </div>

        <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

        {infoNotice && <FormAlert tone="success">{infoNotice}</FormAlert>}
        {error && <FormAlert tone="error">{error}</FormAlert>}

        {unverifiedEmail && (
          <div
            className="space-y-3 rounded-[10px] border p-4"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="space-y-1">
              <p className="text-[13px] font-medium" style={{ color: 'var(--text)' }}>
                验证邮箱以激活账号
              </p>
              <p className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                向 <strong style={{ color: 'var(--text)' }}>{unverifiedEmail}</strong> 发送 6 位数字验证码，验证后即可直接登录。
              </p>
            </div>

            <div className="flex items-stretch gap-2">
              <Input
                id="login-verify-otp"
                type="text"
                controlSize="lg"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                className="min-w-0 flex-1 !text-[16px] font-mono tracking-[0.22em] placeholder:tracking-normal tabular-nums"
                value={verifyCode}
                onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6 位验证码"
              />
              <Button
                type="button"
                variant="outline"
                size="xl"
                loading={resending}
                disabled={resendCooldown > 0}
                onClick={handleSendVerificationOtp}
                className="min-h-[44px] shrink-0 px-3 text-[13px]"
              >
                {resendCooldown > 0 ? `${resendCooldown}s` : '获取验证码'}
              </Button>
            </div>

            {resendNotice && (
              <FormAlert tone={resendNotice.type === 'ok' ? 'success' : 'error'}>
                {resendNotice.text}
              </FormAlert>
            )}

            <Button
              type="button"
              variant="secondary"
              size="xl"
              fullWidth
              loading={verifyingCode}
              disabled={verifyCode.trim().length !== 6}
              onClick={handleVerifyAccountOtp}
              className="min-h-[44px]"
            >
              {verifyingCode ? '验证中...' : '验证并激活账号'}
            </Button>
          </div>
        )}

        <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting} className="min-h-[44px]">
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
