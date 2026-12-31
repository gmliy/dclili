'use client'

import { UserCheck, UserPlus } from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useEffect, useState } from 'react'

const AuthPromptModal = dynamic(
  () => import('@/components/AuthPromptModal').then((m) => m.AuthPromptModal),
  { ssr: false },
)

type AuthorBarProps = {
  authorId: number
  authorName: string
  authorBio?: string | null
  avatarUrl?: string | null
  initialFollowersCount: number
  initialFollowing: boolean
  isSelf: boolean
  isLoggedIn: boolean
  actionOnly?: boolean
  variant?: 'card' | 'minimal' | 'sidebar'
}

export function AuthorBar({
  authorId,
  authorName,
  authorBio,
  avatarUrl,
  initialFollowersCount,
  initialFollowing,
  isSelf,
  isLoggedIn,
  actionOnly = false,
  variant = 'card',
}: AuthorBarProps) {
  const [loggedIn, setLoggedIn] = useState(isLoggedIn)
  const [following, setFollowing] = useState(initialFollowing)
  const [followersCount, setFollowersCount] = useState(initialFollowersCount)
  const [busy, setBusy] = useState(false)
  const [authModalOpen, setAuthModalOpen] = useState(false)

  useEffect(() => {
    setLoggedIn(isLoggedIn)
  }, [isLoggedIn])

  useEffect(() => {
    setFollowing(initialFollowing)
    setFollowersCount(initialFollowersCount)
    setAuthModalOpen(false)
    setBusy(false)
  }, [authorId, initialFollowing, initialFollowersCount])

  const performToggleFollow = async () => {
    if (busy || isSelf) return
    const prevFollowing = following
    const prevCount = followersCount
    const optimisticFollowing = !prevFollowing
    const optimisticCount = Math.max(0, prevCount + (optimisticFollowing ? 1 : -1))
    setFollowing(optimisticFollowing)
    setFollowersCount(optimisticCount)
    setBusy(true)
    try {
      const res = await fetch('/site-api/engage/follow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ authorId }),
      })
      if (res.status === 401) {
        setFollowing(prevFollowing)
        setFollowersCount(prevCount)
        setLoggedIn(false)
        setAuthModalOpen(true)
        return
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        following?: boolean
        followersCount?: number
      }
      if (res.ok && data.ok) {
        setFollowing(Boolean(data.following))
        if (typeof data.followersCount === 'number') setFollowersCount(data.followersCount)
      } else {
        setFollowing(prevFollowing)
        setFollowersCount(prevCount)
      }
    } catch {
      setFollowing(prevFollowing)
      setFollowersCount(prevCount)
    } finally {
      setBusy(false)
    }
  }

  const toggleFollow = () => {
    if (!loggedIn) {
      setAuthModalOpen(true)
      return
    }
    void performToggleFollow()
  }

  const authModal = authModalOpen ? (
    <AuthPromptModal
      open={authModalOpen}
      reason="follow"
      onClose={() => setAuthModalOpen(false)}
      onAuthenticated={async () => {
        setLoggedIn(true)
        await performToggleFollow()
      }}
    />
  ) : null

  if (actionOnly) {
    if (isSelf) return null
    return (
      <>
        <button
          type="button"
          onClick={toggleFollow}
          disabled={busy}
          className={
            following
              ? 'btn-outline h-9 rounded-full px-4 text-[13px]'
              : 'btn-primary h-9 rounded-full px-4 text-[13px]'
          }
        >
          {following ? <UserCheck className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
          <span>{following ? '已关注' : '关注'}</span>
        </button>
        {authModal}
      </>
    )
  }

  const isMinimal = variant === 'minimal'

  if (variant === 'sidebar') {
    return (
      <div
        data-testid="article-author-card"
        className="space-y-3.5 rounded-[14px] border p-4"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <Link prefetch={false} href={`/r/${authorId}`} className="group flex min-w-0 items-center gap-3">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={authorName}
                width={44}
                height={44}
                loading="lazy"
                decoding="async"
                className="h-11 w-11 shrink-0 rounded-full border object-cover transition-opacity group-hover:opacity-85"
                style={{ borderColor: 'var(--border)' }}
              />
            ) : (
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold"
                style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }}
              >
                {authorName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p
                className="truncate text-[14.5px] font-semibold leading-tight transition-opacity group-hover:opacity-75"
                style={{ color: 'var(--text)' }}
              >
                {authorName}
              </p>
              <p className="tabular-nums mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {followersCount} 粉丝
              </p>
            </div>
          </Link>

          {!isSelf && (
            <button
              type="button"
              onClick={toggleFollow}
              disabled={busy}
              className={
                following
                  ? 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:opacity-55'
                  : 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12px] font-medium text-[var(--accent-ink)] transition-opacity hover:opacity-88 disabled:opacity-55'
              }
            >
              {following ? <UserCheck className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
              <span>{following ? '已关注' : '关注'}</span>
            </button>
          )}
        </div>

        {authorBio ? (
          <p className="line-clamp-3 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {authorBio}
          </p>
        ) : null}
        {authModal}
      </div>
    )
  }

  return (
    <div
      className={
        isMinimal
          ? 'flex items-center justify-between gap-3 sm:justify-start sm:gap-4'
          : 'flex items-center justify-between gap-3 rounded-[14px] border px-3.5 py-3 transition-colors'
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
      <Link prefetch={false} href={`/r/${authorId}`} className="group flex min-w-0 items-center gap-2.5">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={authorName}
            width={isMinimal ? 36 : 40}
            height={isMinimal ? 36 : 40}
            loading="lazy"
            decoding="async"
            className={`${isMinimal ? 'h-9 w-9' : 'h-10 w-10'} shrink-0 rounded-full border object-cover transition-opacity group-hover:opacity-85`}
            style={{ borderColor: 'var(--border)' }}
          />
        ) : (
          <span
            className={`flex ${isMinimal ? 'h-9 w-9 text-[12px]' : 'h-10 w-10 text-[13px]'} shrink-0 items-center justify-center rounded-full font-semibold`}
            style={{ backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }}
          >
            {authorName.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <p
            className="truncate text-[13.5px] font-semibold leading-tight transition-opacity group-hover:opacity-75"
            style={{ color: 'var(--text)' }}
          >
            {authorName}
          </p>
          <p className="tabular-nums mt-0.5 truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
            {followersCount} 粉丝{!isMinimal && authorBio ? ` · ${authorBio}` : ''}
          </p>
        </div>
      </Link>

      {!isSelf && (
        <button
          type="button"
          onClick={toggleFollow}
          disabled={busy}
          className={
            following
              ? isMinimal
                ? 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--text)] hover:text-[var(--text)] disabled:opacity-55'
                : 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:opacity-55'
              : isMinimal
                ? 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12px] font-medium text-[var(--accent-ink)] transition-opacity hover:opacity-88 disabled:opacity-55'
                : 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--text)] hover:bg-[var(--surface-subtle)] disabled:opacity-55'
          }
        >
          {following ? <UserCheck className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
          <span>{following ? '已关注' : '关注'}</span>
        </button>
      )}
      {authModal}
    </div>
  )
}
