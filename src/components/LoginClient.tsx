'use client'

import { Bookmark, Film, Images } from 'lucide-react'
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const res = await fetch('/site-api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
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

  return (
    <div className="mx-auto max-w-[820px] py-6 sm:py-12">
      <div className="card-surface grid grid-cols-1 overflow-hidden md:grid-cols-12" style={{ boxShadow: 'var(--shadow-md)' }}>
        {/* 左侧黑曜石品牌展示面板（桌面端显示） */}
        <div className="hidden flex-col justify-between bg-[#141416] p-8 text-white md:col-span-5 md:flex">
          <div className="space-y-3">
            <span className="inline-block text-[14px] font-semibold tracking-[0.2em] uppercase text-white/95">
              DCLILI
            </span>
            <h2 className="text-[20px] font-semibold leading-snug tracking-[-0.02em] text-white">
              现代视听与精选视觉画廊
            </h2>
            <p className="text-[13px] leading-relaxed text-white/65">
              登录账号后，在桌面与移动端同步你的浏览足迹、收藏夹与会员权益。
            </p>
          </div>

          <ul className="space-y-3.5 text-[13px] text-white/80">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-white/10">
                <Film className="h-3.5 w-3.5" />
              </span>
              <span>多清晰度流媒体与断点续播记录</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-white/10">
                <Images className="h-3.5 w-3.5" />
              </span>
              <span>原始画幅高清写真与全屏灯箱浏览</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-white/10">
                <Bookmark className="h-3.5 w-3.5" />
              </span>
              <span>分类收藏夹、关注创作者与即时更新</span>
            </li>
          </ul>

          <p className="text-[11px] text-white/45">
            安全加密登录 · 跨端实时同步
          </p>
        </div>

        {/* 右侧表单面板 */}
        <div className="p-6 sm:p-8 md:col-span-7 md:p-9">
          <div className="mb-6 space-y-1.5">
            <h1 className="text-[22px] font-semibold tracking-tight sm:text-[24px]" style={{ color: 'var(--text)' }}>
              欢迎回来
            </h1>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              使用邮箱和密码登录你的账号
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <FieldLabel htmlFor="login-email">邮箱地址</FieldLabel>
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
                    className="font-medium transition-colors hover:text-[var(--text)]"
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

            <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting}>
              {submitting ? '登录中...' : '立即登录'}
            </Button>
          </form>

          {allowRegistration && (
            <p className="mt-6 border-t pt-5 text-center text-[13px]" style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
              还没有账号？{' '}
              <Link
                prefetch={false}
                href={`/register?redirect=${encodeURIComponent(redirect)}`}
                className="font-semibold underline underline-offset-4 transition-opacity hover:opacity-80"
                style={{ color: 'var(--text)' }}
              >
                免费注册
              </Link>
            </p>
          )}
        </div>
      </div>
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
