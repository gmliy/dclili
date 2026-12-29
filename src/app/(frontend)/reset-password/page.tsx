'use client'

import { AlertTriangle, Check } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import React, { Suspense, useEffect, useRef, useState } from 'react'

import { Button, buttonClasses } from '@/components/ui/Button'
import { FieldLabel, FormAlert, PasswordInput } from '@/components/ui/FormControls'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

function ResetPasswordForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = (searchParams.get('token') || '').trim()

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const redirectTimerRef = useRef<number | null>(null)

  const lengthOk = password.length >= 8
  const matchOk = confirmPassword.length > 0 && password === confirmPassword

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current)
      }
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!token) {
      setError('重置链接无效或缺少凭证，请重新申请找回密码')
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
        body: JSON.stringify({ token, password, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setError(data.error || '重置失败，链接可能已过期，请重新申请')
        setResetSignal((n) => n + 1)
        return
      }
      setDone(true)
      if (redirectTimerRef.current !== null) window.clearTimeout(redirectTimerRef.current)
      redirectTimerRef.current = window.setTimeout(() => {
        redirectTimerRef.current = null
        router.push('/account')
        router.refresh()
      }, 1500)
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
        <div className="mb-6 space-y-1.5 text-center">
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
            设置新密码
          </h1>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {!token
              ? '当前链接缺少有效的重置凭证'
              : '请为你绑定的账号设置一个新的登录密码，重置后旧设备登录状态将自动失效'}
          </p>
        </div>

        {done ? (
          <div className="space-y-4">
            <FormAlert tone="success">密码已重置成功并自动登录，正在跳转至个人中心...</FormAlert>
            <Link
              prefetch={false}
              href="/account"
              className={buttonClasses({ variant: 'primary', size: 'lg', fullWidth: true })}
            >
              立即进入个人中心
            </Link>
          </div>
        ) : !token ? (
          <div className="space-y-4">
            <div
              className="flex items-start gap-2.5 rounded-[8px] border p-4 text-[13px] leading-relaxed"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--warning, #d97706)' }} />
              <div className="space-y-1">
                <p className="font-medium" style={{ color: 'var(--text)' }}>
                  重置链接无效或不完整
                </p>
                <p>请直接点击邮件中的完整重置按钮，或重新发起一次找回密码请求（链接有效期 1 小时）。</p>
              </div>
            </div>
            <Link
              prefetch={false}
              href="/forgot-password"
              className={buttonClasses({ variant: 'primary', size: 'xl', fullWidth: true })}
            >
              重新申请找回密码
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <FieldLabel htmlFor="reset-password" hint="至少 8 位">
                新密码
              </FieldLabel>
              <PasswordInput
                id="reset-password"
                controlSize="lg"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入至少 8 位新密码"
              />
            </div>

            <div className="space-y-1.5">
              <FieldLabel htmlFor="reset-confirm">确认新密码</FieldLabel>
              <PasswordInput
                id="reset-confirm"
                controlSize="lg"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="请再次输入新密码"
              />
            </div>

            <div
              className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[7px] border px-3 py-2 text-[11.5px]"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text-muted)',
              }}
            >
              <span className="inline-flex items-center gap-1" style={{ color: lengthOk ? 'var(--success)' : undefined }}>
                <Check className="h-3.5 w-3.5" />
                密码不少于 8 位
              </span>
              <span className="inline-flex items-center gap-1" style={{ color: matchOk ? 'var(--success)' : undefined }}>
                <Check className="h-3.5 w-3.5" />
                两次输入一致
              </span>
            </div>

            <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

            {error && <FormAlert tone="error">{error}</FormAlert>}

            <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting}>
              {submitting ? '正在保存新密码...' : '确认重置密码'}
            </Button>
          </form>
        )}

        <p
          className="mt-6 border-t pt-5 text-center text-[13px]"
          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
        >
          <Link prefetch={false} href="/forgot-password" className="underline underline-offset-4 hover:text-[var(--text)]">
            重新发送重置邮件
          </Link>
        </p>
      </div>
    </div>
  )
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
          正在加载重置页面...
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  )
}
