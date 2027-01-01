'use client'

import { Check } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import React, { Suspense, useEffect, useState } from 'react'

import { Button } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input, PasswordInput } from '@/components/ui/FormControls'
import { trackEvent } from '@/lib/analytics'
import { notifyAuthChange, writeLastLoginEmail } from '@/lib/authClient'
import { sanitizeRelativeRedirect } from '@/lib/url'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function RegisterForm({ requireEmailVerification }: { requireEmailVerification: boolean }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const redirect = sanitizeRelativeRedirect(searchParams.get('redirect'), '/account')

  const [nickname, setNickname] = useState('')
  const [email, setEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [sendingOtp, setSendingOtp] = useState(false)
  const [otpCooldown, setOtpCooldown] = useState(0)
  const [otpNotice, setOtpNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    if (otpCooldown <= 0) return
    const timer = window.setInterval(() => {
      setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [otpCooldown])

  const handleSendOtp = async () => {
    if (sendingOtp || otpCooldown > 0) return
    setError(null)
    setOtpNotice(null)

    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      setOtpNotice({ type: 'err', text: '请先输入有效的邮箱地址' })
      return
    }

    setSendingOtp(true)
    try {
      const res = await fetch('/site-api/auth/send-register-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        cooldownSeconds?: number
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setOtpNotice({ type: 'err', text: data.error || '发送验证码失败，请稍后重试' })
        setResetSignal((n) => n + 1)
        return
      }
      setOtpNotice({
        type: 'ok',
        text: data.message || '验证码已发送至您的收件箱，10 分钟内有效。',
      })
      setOtpCooldown(typeof data.cooldownSeconds === 'number' ? data.cooldownSeconds : 60)
      setResetSignal((n) => n + 1)
    } catch {
      setOtpNotice({ type: 'err', text: '网络异常，请稍后重试' })
      setResetSignal((n) => n + 1)
    } finally {
      setSendingOtp(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (requireEmailVerification && !/^\d{6}$/.test(otpCode.trim())) {
      setError('请输入 6 位数字邮箱验证码')
      return
    }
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
        body: JSON.stringify({
          nickname,
          email,
          ...(requireEmailVerification ? { code: otpCode.trim() } : {}),
          password,
          turnstileToken,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        user?: { id: number; email: string; nickname?: string | null; role?: 'admin' | 'vip' | 'member' } | null
      }
      if (!res.ok || !data.ok) {
        setError(data.error || '注册失败，请稍后重试')
        setResetSignal((n) => n + 1)
        return
      }
      trackEvent('sign_up', { method: 'email' })
      // 注册即自动登录：记录邮箱并同步客户端登录态，底栏/顶栏立即切换为「我的」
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

  return (
    <div className="mx-auto max-w-[380px] py-10 sm:py-16">
      <div className="mb-8 space-y-1.5 text-center">
        <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
          注册账号
        </h1>
        <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>
          {requireEmailVerification
            ? '输入邮箱并获取 6 位验证码，一步完成注册与登录'
            : '创建账号以同步收藏、足迹与关注'}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <FieldLabel htmlFor="reg-email">邮箱</FieldLabel>
          {requireEmailVerification ? (
            <>
              <div className="flex items-stretch gap-2">
                <Input
                  id="reg-email"
                  type="email"
                  controlSize="lg"
                  required
                  autoComplete="email"
                  className="min-w-0 flex-1 !text-[16px]"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="xl"
                  loading={sendingOtp}
                  disabled={otpCooldown > 0}
                  onClick={handleSendOtp}
                  className="min-h-[44px] shrink-0 px-3.5 text-[13px]"
                >
                  {otpCooldown > 0 ? `${otpCooldown}s 后重发` : '获取验证码'}
                </Button>
              </div>
              {otpNotice?.type === 'ok' && (
                <p
                  className="mt-1.5 flex items-center gap-1.5 text-[12px] leading-snug"
                  style={{ color: 'var(--success)' }}
                  role="status"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{otpNotice.text}</span>
                </p>
              )}
            </>
          ) : (
            <Input
              id="reg-email"
              type="email"
              controlSize="lg"
              required
              autoComplete="email"
              className="!text-[16px]"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
            />
          )}
        </div>

        {requireEmailVerification && (
          <>
            {otpNotice?.type === 'err' && (
              <FormAlert tone="error">
                {otpNotice.text}
              </FormAlert>
            )}

            <div className="space-y-1.5">
              <FieldLabel htmlFor="reg-otp" hint="10 分钟内有效">
                邮箱验证码
              </FieldLabel>
              <Input
                id="reg-otp"
                type="text"
                controlSize="lg"
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                className="!text-[16px] font-mono tracking-[0.28em] placeholder:tracking-normal tabular-nums"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="请输入 6 位数字验证码"
              />
            </div>
          </>
        )}

        <div className="space-y-1.5">
          <FieldLabel htmlFor="reg-nickname" hint="选填">
            昵称
          </FieldLabel>
          <Input
            id="reg-nickname"
            type="text"
            controlSize="lg"
            maxLength={32}
            className="!text-[16px]"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="希望如何称呼你"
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
            className="!text-[16px]"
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
            className="!text-[16px]"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="再次输入密码"
          />
        </div>

        <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

        {error && <FormAlert tone="error">{error}</FormAlert>}

        <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting} className="min-h-[44px]">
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

export function RegisterClient({ requireEmailVerification = false }: { requireEmailVerification?: boolean }) {
  return (
    <Suspense fallback={<div className="py-16 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>正在加载注册页...</div>}>
      <RegisterForm requireEmailVerification={requireEmailVerification} />
    </Suspense>
  )
}
