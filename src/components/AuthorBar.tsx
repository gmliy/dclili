'use client'

import { UserCheck, UserPlus } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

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
}: AuthorBarProps) {
  const router = useRouter()
  const pathname = usePathname()

  const [following, setFollowing] = useState(initialFollowing)
  const [followersCount, setFollowersCount] = useState(initialFollowersCount)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setFollowing(initialFollowing)
    setFollowersCount(initialFollowersCount)
    setBusy(false)
  }, [authorId, initialFollowing, initialFollowersCount])

  const toggleFollow = async () => {
    if (!isLoggedIn) {
      router.push(`/login?redirect=${encodeURIComponent(pathname || '/')}`)
      return
    }
    if (busy || isSelf) return
    setBusy(true)
    try {
      const res = await fetch('/site-api/engage/follow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ authorId }),
      })
      if (res.status === 401) {
        router.push(`/login?redirect=${encodeURIComponent(pathname || '/')}`)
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
      }
    } catch {
      // 网络异常时恢复按钮状态供用户重试
    } finally {
      setBusy(false)
    }
  }

  if (actionOnly) {
    if (isSelf) return null
    return (
      <button
        type="button"
        onClick={toggleFollow}
        disabled={busy}
        className={following ? 'btn-outline h-9 px-4 text-[13px]' : 'btn-primary h-9 px-4 text-[13px]'}
      >
        {following ? <UserCheck className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
        <span>{following ? '已关注' : '关注'}</span>
      </button>
    )
  }

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border p-4"
      style={{
        backgroundColor: 'var(--surface-subtle)',
        borderColor: 'var(--border)',
      }}
    >
      <Link prefetch={false} href={`/r/${authorId}`} className="flex min-w-0 items-center gap-3">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={authorName}
            width={44}
            height={44}
            loading="lazy"
            decoding="async"
            className="h-11 w-11 shrink-0 rounded-full border object-cover"
            style={{ borderColor: 'var(--border)' }}
          />
        ) : (
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {authorName.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
            {authorName}
          </p>
          <p className="tabular-nums truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
            {followersCount} 粉丝{authorBio ? ` · ${authorBio}` : ''}
          </p>
        </div>
      </Link>

      {!isSelf && (
        <button
          type="button"
          onClick={toggleFollow}
          disabled={busy}
          className={following ? 'btn-outline h-9 px-3.5 text-[13px]' : 'btn-primary h-9 px-3.5 text-[13px]'}
        >
          {following ? <UserCheck className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
          <span>{following ? '已关注' : '关注创作者'}</span>
        </button>
      )}
    </div>
  )
}
