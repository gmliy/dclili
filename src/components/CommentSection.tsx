'use client'

import { CornerDownRight, Crown, Loader2, MessageSquare, Send, ShieldCheck, Trash2, X } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import React, { useEffect, useMemo, useRef, useState } from 'react'

import { ReportButton } from '@/components/ReportButton'
import { Button } from '@/components/ui/Button'
import { FormAlert, Textarea } from '@/components/ui/FormControls'

import type { TargetCollection } from '@/payload-types'

const TurnstileWidget = dynamic(
  () => import('@/components/TurnstileWidget').then((m) => m.TurnstileWidget),
  { ssr: false },
)
const AuthPromptModal = dynamic(
  () => import('@/components/AuthPromptModal').then((m) => m.AuthPromptModal),
  { ssr: false },
)

export type CommentItem = {
  id: number
  parentId?: number | null
  content: string
  createdAt: string
  author: {
    id: number | null
    name: string
    role: 'admin' | 'vip' | 'member'
    isVipActive?: boolean
    avatarUrl: string | null
  }
}

type CommentSectionProps = {
  targetType: TargetCollection
  targetId: number
  initialComments: CommentItem[]
  initialHasMore?: boolean
  initialTotalCount?: number
  isLoggedIn: boolean
  currentUserId?: number | null
  isAdmin?: boolean
  commentsEnabled?: boolean
  compact?: boolean
}

const COMMENT_TIME_FORMATTER_ZH = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

function formatCommentTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return COMMENT_TIME_FORMATTER_ZH.format(date)
}

