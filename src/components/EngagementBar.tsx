'use client'

import { Bookmark, Heart, Share2 } from 'lucide-react'
import dynamic from 'next/dynamic'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

import { ReportButton } from '@/components/ReportButton'

const ShareModal = dynamic(
  () => import('@/components/ShareModal').then((m) => m.ShareModal),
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
  shareCoverUrl?: string | null
  shareAuthorName?: string | null
  shareSiteName?: string | null
  shareTwitterHandle?: string | null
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
  shareCoverUrl,
  shareAuthorName,
  shareSiteName,
  shareTwitterHandle,
}: EngagementBarProps) {
  const router = useRouter()
  const pathname = usePathname()

  const [liked, setLiked] = useState(initialLiked)
  const [likeCount, setLikeCount] = useState(initialLikeCount)
  const [bookmarked, setBookmarked] = useState(initialBookmarked)
  const [bookmarkCount, setBookmarkCount] = useState(initialBookmarkCount)
  const [shareOpen, setShareOpen] = useState(false)
  const [busy, setBusy] = useState<'like' | 'bookmark' | null>(null)
  const [popTarget, setPopTarget] = useState<'like' | 'bookmark' | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | null>(null)
  const popTimer = useRef<number | null>(null)

  useEffect(() => {
    setLiked(initialLiked)
    setLikeCount(initialLikeCount)
    setBookmarked(initialBookmarked)
    setBookmarkCount(initialBookmarkCount)
    setShareOpen(false)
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

  const redirectToLogin = () => {
    router.push(`/login?redirect=${encodeURIComponent(pathname || '/')}`)
  }

  const toggleLike = async () => {
    if (!isLoggedIn) {
      redirectToLogin()
      return
    }
    if (busy) return
    setBusy('like')
    try {
      const res = await fetch('/site-api/engage/like', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetId }),
      })
      if (res.status === 401) {
        redirectToLogin()
        return
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        liked?: boolean
        likeCount?: number
        error?: string
      }
      if (res.ok && data.ok) {
        const nextLiked = Boolean(data.liked)
        setLiked(nextLiked)
        if (typeof data.likeCount === 'number') setLikeCount(data.likeCount)
        if (nextLiked) {
          triggerPop('like')
        }
      } else {
        showToast(data.error || '操作失败，请稍后重试')
      }
    } catch {
      showToast('网络异常，请稍后重试')
    } finally {
      setBusy(null)
    }
  }

  const toggleBookmark = async () => {
    if (!isLoggedIn) {
      redirectToLogin()
      return
    }
    if (busy) return
    setBusy('bookmark')
    try {
      const res = await fetch('/site-api/engage/bookmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetId }),
      })
      if (res.status === 401) {
        redirectToLogin()
        return
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        bookmarked?: boolean
        bookmarkCount?: number
        error?: string
      }
      if (res.ok && data.ok) {
        const nextBookmarked = Boolean(data.bookmarked)
        setBookmarked(nextBookmarked)
        if (typeof data.bookmarkCount === 'number') setBookmarkCount(data.bookmarkCount)
        if (nextBookmarked) {
          triggerPop('bookmark')
          showToast('已加入个人收藏')
        } else {
          showToast('已取消收藏')
        }
      } else {
        showToast(data.error || '操作失败，请稍后重试')
      }
    } catch {
      showToast('网络异常，请稍后重试')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="relative flex items-center gap-1.5">
      <button
        type="button"
        onClick={toggleLike}
        disabled={busy === 'like'}
        aria-pressed={liked}
        className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors disabled:opacity-60 sm:flex-initial sm:px-3.5 ${
          liked
            ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
            : 'bg-[var(--surface-subtle)] text-[var(--text)] hover:bg-[var(--surface-hover)]'
        }`}
      >
        <Heart
          className={`h-4 w-4 shrink-0 ${liked ? 'fill-current' : ''} ${popTarget === 'like' ? 'animate-pop' : ''}`}
        />
        <span>{liked ? '已赞' : '点赞'}</span>
        {likeCount > 0 && <span className="tabular-nums text-[12px] opacity-75">{likeCount}</span>}
      </button>

      <button
        type="button"
        onClick={toggleBookmark}
        disabled={busy === 'bookmark'}
        aria-pressed={bookmarked}
        className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors disabled:opacity-60 sm:flex-initial sm:px-3.5 ${
          bookmarked
            ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
            : 'bg-[var(--surface-subtle)] text-[var(--text)] hover:bg-[var(--surface-hover)]'
        }`}
      >
        <Bookmark
          className={`h-4 w-4 shrink-0 ${bookmarked ? 'fill-current' : ''} ${popTarget === 'bookmark' ? 'animate-pop' : ''}`}
        />
        <span>{bookmarked ? '已藏' : '收藏'}</span>
        {bookmarkCount > 0 && <span className="tabular-nums text-[12px] opacity-75">{bookmarkCount}</span>}
      </button>

      <button
        type="button"
        onClick={() => setShareOpen(true)}
        className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-hover)] sm:flex-initial sm:px-3.5"
      >
        <Share2 className="h-4 w-4 shrink-0" />
        <span>分享</span>
      </button>

      {shareOpen && (
        <ShareModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          targetType={targetType}
          targetId={targetId}
          title={shareTitle}
          coverUrl={shareCoverUrl}
          authorName={shareAuthorName}
          siteName={shareSiteName}
          twitterHandle={shareTwitterHandle}
        />
      )}

      <ReportButton targetType={targetType} targetId={targetId} iconOnlyOnMobile />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-50 -translate-x-1/2 rounded-[6px] px-4 py-2 text-xs font-medium shadow-md md:bottom-6"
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
