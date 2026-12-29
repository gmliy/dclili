'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import React, { Suspense, useState } from 'react'

import { Button } from '@/components/ui/Button'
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
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setError(data.error || '注册失败，请稍后重试')
        setResetSignal((n) => n + 1)
        return
      }
      trackEvent('sign_up', { method: 'email' })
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
    <div className="mx-auto max-w-[400px] py-8 sm:py-14">
      <div
        className="card-surface p-6 sm:p-8"
        style={{ boxShadow: 'var(--shadow-xs)' }}
      >
        <div className="mb-6 space-y-1.5 text-center">
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
            注册新账号
          </h1>
          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            加入平台，收藏喜欢的内容并关注创作者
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
            <FieldLabel htmlFor="reg-email">邮箱地址</FieldLabel>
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
              placeholder="请再次输入密码"
            />
          </div>

          <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

          {error && <FormAlert tone="error">{error}</FormAlert>}

          <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting}>
            {submitting ? '注册中...' : '立即注册'}
          </Button>
        </form>

        <p className="mt-6 border-t pt-5 text-center text-[13px]" style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
          已有账号？{' '}
          <Link
            prefetch={false}
            href={`/login?redirect=${encodeURIComponent(redirect)}`}
            className="font-semibold underline underline-offset-4 transition-opacity hover:opacity-80"
            style={{ color: 'var(--text)' }}
          >
            直接登录
          </Link>
        </p>
      </div>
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