export function CommentSection({
  targetType,
  targetId,
  initialComments,
  initialHasMore = false,
  initialTotalCount,
  isLoggedIn,
  currentUserId = null,
  isAdmin = false,
  commentsEnabled = true,
  compact = false,
}: CommentSectionProps) {
  const [comments, setComments] = useState<CommentItem[]>(initialComments)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(initialHasMore)
  const [totalCount, setTotalCount] = useState<number>(initialTotalCount ?? initialComments.length)
  const [loadingMore, setLoadingMore] = useState(false)
  const [content, setContent] = useState('')
  const [replyTarget, setReplyTarget] = useState<{ id: number; authorName: string } | null>(null)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [resetSignal, setResetSignal] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [mountTurnstile, setMountTurnstile] = useState(false)
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [inputFocused, setInputFocused] = useState(false)
  const sectionRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    setComments(initialComments)
    setPage(1)
    setHasMore(initialHasMore)
    setTotalCount(initialTotalCount ?? initialComments.length)
    setLoadingMore(false)
    setContent('')
    setReplyTarget(null)
    setConfirmDeleteId(null)
    setError(null)
    setNotice(null)
  }, [targetType, targetId, initialComments, initialHasMore, initialTotalCount])

  useEffect(() => {
    if (!isLoggedIn || mountTurnstile) return
    const el = sectionRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setMountTurnstile(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setMountTurnstile(true)
          observer.disconnect()
        }
      },
      { rootMargin: '250px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [isLoggedIn, mountTurnstile])

  const handleDeleteComment = async (id: number) => {
    if (deletingId !== null) return
    const prevComments = comments
    const prevTotal = totalCount
    const removed = comments.filter((c) => c.id === id || c.parentId === id).length
    setComments((prev) => prev.filter((c) => c.id !== id && c.parentId !== id))
    setTotalCount((n) => Math.max(0, n - removed))
    setConfirmDeleteId(null)
    setDeletingId(id)
    setError(null)
    try {
      const res = await fetch('/site-api/engage/comments', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setComments(prevComments)
        setTotalCount(prevTotal)
        setError(data.error || '删除评论失败')
        return
      }
    } catch {
      setComments(prevComments)
      setTotalCount(prevTotal)
      setError('网络异常，删除失败')
    } finally {
      setDeletingId(null)
    }
  }

  const { topLevel, repliesByParent, visibleCount } = useMemo(() => {
    const roots: CommentItem[] = []
    const rootIds = new Set<number>()
    const map = new Map<number, CommentItem[]>()
    for (const item of comments) {
      if (!item.parentId) {
        roots.push(item)
        rootIds.add(item.id)
      }
    }
    let replyCount = 0
    for (const item of comments) {
      if (item.parentId && rootIds.has(item.parentId)) {
        const list = map.get(item.parentId) || []
        list.push(item)
        map.set(item.parentId, list)
        replyCount += 1
      }
    }
    for (const [k, list] of map.entries()) {
      map.set(
        k,
        [...list].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
      )
    }
    return { topLevel: roots, repliesByParent: map, visibleCount: roots.length + replyCount }
  }, [comments])

  const handleLoadMore = async () => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    setError(null)
    try {
      const nextPage = page + 1
      const params = new URLSearchParams({
        targetType,
        targetId: String(targetId),
        page: String(nextPage),
        limit: '30',
      })
      const res = await fetch(`/site-api/engage/comments?${params.toString()}`)
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        items?: CommentItem[]
        hasNextPage?: boolean
        totalDocs?: number
      }
      if (res.ok && data.ok && Array.isArray(data.items)) {
        setComments((prev) => {
          const existingIds = new Set(prev.map((c) => c.id))
          const merged = [...prev]
          for (const item of data.items!) {
            if (!existingIds.has(item.id)) {
              existingIds.add(item.id)
              merged.push(item)
            }
          }
          return merged
        })
        setPage(nextPage)
        setHasMore(Boolean(data.hasNextPage))
        if (typeof data.totalDocs === 'number') {
          setTotalCount(data.totalDocs)
        }
      } else {
        setError(data.error || '加载更多评论失败，请稍后重试')
      }
    } catch {
      setError('加载更多评论失败，请稍后重试')
    } finally {
      setLoadingMore(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = content.trim()
    if (trimmed.length < 2) {
      setError('评论内容至少需要 2 个字')
      return
    }
    const submittedParent = replyTarget
    const tempId = -Date.now()
    const optimisticItem: CommentItem = {
      id: tempId,
      parentId: submittedParent?.id ?? null,
      content: trimmed,
      createdAt: new Date().toISOString(),
      author: {
        id: currentUserId ?? 0,
        name: '我',
        role: isAdmin ? 'admin' : 'member',
        avatarUrl: null,
      },
    }
    const prevComments = comments
    const prevTotal = totalCount
    setComments((prev) => [optimisticItem, ...prev])
    setTotalCount((n) => n + 1)
    setContent('')
    setReplyTarget(null)
    setSubmitting(true)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch('/site-api/engage/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType,
          targetId,
          parentId: submittedParent?.id ?? null,
          content: trimmed,
          turnstileToken,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        pendingApproval?: boolean
        message?: string
        comment?: CommentItem
      }
      if (!res.ok || !data.ok) {
        setComments(prevComments)
        setTotalCount(prevTotal)
        setContent(trimmed)
        setReplyTarget(submittedParent)
        setError(data.error || '发表失败，请稍后重试')
        setResetSignal((n) => n + 1)
        return
      }
      if (data.pendingApproval) {
        setComments(prevComments)
        setTotalCount(prevTotal)
        setNotice(data.message || '评论已提交，将在管理员审核通过后公开展示。')
        setResetSignal((n) => n + 1)
        return
      }
      if (!data.comment) {
        setComments(prevComments)
        setTotalCount(prevTotal)
        setContent(trimmed)
        setReplyTarget(submittedParent)
        setError('发表失败，请稍后重试')
        setResetSignal((n) => n + 1)
        return
      }
      setComments((prev) => prev.map((c) => (c.id === tempId ? data.comment! : c)))
      setResetSignal((n) => n + 1)
    } catch {
      setComments(prevComments)
      setTotalCount(prevTotal)
      setContent(trimmed)
      setReplyTarget(submittedParent)
      setError('网络异常，请稍后重试')
      setResetSignal((n) => n + 1)
    } finally {
      setSubmitting(false)
    }
  }

  const displayCount = Math.max(totalCount, visibleCount)

  const renderCommentRow = (item: CommentItem, isReply = false) => (
    <div key={item.id} className="flex gap-3">
      {item.author.avatarUrl ? (
        <img
          src={item.author.avatarUrl}
          alt={item.author.name}
          width={isReply ? 28 : 36}
          height={isReply ? 28 : 36}
          loading="lazy"
          decoding="async"
          className={`${isReply ? 'h-7 w-7' : 'h-9 w-9'} shrink-0 rounded-full border object-cover`}
          style={{ borderColor: 'var(--border)' }}
        />
      ) : (
        <span
          className={`flex ${isReply ? 'h-7 w-7 text-[11px]' : 'h-9 w-9 text-xs'} shrink-0 items-center justify-center rounded-full font-semibold`}
          style={{
            backgroundColor: 'var(--surface-muted)',
            color: 'var(--text)',
          }}
        >
          {item.author.name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {item.author.id ? (
            <Link prefetch={false} href={`/r/${item.author.id}`} className="font-semibold hover:underline" style={{ color: 'var(--text)' }}>
              {item.author.name}
            </Link>
          ) : (
            <span className="font-semibold" style={{ color: 'var(--text)' }}>
              {item.author.name}
            </span>
          )}
          {item.author.role === 'admin' && (
            <span
              className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <ShieldCheck className="h-3 w-3" />
              管理员
            </span>
          )}
          {item.author.role !== 'admin' && item.author.isVipActive && (
            <span
              className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold"
              style={{ backgroundColor: 'var(--vip)', color: 'var(--vip-ink)' }}
            >
              <Crown className="h-3 w-3" />
              VIP
            </span>
          )}
          <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {formatCommentTime(item.createdAt)}
          </span>
        </div>
        <p className="mt-1.5 whitespace-pre-line text-[14px] leading-relaxed" style={{ color: 'var(--text-body)' }}>
          {item.content}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-4">
          {commentsEnabled && isLoggedIn && (
            <button
              type="button"
              onClick={() => {
                setReplyTarget({ id: item.id, authorName: item.author.name })
                if (!content.startsWith(`@${item.author.name} `)) {
                  setContent(`@${item.author.name} `)
                }
              }}
              className="inline-flex items-center gap-1 text-xs font-medium transition-opacity hover:opacity-75"
              style={{ color: 'var(--text-muted)' }}
            >
              <CornerDownRight className="h-3.5 w-3.5" />
              <span>回复</span>
            </button>
          )}
          {(isAdmin || (currentUserId !== null && item.author.id === currentUserId)) &&
            (confirmDeleteId === item.id ? (
              <span className="inline-flex items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={deletingId === item.id}
                  onClick={() => handleDeleteComment(item.id)}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--danger)', color: '#ffffff' }}
                >
                  {deletingId === item.id && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>{deletingId === item.id ? '删除中...' : '确认删除'}</span>
                </button>
                <button
                  type="button"
                  disabled={deletingId === item.id}
                  onClick={() => setConfirmDeleteId(null)}
                  className="font-medium transition-opacity hover:opacity-75 disabled:opacity-50"
                  style={{ color: 'var(--text-muted)' }}
                >
                  取消
                </button>
              </span>
            ) : (
              <button
                type="button"
                disabled={deletingId === item.id}
                onClick={() => setConfirmDeleteId(item.id)}
                className="inline-flex items-center gap-1 text-xs font-medium transition-opacity hover:opacity-75 disabled:opacity-50"
                style={{ color: 'var(--danger)' }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>删除</span>
              </button>
            ))}
          <ReportButton targetType="comments" targetId={item.id} compact />
        </div>
      </div>
    </div>
  )

  return (
    <section
      ref={sectionRef}
      className={compact ? 'border-t pt-5' : 'border-t pt-7'}
      style={{ borderColor: 'var(--border)' }}
    >
      <div className="flex items-center gap-2">
        <h2 className={compact ? 'text-[15px] font-semibold' : 'section-title'} style={{ color: 'var(--text)' }}>
          评论
        </h2>
        {displayCount > 0 && (
          <span
            className="tabular-nums text-[12px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            {displayCount}
          </span>
        )}
      </div>

      {!commentsEnabled ? (
        <div
          className={compact ? 'mt-3 rounded-[10px] border px-3.5 py-2.5 text-[12.5px]' : 'mt-4 rounded-[14px] border px-4 py-3 text-[13px]'}
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border)',
            color: 'var(--text-muted)',
          }}
        >
          评论功能已暂时关闭
        </div>
      ) : isLoggedIn ? (
        compact && !inputFocused && content.length === 0 && !replyTarget ? (
          <button
            type="button"
            onClick={() => {
              setMountTurnstile(true)
              setInputFocused(true)
            }}
            className="mt-3 flex h-10 w-full items-center rounded-full border px-4 text-left text-[13px] transition-colors hover:border-[var(--border-strong)]"
            style={{
              borderColor: 'var(--border)',
              backgroundColor: 'var(--surface)',
              color: 'var(--text-muted)',
            }}
          >
            添加评论...
          </button>
        ) : (
        <form onSubmit={handleSubmit} className={compact ? 'mt-3 space-y-2.5' : 'mt-4 space-y-3'}>
          {replyTarget && (
            <div
              className="flex items-center justify-between gap-2 rounded-[10px] border px-3.5 py-2 text-xs font-medium"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            >
              <span>正在回复 @{replyTarget.authorName}</span>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="取消回复"
                className="inline-flex items-center gap-0.5 hover:underline"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-3.5 w-3.5" />
                取消
              </button>
            </div>
          )}

          <Textarea
            autoFocus={compact && inputFocused}
            value={content}
            onFocus={() => {
              setMountTurnstile(true)
              setInputFocused(true)
            }}
            onChange={(e) => setContent(e.target.value)}
            rows={compact ? 3 : 3}
            maxLength={1000}
            className={compact ? 'min-h-[76px] rounded-[10px]' : 'rounded-[12px]'}
            placeholder={
              replyTarget
                ? `回复 @${replyTarget.authorName}...`
                : compact
                  ? '添加评论...'
                  : '写下你的想法，友善交流...'
            }
          />
          {mountTurnstile && (!compact || inputFocused || content.length > 0) && (
            <TurnstileWidget onToken={setTurnstileToken} resetSignal={resetSignal} />
          )}
          {error && <FormAlert tone="error">{error}</FormAlert>}
          {notice && <FormAlert tone="success">{notice}</FormAlert>}
          <div className="flex items-center justify-between gap-2">
            <span className="tabular-nums text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {!compact || content.length > 0 ? `${content.length} / 1000` : ''}
            </span>
            <div className="flex items-center gap-2">
              {compact && !submitting && (
                <button
                  type="button"
                  onClick={() => {
                    setContent('')
                    setReplyTarget(null)
                    setInputFocused(false)
                  }}
                  className="btn-ghost h-8 rounded-full px-3 text-[12px]"
                >
                  取消
                </button>
              )}
              <Button type="submit" variant="primary" size={compact ? 'sm' : 'md'} loading={submitting} className="rounded-full px-4">
                {!submitting && <Send className="h-3.5 w-3.5" />}
                <span>{submitting ? '发送中...' : replyTarget ? '发送回复' : '发布'}</span>
              </Button>
            </div>
          </div>
        </form>
        )
      ) : compact ? (
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="mt-3 flex h-10 w-full items-center justify-between rounded-full border px-4 text-[13px] transition-colors hover:border-[var(--border-strong)]"
          style={{
            borderColor: 'var(--border)',
            backgroundColor: 'var(--surface)',
            color: 'var(--text-muted)',
          }}
        >
          <span>添加评论...</span>
          <span className="text-[12px] font-medium" style={{ color: 'var(--text)' }}>
            登录
          </span>
        </button>
      ) : (
        <div
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border px-4 py-3.5"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border)',
          }}
        >
          <div className="flex items-center gap-2.5 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            <MessageSquare className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <span>登录后即可参与评论与互动</span>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="btn-outline h-8 rounded-full px-4 text-[12px] font-medium"
          >
            登录
          </button>
        </div>
      )}

      {authModalOpen && (
        <AuthPromptModal
          open={authModalOpen}
          reason="generic"
          onClose={() => setAuthModalOpen(false)}
        />
      )}

      {topLevel.length > 0 ? (
        <div className="mt-5 space-y-4">
          {topLevel.map((item) => {
            const replies = repliesByParent.get(item.id) || []
            return (
              <div
                key={item.id}
                className="space-y-3 border-t pt-4 first:border-t-0 first:pt-1"
                style={{ borderColor: 'var(--border)' }}
              >
                {renderCommentRow(item, false)}
                {replies.length > 0 && (
                  <div
                    className="ml-8 space-y-3 rounded-[12px] border p-3.5 sm:ml-12"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    {replies.map((reply) => renderCommentRow(reply, true))}
                  </div>
                )}
              </div>
            )
          })}

          {hasMore && (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="btn-outline h-9 rounded-full px-5 text-xs font-medium disabled:opacity-60"
              >
                {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{loadingMore ? '加载中...' : '加载更多评论'}</span>
              </button>
            </div>
          )}
        </div>
      ) : !compact && commentsEnabled ? (
        <div className="mt-5">
          <div
            className="flex flex-col items-center justify-center rounded-[14px] border border-dashed px-4 py-7 text-center"
            style={{ borderColor: 'var(--border)' }}
          >
            <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
              暂无评论，来写下第一条观感吧
            </p>
          </div>
        </div>
      ) : null}
    </section>
  )
}
