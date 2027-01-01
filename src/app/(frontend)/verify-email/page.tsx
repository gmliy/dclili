'use client'

import { Check, CheckCircle2, Loader2, MailCheck } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import React, { Suspense, useEffect, useRef, useState } from 'react'

import { Button, buttonClasses } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input } from '@/components/ui/FormControls'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function VerifyEmailContent() {
  const searchParams = useSearchParams()
  const token = (searchParams.get('token') || '').trim()

  const [status, setStatus] = useState<'idle' | 'verifying' | 'success' | 'error'>(
    token ? 'verifying' : 'idle',
  )
  const [message, setMessage] = useState<string>('')
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null)
  const verifiedOnceRef = useRef(false)

  const [email, setEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [sending, setSending] = useState(false)
  const [verifyingOtp, setVerifyingOtp] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [otpNotice, setOtpNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  useEffect(() => {
    if (!token || verifiedOnceRef.current) return
    verifiedOnceRef.current = true
    let active = true

    const run = async () => {
      setStatus('verifying')
      try {
        const res = await fetch('/site-api/auth/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        })
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          email?: string | null
          message?: string
          error?: string
        }
        if (!active) return
        if (!res.ok || !data.ok) {
          setStatus('error')
          setMessage(data.error || '验证链接无效或已过期，请在下方使用 6 位验证码完成验证')
          return
        }
        setStatus('success')
        setVerifiedEmail(data.email || null)
        setMessage(data.message || '邮箱验证成功！现在可以正常登录账号。')
      } catch {
        if (!active) return
        setStatus('error')
        setMessage('网络异常，暂时无法完成验证，请刷新重试')
      }
    }

    void run()
    return () => {
      active = false
    }
  }, [token])

  const handleSendOtp = async () => {
    if (sending || cooldown > 0) return
    setOtpNotice(null)
    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      setOtpNotice({ type: 'err', text: '请先输入有效的邮箱地址' })
      return
    }
    setSending(true)
    try {
      const res = await fetch('/site-api/auth/resend-verification', {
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
        text: data.message || '如该邮箱存在待验证账号，6 位验证码已发送至您的收件箱，10 分钟内有效。',
      })
      setCooldown(typeof data.cooldownSeconds === 'number' ? data.cooldownSeconds : 60)
      setResetSignal((n) => n + 1)
    } catch {
      setOtpNotice({ type: 'err', text: '网络异常，请稍后重试' })
      setResetSignal((n) => n + 1)
    } finally {
      setSending(false)
    }
  }

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (verifyingOtp) return
    setOtpNotice(null)
    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail || !EMAIL_RE.test(cleanEmail)) {
      setOtpNotice({ type: 'err', text: '请输入有效的邮箱地址' })
      return
    }
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setOtpNotice({ type: 'err', text: '请输入 6 位数字验证码' })
      return
    }
    setVerifyingOtp(true)
    try {
      const res = await fetch('/site-api/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, code: otpCode.trim() }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        email?: string | null
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setOtpNotice({ type: 'err', text: data.error || '验证失败，请核对验证码后重试' })
        return
      }
      setStatus('success')
      setVerifiedEmail(data.email || cleanEmail)
      setMessage(data.message || '邮箱验证成功！现在可以使用该邮箱正常登录。')
    } catch {
      setOtpNotice({ type: 'err', text: '网络异常，请稍后重试' })
    } finally {
      setVerifyingOtp(false)
    }
  }

  return (
    <div className="mx-auto max-w-[420px] py-8 sm:py-14">
      <div className="card-surface space-y-5 p-6 sm:p-8" style={{ boxShadow: 'var(--shadow-xs)' }}>
        <div className="space-y-2 text-center">
          <div
            className="mx-auto flex h-11 w-11 items-center justify-center rounded-[10px] border"
            style={{
              backgroundColor: status === 'success' ? 'var(--success-soft)' : 'var(--surface-subtle)',
              borderColor: status === 'success' ? 'var(--success-border)' : 'var(--border)',
              color: status === 'success' ? 'var(--success)' : 'var(--text)',
            }}
          >
            {status === 'verifying' ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : status === 'success' ? (
              <CheckCircle2 className="h-5 w-5" />
            ) : (
              <MailCheck className="h-5 w-5" />
            )}
          </div>
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
            {status === 'verifying'
              ? '正在验证邮箱...'
              : status === 'success'
                ? '邮箱验证成功'
                : status === 'error'
                  ? '验证链接已失效'
                  : '邮箱验证激活'}
          </h1>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {status === 'verifying'
              ? '请稍候，系统正在核验您的邮箱验证凭证'
              : status === 'success'
                ? verifiedEmail
                  ? `${verifiedEmail} 已完成验证，现在可以登录使用全部功能`
                  : '您的账号邮箱已完成验证，现在可以登录使用全部功能'
                : status === 'error'
                  ? message
                  : '输入注册邮箱获取 6 位数字验证码，即可激活尚未验证的历史账号'}
          </p>
        </div>

        {status === 'success' && (
          <div className="space-y-3 pt-1">
            <FormAlert tone="success">{message}</FormAlert>
            <Link
              prefetch={false}
              href="/login"
              className={buttonClasses({ variant: 'primary', size: 'xl', fullWidth: true, className: 'min-h-[44px]' })}
            >
              前往登录
            </Link>
          </div>
        )}

        {(status === 'error' || status === 'idle') && (
          <form onSubmit={handleVerifyOtp} className="space-y-4 border-t pt-5" style={{ borderColor: 'var(--border)' }}>
            <div className="space-y-1.5">
              <FieldLabel htmlFor="verify-email-input">注册邮箱</FieldLabel>
              <div className="flex items-stretch gap-2">
                <Input
                  id="verify-email-input"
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
                  loading={sending}
                  disabled={cooldown > 0}
                  onClick={handleSendOtp}
                  className="min-h-[44px] shrink-0 px-3.5 text-[13px]"
                >
                  {cooldown > 0 ? `${cooldown}s` : '获取验证码'}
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

            <div className="space-y-1.5">
              <FieldLabel htmlFor="verify-otp-input" hint="10 分钟内有效">
                6 位验证码
              </FieldLabel>
              <Input
                id="verify-otp-input"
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

            <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

            {otpNotice?.type === 'err' && (
              <FormAlert tone="error">
                {otpNotice.text}
              </FormAlert>
            )}

            <Button type="submit" variant="primary" size="xl" fullWidth loading={verifyingOtp} className="min-h-[44px]">
              {verifyingOtp ? '正在验证...' : '确认验证邮箱'}
            </Button>
          </form>
        )}

        <p
          className="border-t pt-4 text-center text-[13px]"
          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
        >
          <Link
            prefetch={false}
            href="/login"
            className="font-medium underline underline-offset-4 transition-opacity hover:opacity-75"
            style={{ color: 'var(--text)' }}
          >
            返回登录
          </Link>
        </p>
      </div>
    </div>
  )
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
          正在加载邮箱验证页面...
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  )
}
