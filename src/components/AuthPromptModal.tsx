'use client'

import { Bookmark, Heart, LogIn, UserPlus, X } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import React, { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { Button } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Input, PasswordInput } from '@/components/ui/FormControls'
import { trackEvent } from '@/lib/analytics'
import { lockBodyScroll } from '@/lib/scrollLock'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

export type AuthPromptReason = 'like' | 'bookmark' | 'follow' | 'generic'

type AuthPromptModalProps = {
  open: boolean
  reason?: AuthPromptReason
  onClose: () => void
  onAuthenticated?: () => void | Promise<void>
}

const REASON_META: Record<
  AuthPromptReason,
  { title: string; subtitle: string; icon: 'like' | 'bookmark' | 'follow' | 'generic' }
> = {
  like: {
    title: '登录后点赞',
    subtitle: '登录账号后自动完成点赞，并同步你的喜欢记录',
    icon: 'like',
  },
  bookmark: {
    title: '登录后收藏',
    subtitle: '登录账号后自动收藏当前内容，随时在个人中心回看',
    icon: 'bookmark',
  },
  follow: {
    title: '登录后关注创作者',
    subtitle: '关注后可在「关注动态」第一时间看到 TA 的新作',
    icon: 'follow',
  },
  generic: {
    title: '登录账号',
    subtitle: '输入邮箱和密码，无需离开当前页面即可继续互动',
    icon: 'generic',
  },
}

export function AuthPromptModal({
  open,
  reason = 'generic',
  onClose,
  onAuthenticated,
}: AuthPromptModalProps) {
  const router = useRouter()
  const pathname = usePathname()
  const emailId = useId()
  const passwordId = useId()
  const emailInputRef = useRef<HTMLInputElement | null>(null)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setError(null)
    const unlock = lockBodyScroll()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    const focusTimer = window.setTimeout(() => {
      emailInputRef.current?.focus()
    }, 60)
    return () => {
      window.clearTimeout(focusTimer)
      unlock()
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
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
      trackEvent('login', { method: 'modal_email' })
      onClose()
      if (onAuthenticated) {
        await onAuthenticated()
      }
      router.refresh()
    } catch {
      setError('网络异常，请稍后重试')
      setResetSignal((n) => n + 1)
    } finally {
      setSubmitting(false)
    }
  }

  if (!open || typeof document === 'undefined') return null

  const meta = REASON_META[reason]
  const redirectParam = encodeURIComponent(pathname || '/')

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-md sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={meta.title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="glass-modal animate-modal-in w-full max-w-[400px] overflow-hidden rounded-t-[26px] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-[22px] sm:pb-6">
        {/* 移动端顶部抽屉指示条 */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-9 rounded-full bg-[var(--text)]/15" />
        </div>

        {/* 弹窗头部 */}
        <div className="flex items-start justify-between gap-3 px-5 pb-4 pt-4 sm:px-6 sm:pt-5">
          <div className="flex items-center gap-3">
            <span
              className="glass-inset flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
              style={{ color: 'var(--text)' }}
            >
              {meta.icon === 'like' && <Heart className="h-4.5 w-4.5" />}
              {meta.icon === 'bookmark' && <Bookmark className="h-4.5 w-4.5" />}
              {meta.icon === 'follow' && <UserPlus className="h-4.5 w-4.5" />}
              {meta.icon === 'generic' && <LogIn className="h-4.5 w-4.5" />}
            </span>
            <div className="min-w-0">
              <h3 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>
                {meta.title}
              </h3>
              <p className="mt-0.5 text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {meta.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭登录弹窗"
            className="glass-inset inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-opacity hover:opacity-75"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 快捷登录表单 */}
        <form onSubmit={handleSubmit} className="space-y-3.5 px-5 sm:px-6">
          <div className="space-y-1.5">
            <FieldLabel htmlFor={emailId}>邮箱</FieldLabel>
            <Input
              ref={emailInputRef}
              id={emailId}
              type="email"
              controlSize="lg"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="rounded-[12px] bg-[var(--surface)]/80"
            />
          </div>

          <div className="space-y-1.5">
            <FieldLabel
              htmlFor={passwordId}
              hint={
                <Link
                  prefetch={false}
                  href="/forgot-password"
                  onClick={onClose}
                  className="transition-colors hover:text-[var(--text)]"
                >
                  忘记密码？
                </Link>
              }
            >
              密码
            </FieldLabel>
            <PasswordInput
              id={passwordId}
              controlSize="lg"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入密码"
              className="rounded-[12px] bg-[var(--surface)]/80"
            />
          </div>

          <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

          {error && <FormAlert tone="error">{error}</FormAlert>}

          <Button
            type="submit"
            variant="primary"
            size="xl"
            fullWidth
            loading={submitting}
            className="mt-1 rounded-full"
          >
            {submitting ? '登录中...' : '立即登录并继续'}
          </Button>
        </form>

        {/* 底部注册引导 */}
        <div
          className="mt-4 flex items-center justify-center gap-1.5 px-5 text-[12.5px] sm:px-6"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>还没有账号？</span>
          <Link
            prefetch={false}
            href={`/register?redirect=${redirectParam}`}
            onClick={onClose}
            className="font-semibold underline underline-offset-4 transition-opacity hover:opacity-75"
            style={{ color: 'var(--text)' }}
          >
            免费注册
          </Link>
        </div>
      </div>
    </div>,
    document.body,
  )
}
