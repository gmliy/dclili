'use client'

import { Check, CheckCircle2 } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import React, { useEffect, useState } from 'react'

import { Button, buttonClasses } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input, PasswordInput } from '@/components/ui/FormControls'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)

  const [sendingOtp, setSendingOtp] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [otpNotice, setOtpNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const lengthOk = password.length >= 8
  const matchOk = confirmPassword.length > 0 && password === confirmPassword

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const handleSendOtp = async () => {
    if (sendingOtp || cooldown > 0) return
    setError(null)
    setOtpNotice(null)

    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      setOtpNotice({ type: 'err', text: '请先输入有效的注册邮箱地址' })
      return
    }

    setSendingOtp(true)
    try {
      const res = await fetch('/site-api/auth/forgot-password', {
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
        setOtpNotice({ type: 'err', text: data.error || '发送失败，请稍后重试' })
        setResetSignal((n) => n + 1)
        return
      }
      setOtpNotice({
        type: 'ok',
        text: data.message || '若邮箱已注册，验证码已发送，请查收邮件',
      })
      setCooldown(typeof data.cooldownSeconds === 'number' ? data.cooldownSeconds : 60)
      setResetSignal((n) => n + 1)
    } catch {
      setOtpNotice({ type: 'err', text: '网络异常，请稍后重试' })
      setResetSignal((n) => n + 1)
    } finally {
      setSendingOtp(false)
    }
  }

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      setError('请输入有效的注册邮箱地址')
      return
    }
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setError('请输入 6 位数字验证码')
      return
    }
    if (password.length < 8) {
      setError('新密码长度至少需要 8 位')
      return
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致')
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch('/site-api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          code: otpCode.trim(),
          password,
          turnstileToken,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
      }
      if (!res.ok || !data.ok) {
        setError(data.error || '重置失败，请核对验证码或重新获取')
        setResetSignal((n) => n + 1)
        return
      }
      setDone(true)
    } catch {
      setError('网络异常，请稍后重试')
      setResetSignal((n) => n + 1)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-[420px] py-8 sm:py-14">
      <div className="card-surface p-6 sm:p-8" style={{ boxShadow: 'var(--shadow-xs)' }}>
        <div className="mb-6 space-y-2 text-center">
          {done && (
            <div
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-[10px] border"
              style={{
                backgroundColor: 'var(--success-soft)',
                borderColor: 'var(--success-border, var(--success))',
                color: 'var(--success)',
              }}
            >
              <CheckCircle2 className="h-5 w-5" />
            </div>
          )}
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
            {done ? '密码已重置' : '找回密码'}
          </h1>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {done
              ? '您的登录密码已更新，旧设备上的登录状态已全部失效'
              : '输入注册邮箱获取 6 位数字验证码，在当前页面直接设置新密码'}
          </p>
        </div>

        {done ? (
          <div className="space-y-4">
            <FormAlert tone="success">
              密码重置成功！为了保障账号安全，所有旧设备已自动退出登录，请使用新密码重新登录。
            </FormAlert>
            <Link
              prefetch={false}
              href="/login"
              className={buttonClasses({ variant: 'primary', size: 'xl', fullWidth: true, className: 'min-h-[44px]' })}
            >
              前往登录
            </Link>
          </div>
        ) : (
          <form onSubmit={handleResetSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <FieldLabel htmlFor="forgot-email">注册邮箱</FieldLabel>
              <div className="flex items-stretch gap-2">
                <Input
                  id="forgot-email"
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
                  disabled={cooldown > 0}
                  onClick={handleSendOtp}
                  className="min-h-[44px] shrink-0 px-3.5 text-[13px]"
                >
                  {cooldown > 0 ? `${cooldown}s 后重发` : '发送验证码'}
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
            </div>

            {otpNotice?.type === 'err' && (
              <FormAlert tone="error">
                {otpNotice.text}
              </FormAlert>
            )}

            <div className="space-y-1.5">
              <FieldLabel htmlFor="forgot-otp" hint="10 分钟内有效">
                6 位验证码
              </FieldLabel>
              <Input
                id="forgot-otp"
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

            <div className="space-y-1.5">
              <FieldLabel htmlFor="forgot-new-password" hint="至少 8 位">
                新密码
              </FieldLabel>
              <PasswordInput
                id="forgot-new-password"
                controlSize="lg"
                required
                minLength={8}
                autoComplete="new-password"
                className="!text-[16px]"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入至少 8 位新密码"
              />
            </div>

            <div className="space-y-1.5">
              <FieldLabel htmlFor="forgot-confirm-password">确认新密码</FieldLabel>
              <PasswordInput
                id="forgot-confirm-password"
                controlSize="lg"
                required
                minLength={8}
                autoComplete="new-password"
                className="!text-[16px]"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="请再次输入新密码"
              />
              <div
                className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                <span
                  className="inline-flex items-center gap-1.5"
                  style={{ color: lengthOk ? 'var(--success)' : 'var(--text-muted)' }}
                >
                  {lengthOk ? (
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <span
                      className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-50"
                      aria-hidden="true"
                    />
                  )}
                  <span>密码不少于 8 位</span>
                </span>
                <span
                  className="inline-flex items-center gap-1.5"
                  style={{ color: matchOk ? 'var(--success)' : 'var(--text-muted)' }}
                >
                  {matchOk ? (
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <span
                      className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-50"
                      aria-hidden="true"
                    />
                  )}
                  <span>两次输入一致</span>
                </span>
              </div>
            </div>

            <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

            {error && <FormAlert tone="error">{error}</FormAlert>}

            <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting} className="min-h-[44px]">
              {submitting ? '正在重置密码...' : '确认重置密码'}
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
