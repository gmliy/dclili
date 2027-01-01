'use client'

import { Bookmark, Heart, Share2 } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'

import type { AuthPromptReason } from '@/components/AuthPromptModal'
import { ReportButton } from '@/components/ReportButton'
import { ShareModal } from '@/components/ShareModal'

const AuthPromptModal = dynamic(
  () => import('@/components/AuthPromptModal').then((m) => m.AuthPromptModal),
  { ssr: false },
)
import type { TargetCollection } from '@/payload-types'

type EngagementBarProps = {
  targetType: TargetCollection
  targetId: number
  initialLiked: boolean
  initialBookmarked: boolean
  initialLikeCount: number
  initialBookmarkCount: number
  isLoggedIn: boolean
  shareTitle?: string
  shareSubtitle?: string | null
  shareCoverUrl?: string | null
  shareAuthorName?: string | null
  shareSiteName?: string | null
  shareTwitterHandle?: string | null
  variant?: 'card' | 'minimal'
}

export function EngagementBar({
  targetType,
  targetId,
  initialLiked,
  initialBookmarked,
  initialLikeCount,
  initialBookmarkCount,
  isLoggedIn,
  shareTitle,
  shareSubtitle,
  shareCoverUrl,
  shareAuthorName,
  shareSiteName,
  shareTwitterHandle,
  variant = 'card',
}: EngagementBarProps) {
  const [loggedIn, setLoggedIn] = useState(isLoggedIn)
  const [liked, setLiked] = useState(initialLiked)
  const [likeCount, setLikeCount] = useState(initialLikeCount)
  const [bookmarked, setBookmarked] = useState(initialBookmarked)
  const [bookmarkCount, setBookmarkCount] = useState(initialBookmarkCount)
  const [shareOpen, setShareOpen] = useState(false)
  const [authPrompt, setAuthPrompt] = useState<AuthPromptReason | null>(null)
  const [busy, setBusy] = useState<'like' | 'bookmark' | null>(null)
  const [popTarget, setPopTarget] = useState<'like' | 'bookmark' | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | null>(null)
  const popTimer = useRef<number | null>(null)

  useEffect(() => {
    setLoggedIn(isLoggedIn)
  }, [isLoggedIn])

  useEffect(() => {
    setLiked(initialLiked)
    setLikeCount(initialLikeCount)
    setBookmarked(initialBookmarked)
    setBookmarkCount(initialBookmarkCount)
    setShareOpen(false)
    setAuthPrompt(null)
    setBusy(null)
  }, [targetType, targetId, initialLiked, initialLikeCount, initialBookmarked, initialBookmarkCount])

  const showToast = (msg: string) => {
    setToast(msg)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2200)
  }

  const triggerPop = (target: 'like' | 'bookmark') => {
    setPopTarget(target)
    if (popTimer.current) window.clearTimeout(popTimer.current)
    popTimer.current = window.setTimeout(() => setPopTarget(null), 260)
  }

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
      if (popTimer.current) window.clearTimeout(popTimer.current)
    }
  }, [])

  const performToggleLike = async () => {
    if (busy) return
    const prevLiked = liked
    const prevCount = likeCount
    const optimisticLiked = !prevLiked
    const optimisticCount = Math.max(0, prevCount + (optimisticLiked ? 1 : -1))
    setLiked(optimisticLiked)
    setLikeCount(optimisticCount)
    if (optimisticLiked) triggerPop('like')
    setBusy('like')
    try {
      const res = await fetch('/site-api/engage/like', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetId }),
      })
      if (res.status === 401) {
        setLiked(prevLiked)
        setLikeCount(prevCount)
        setLoggedIn(false)
        setAuthPrompt('like')
        return
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        liked?: boolean
        likeCount?: number
        error?: string
      }
      if (res.ok && data.ok) {
        setLiked(Boolean(data.liked))
        if (typeof data.likeCount === 'number') setLikeCount(data.likeCount)
      } else {
        setLiked(prevLiked)
        setLikeCount(prevCount)
        showToast(data.error || '操作失败，请稍后重试')
      }
    } catch {
      setLiked(prevLiked)
      setLikeCount(prevCount)
      showToast('网络异常，请稍后重试')
    } finally {
      setBusy(null)
    }
  }

  const performToggleBookmark = async () => {
    if (busy) return
    const prevBookmarked = bookmarked
    const prevCount = bookmarkCount
    const optimisticBookmarked = !prevBookmarked
    const optimisticCount = Math.max(0, prevCount + (optimisticBookmarked ? 1 : -1))
    setBookmarked(optimisticBookmarked)
    setBookmarkCount(optimisticCount)
    if (optimisticBookmarked) {
      triggerPop('bookmark')
      showToast('已加入个人收藏')
    } else {
      showToast('已取消收藏')
    }
    setBusy('bookmark')
    try {
      const res = await fetch('/site-api/engage/bookmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetId }),
      })
      if (res.status === 401) {
        setBookmarked(prevBookmarked)
        setBookmarkCount(prevCount)
        setLoggedIn(false)
        setAuthPrompt('bookmark')
        return
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        bookmarked?: boolean
        bookmarkCount?: number
        error?: string
      }
      if (res.ok && data.ok) {
        setBookmarked(Boolean(data.bookmarked))
        if (typeof data.bookmarkCount === 'number') setBookmarkCount(data.bookmarkCount)
      } else {
        setBookmarked(prevBookmarked)
        setBookmarkCount(prevCount)
        showToast(data.error || '操作失败，请稍后重试')
      }
    } catch {
      setBookmarked(prevBookmarked)
      setBookmarkCount(prevCount)
      showToast('网络异常，请稍后重试')
    } finally {
      setBusy(null)
    }
  }

  const toggleLike = () => {
    if (!loggedIn) {
      setAuthPrompt('like')
      return
    }
    void performToggleLike()
  }

  const toggleBookmark = () => {
    if (!loggedIn) {
      setAuthPrompt('bookmark')
      return
    }
    void performToggleBookmark()
  }

  const isMinimal = variant === 'minimal'

  return (
    <div
      className={
        isMinimal
          ? 'relative flex w-full items-center gap-2 sm:w-auto'
          : 'relative flex items-center gap-0.5 rounded-[14px] border p-1'
      }
      style={
        isMinimal
          ? undefined
          : {
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }
      }
    >
      <button
        type="button"
        onClick={toggleLike}
        disabled={busy === 'like'}
        aria-pressed={liked}
        className={
          isMinimal
            ? `inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors disabled:opacity-60 sm:h-8 sm:flex-initial ${
                liked
                  ? 'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
              }`
            : `inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[13px] font-medium transition-colors disabled:opacity-60 ${
                liked
                  ? 'bg-[var(--surface-subtle)] text-[var(--text)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
              }`
        }
      >
        <Heart
          className={`h-3.5 w-3.5 shrink-0 transition-colors ${liked ? 'fill-current text-[var(--danger)]' : ''} ${popTarget === 'like' ? 'animate-pop' : ''}`}
        />
        <span>{liked ? '已赞' : '点赞'}</span>
        {likeCount > 0 && <span className="tabular-nums text-[12px] opacity-75">{likeCount}</span>}
      </button>

      {!isMinimal && <span className="h-4 w-px shrink-0" style={{ backgroundColor: 'var(--border)' }} aria-hidden="true" />}

      <button
        type="button"
        onClick={toggleBookmark}
        disabled={busy === 'bookmark'}
        aria-pressed={bookmarked}
        className={
          isMinimal
            ? `inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors disabled:opacity-60 sm:h-8 sm:flex-initial ${
                bookmarked
                  ? 'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
              }`
            : `inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[13px] font-medium transition-colors disabled:opacity-60 ${
                bookmarked
                  ? 'bg-[var(--surface-subtle)] text-[var(--text)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
              }`
        }
      >
        <Bookmark
          className={`h-3.5 w-3.5 shrink-0 transition-colors ${bookmarked ? 'fill-current text-[var(--text)]' : ''} ${popTarget === 'bookmark' ? 'animate-pop' : ''}`}
        />
        <span>{bookmarked ? '已藏' : '收藏'}</span>
        {bookmarkCount > 0 && <span className="tabular-nums text-[12px] opacity-75">{bookmarkCount}</span>}
      </button>

      {!isMinimal && <span className="h-4 w-px shrink-0" style={{ backgroundColor: 'var(--border)' }} aria-hidden="true" />}

      <button
        type="button"
        data-share-trigger="true"
        onClick={() => setShareOpen(true)}
        className={
          isMinimal
            ? 'inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] sm:h-8 sm:flex-initial'
            : 'inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
        }
      >
        <Share2 className="h-3.5 w-3.5 shrink-0" />
        <span>分享</span>
      </button>

      {!isMinimal && <span className="h-4 w-px shrink-0" style={{ backgroundColor: 'var(--border)' }} aria-hidden="true" />}

      <ReportButton targetType={targetType} targetId={targetId} iconOnlyOnMobile pill={isMinimal} />

      {shareOpen && (
        <ShareModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          targetType={targetType}
          targetId={targetId}
          title={shareTitle}
          subtitle={shareSubtitle}
          coverUrl={shareCoverUrl}
          authorName={shareAuthorName}
          siteName={shareSiteName}
          twitterHandle={shareTwitterHandle}
        />
      )}

      {authPrompt && (
        <AuthPromptModal
          open={Boolean(authPrompt)}
          reason={authPrompt}
          onClose={() => setAuthPrompt(null)}
          onAuthenticated={async () => {
            const pendingAction = authPrompt
            setLoggedIn(true)
            if (pendingAction === 'like') {
              await performToggleLike()
            } else if (pendingAction === 'bookmark') {
              await performToggleBookmark()
            }
          }}
        />
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium shadow-md md:bottom-6"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-ink)',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  )
}
