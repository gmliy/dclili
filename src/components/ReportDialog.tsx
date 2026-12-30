'use client'

import { Check, X } from 'lucide-react'
import dynamic from 'next/dynamic'
import React, { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { Button } from '@/components/ui/Button'
import { FieldLabel, FormAlert, Select, Textarea } from '@/components/ui/FormControls'
import { lockBodyScroll } from '@/lib/scrollLock'
import type { TargetCollection } from '@/payload-types'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)

const BASE_REASONS = [
  { value: 'inappropriate', label: '违规或不当内容' },
  { value: 'copyright', label: '侵权/版权问题' },
  { value: 'spam', label: '垃圾广告' },
  { value: 'other', label: '其他问题' },
] as const

type ReportReasonValue = 'broken_link' | (typeof BASE_REASONS)[number]['value']

function getReasonsForTarget(targetType: TargetCollection | 'comments'): Array<{ value: ReportReasonValue; label: string }> {
  if (targetType === 'comments') {
    return [...BASE_REASONS]
  }
  const brokenLabel =
    targetType === 'videos'
      ? '视频无法播放或失效'
      : '无法加载/显示异常'
  return [{ value: 'broken_link', label: brokenLabel }, ...BASE_REASONS]
}

type ReportDialogProps = {
  targetType: TargetCollection | 'comments'
  targetId: number
  onClose: () => void
}

export function ReportDialog({ targetType, targetId, onClose }: ReportDialogProps) {
  const isCommentTarget = targetType === 'comments'
  const availableReasons = getReasonsForTarget(targetType)
  const defaultReason: ReportReasonValue = isCommentTarget
    ? 'inappropriate'
    : 'broken_link'
  const reasonSelectId = useId()
  const detailsTextareaId = useId()

  const [reason, setReason] = useState<ReportReasonValue>(defaultReason)
  const [details, setDetails] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const unlockScroll = lockBodyScroll()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      unlockScroll()
      window.removeEventListener('keydown', onKeyDown)
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [onClose])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch('/site-api/engage/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetId, reason, details, turnstileToken }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setError(data.error || '提交失败，请稍后重试')
        setResetSignal((n) => n + 1)
        return
      }
      setSubmitted(true)
      setResetSignal((n) => n + 1)
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        onClose()
      }, 1200)
    } catch {
      setError('网络异常，请稍后重试')
      setResetSignal((n) => n + 1)
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[6px]"
      role="dialog"
      aria-modal="true"
      aria-label="提交反馈或举报"
      onClick={onClose}
    >
      <div
        className="modal-card animate-modal-spring max-h-[86svh] w-full max-w-[400px] overflow-y-auto rounded-[24px] p-5 sm:p-6"
        style={{ color: 'var(--text)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3.5">
          <h3 className="text-[16px] font-semibold">反馈失效或举报内容</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="flex h-8 w-8 items-center justify-center rounded-full transition-all duration-200 hover:rotate-90 hover:bg-[var(--surface-hover)] active:scale-90"
            style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {submitted ? (
          <div className="flex flex-col items-center py-8 text-center">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
            >
              <Check className="h-5 w-5" />
            </div>
            <p className="mt-3 text-[14px] font-medium">感谢反馈，管理员会尽快核实处理。</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <FieldLabel htmlFor={reasonSelectId}>反馈类型</FieldLabel>
              <Select
                id={reasonSelectId}
                value={reason}
                onChange={(e) => setReason(e.target.value as ReportReasonValue)}
              >
                {availableReasons.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <FieldLabel htmlFor={detailsTextareaId}>补充说明（选填）</FieldLabel>
              <Textarea
                id={detailsTextareaId}
                rows={3}
                maxLength={500}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="例如：第 2 条线路播放卡顿，或具体违规说明..."
              />
            </div>

            <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />

            {error && <FormAlert tone="error">{error}</FormAlert>}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button variant="outline" size="md" onClick={onClose}>
                取消
              </Button>
              <Button type="submit" variant="primary" size="md" loading={submitting}>
                {submitting ? '提交中...' : '提交反馈'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  )
}
