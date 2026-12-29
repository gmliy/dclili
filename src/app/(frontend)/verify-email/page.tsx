'use client'

import { CheckCircle2, Loader2, MailCheck } from 'lucide-react'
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

function VerifyEmailContent() {
  const searchParams = useSearchParams()
  const token = (searchParams.get('token') || '').trim()

  const [status, setStatus] = useState<'idle' | 'verifying' | 'success' | 'error'>(
    token ? 'verifying' : 'idle',
  )
  const [message, setMessage] = useState<string>('')
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null)
  const verifiedOnceRef = useRef(false)

  const [resendEmail, setResendEmail] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [resending, setResending] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [resendMsg, setResendMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendCooldown])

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
          setMessage(data.error || '验证链接无效或已过期，请重新发送验证邮件')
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

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (resendCooldown > 0) return
    setResendMsg(null)
    setResending(true)
    try {
      const res = await fetch('/site-api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resendEmail, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setResendMsg({ type: 'err', text: data.error || '发送失败，请稍后重试' })
        setResetSignal((n) => n + 1)
        return
      }
      setResendMsg({
        type: 'ok',
        text: data.message || '验证邮件已发送，请在 24 小时内查收邮箱（含垃圾邮件箱）并点击链接激活。',
      })
      setResendCooldown(60)
      setResetSignal((n) => n + 1)
    } catch {
      setResendMsg({ type: 'err', text: '网络异常，请稍后重试' })
      setResetSignal((n) => n + 1)
    } finally {
      setResending(false)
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
                  : '邮箱验证'}
          </h1>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {status === 'verifying'
              ? '请稍候，系统正在核验你的邮箱验证凭证'
              : status === 'success'
                ? verifiedEmail
                  ? `${verifiedEmail} 已完成验证，现在可以登录使用全部功能`
                  : '你的账号邮箱已完成验证，现在可以登录使用全部功能'
                : status === 'error'
                  ? message
                  : '输入注册邮箱重新获取验证链接，或直接点击邮件中的验证链接完成激活'}
          </p>
        </div>

        {status === 'success' && (
          <div className="space-y-3 pt-1">
            <FormAlert tone="success">{message}</FormAlert>
            <Link
              prefetch={false}
              href="/login"
              className={buttonClasses({ variant: 'primary', size: 'xl', fullWidth: true })}
            >
              前往登录
            </Link>
          </div>
        )}

        {(status === 'error' || status === 'idle') && (
          <form onSubmit={handleResend} className="space-y-4 border-t pt-5" style={{ borderColor: 'var(--border)' }}>
            <div className="space-y-1.5">
              <FieldLabel htmlFor="resend-verify-email">重新发送验证邮件</FieldLabel>
              <Input
                id="resend-verify-email"
                type="email"
                controlSize="lg"
                required
                autoComplete="email"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                placeholder="输入注册时填写的邮箱"
              />
            </div>

            <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

            {resendMsg && (
              <FormAlert tone={resendMsg.type === 'ok' ? 'success' : 'error'}>
                {resendMsg.text}
              </FormAlert>
            )}

            <Button type="submit" variant="primary" size="xl" fullWidth loading={resending} disabled={resendCooldown > 0}>
              {resending
                ? '正在发送...'
                : resendCooldown > 0
                  ? `${resendCooldown} 秒后可重新发送`
                  : '重新发送验证邮件'}
            </Button>

            <p className="text-center text-[11.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              验证链接 24 小时内有效；若收件箱未收到，请检查垃圾邮件箱或广告邮件。
            </p>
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
