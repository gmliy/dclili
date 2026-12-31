'use client'

import { CheckCircle2, Loader2, Send } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'

import { TurnstileWidget } from '@/components/TurnstileWidget'

export type ContactCategory = 'cooperation' | 'suggestion' | 'copyright' | 'other'

const CATEGORY_OPTIONS: Array<{ value: ContactCategory; label: string; hint: string }> = [
  { value: 'cooperation', label: '合作咨询', hint: '商务合作、创作者入驻与资源联动' },
  { value: 'suggestion', label: '内容建议', hint: '功能改进、栏目建议与浏览体验反馈' },
  { value: 'copyright', label: '版权反馈', hint: '著作权、肖像权或 DMCA 侵权处理' },
  { value: 'other', label: '其他留言', hint: '账号协助或其他需要沟通的事项' },
]

const MAX_MESSAGE_LEN = 400

type ContactFormClientProps = {
  initialCategory?: ContactCategory
  defaultName?: string
  defaultEmail?: string
  isLoggedIn?: boolean
}

export function ContactFormClient({
  initialCategory = 'suggestion',
  defaultName = '',
  defaultEmail = '',
  isLoggedIn = false,
}: ContactFormClientProps) {
  const [category, setCategory] = useState<ContactCategory>(initialCategory)
  const [name, setName] = useState(defaultName)
  const [email, setEmail] = useState(defaultEmail)
  const [message, setMessage] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileReset, setTurnstileReset] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)

  const remainingChars = MAX_MESSAGE_LEN - message.length

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setError(null)

    const trimmedMsg = message.trim()
    if (trimmedMsg.length < 5) {
      setError('请至少输入 5 个字的留言内容')
      return
    }
    if (trimmedMsg.length > MAX_MESSAGE_LEN) {
      setError(`留言内容请控制在 ${MAX_MESSAGE_LEN} 字以内`)
      return
    }
    const trimmedEmail = email.trim()
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('请输入有效的电子邮箱地址，或留空')
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch('/site-api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          name: name.trim(),
          email: trimmedEmail,
          message: trimmedMsg,
          turnstileToken,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setError(data.error || '提交失败，请稍后重试')
        setTurnstileReset((n) => n + 1)
        return
      }
      setSubmitted(true)
      setMessage('')
      setTurnstileReset((n) => n + 1)
    } catch {
      setError('网络异常，请稍后重试')
      setTurnstileReset((n) => n + 1)
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <div
        data-testid="contact-success-card"
        className="space-y-4 rounded-[14px] border p-6 sm:p-8"
        style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
      >
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="h-5 w-5 shrink-0" style={{ color: 'var(--text)' }} />
          <h2 className="text-[17px] font-semibold" style={{ color: 'var(--text)' }}>
            留言已收到
          </h2>
        </div>
        <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          感谢您的反馈。您的留言已进入后台处理队列，我们会尽快查阅；如您留下了联系邮箱，我们将在需要回复时通过邮件与您联系。
        </p>
        <div className="flex flex-wrap items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => setSubmitted(false)}
            className="btn-outline h-9 rounded-full px-4 text-[13px] font-medium"
          >
            继续留言
          </button>
          <Link
            prefetch={false}
            href="/"
            className="btn-ghost h-9 rounded-full px-4 text-[13px]"
          >
            返回首页
          </Link>
        </div>
      </div>
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="contact-form"
      className="space-y-5 rounded-[14px] border p-5 sm:p-6"
      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
      noValidate
    >
      {/* 留言类型 */}
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium" style={{ color: 'var(--text)' }}>
          留言类型
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {CATEGORY_OPTIONS.map((opt) => {
            const active = category === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(opt.value)}
                className="h-9 rounded-[8px] border px-3 text-[13px] font-medium transition-colors"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--text)',
                        borderColor: 'var(--text)',
                        color: 'var(--bg)',
                      }
                    : {
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                {opt.label}
              </button>
            )
          })}
        </div>
        <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {CATEGORY_OPTIONS.find((o) => o.value === category)?.hint}
        </p>
      </fieldset>

      {/* 称呼与邮箱 */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="contact-name"
            className="block text-[13px] font-medium"
            style={{ color: 'var(--text)' }}
          >
            称呼{' '}
            <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
              （选填{isLoggedIn && defaultName ? '，已自动带出' : ''}）
            </span>
          </label>
          <input
            id="contact-name"
            name="name"
            type="text"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="您的称呼或昵称"
            className="h-10 w-full rounded-[8px] border px-3 text-[14px] outline-none transition-colors focus:border-[var(--text)]"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="contact-email"
            className="block text-[13px] font-medium"
            style={{ color: 'var(--text)' }}
          >
            联系邮箱{' '}
            <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
              （选填{isLoggedIn && defaultEmail ? '，已自动带出' : ''}）
            </span>
          </label>
          <input
            id="contact-email"
            name="email"
            type="email"
            maxLength={120}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            className="h-10 w-full rounded-[8px] border px-3 text-[14px] outline-none transition-colors focus:border-[var(--text)]"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          />
        </div>
      </div>

      {/* 留言内容 */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="contact-message"
            className="block text-[13px] font-medium"
            style={{ color: 'var(--text)' }}
          >
            留言内容 <span style={{ color: 'var(--text-muted)' }}>*</span>
          </label>
          <span
            className="tabular-nums text-[12px]"
            style={{ color: remainingChars < 30 ? 'var(--text)' : 'var(--text-muted)' }}
          >
            {message.length} / {MAX_MESSAGE_LEN}
          </span>
        </div>
        <textarea
          id="contact-message"
          name="message"
          rows={5}
          maxLength={MAX_MESSAGE_LEN}
          required
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="请详细描述您的合作意向、改进建议或需要处理的页面链接与说明（至少 5 字）..."
          className="w-full resize-y rounded-[8px] border px-3 py-2.5 text-[14px] leading-relaxed outline-none transition-colors focus:border-[var(--text)]"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border)',
            color: 'var(--text)',
          }}
        />
      </div>

      <TurnstileWidget onToken={setTurnstileToken} resetSignal={turnstileReset} />

      {error && (
        <p
          role="alert"
          className="rounded-[8px] border px-3.5 py-2.5 text-[13px]"
          style={{
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--surface-subtle)',
            color: 'var(--text)',
          }}
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
          为防止滥用，每 15 分钟最多提交 5 条留言。
        </p>
        <button
          type="submit"
          disabled={submitting}
          className="btn-primary inline-flex h-10 items-center justify-center gap-2 rounded-full px-5 text-[13.5px] font-medium disabled:opacity-50"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>提交中...</span>
            </>
          ) : (
            <>
              <Send className="h-3.5 w-3.5" />
              <span>提交留言</span>
            </>
          )}
        </button>
      </div>
    </form>
  )
}
