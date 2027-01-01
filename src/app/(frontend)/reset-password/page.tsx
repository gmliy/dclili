'use client'

import { ArrowRight, Check, KeyRound } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import React, { Suspense, useState } from 'react'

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

  const lengthOk = password.length >= 8
  const matchOk = confirmPassword.length > 0 && password === confirmPassword

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!token) {
      setError('重置凭证无效或已缺失，请前往找回密码页面通过 6 位验证码重置')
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
        setError(data.error || '重置失败，链接可能已过期，请前往找回密码页面使用验证码重置')
        setResetSignal((n) => n + 1)
        return
      }
      setDone(true)
      router.push('/account')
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
          {!token && (
            <div
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-[10px] border"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              <KeyRound className="h-5 w-5" />
            </div>
          )}
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
            {!token ? '已升级为验证码找回密码' : '设置新密码'}
          </h1>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {!token
              ? '找回密码已升级为更便捷的 6 位邮箱数字验证码方式，无需跳转链接即可完成重置。'
              : '请为您的账号设置新的登录密码，重置后旧设备登录状态将自动失效'}
          </p>
        </div>

        {done ? (
          <div className="space-y-4">
            <FormAlert tone="success">密码已重置成功，正在跳转至个人中心...</FormAlert>
            <Link
              prefetch={false}
              href="/account"
              className={buttonClasses({ variant: 'primary', size: 'xl', fullWidth: true, className: 'min-h-[44px]' })}
            >
              立即进入个人中心
            </Link>
          </div>
        ) : !token ? (
          <div className="space-y-3">
            <Link
              prefetch={false}
              href="/forgot-password"
              className={buttonClasses({ variant: 'primary', size: 'xl', fullWidth: true, className: 'min-h-[44px]' })}
            >
              <span>前往找回密码</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              prefetch={false}
              href="/login"
              className={buttonClasses({ variant: 'outline', size: 'xl', fullWidth: true, className: 'min-h-[44px]' })}
            >
              返回登录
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
                className="!text-[16px]"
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
                className="!text-[16px]"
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

            <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting} className="min-h-[44px]">
              {submitting ? '正在保存新密码...' : '确认重置密码'}
            </Button>
          </form>
        )}

        {token && (
          <p
            className="mt-6 border-t pt-5 text-center text-[13px]"
            style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            <Link prefetch={false} href="/forgot-password" className="underline underline-offset-4 hover:text-[var(--text)]">
              改用 6 位验证码找回密码
            </Link>
          </p>
        )}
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
