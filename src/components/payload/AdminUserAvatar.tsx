'use client'

import { useAuth } from '@payloadcms/ui'
import React, { useEffect, useState } from 'react'

type MediaLike = {
  id?: number | string | null
  url?: string | null
  thumbnailURL?: string | null
  sizes?: {
    thumbnail?: {
      url?: string | null
    } | null
  } | null
}

type AuthUserWithAvatar = {
  id?: number | string | null
  email?: string | null
  nickname?: string | null
  avatar?: number | string | MediaLike | null
}

const avatarUrlCache = new Map<number, string | null>()
const avatarInflight = new Map<number, Promise<string | null>>()

function normalizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('/') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed
  }
  return null
}

function extractAvatarUrl(avatar: unknown): string | null {
  if (!avatar) return null
  if (typeof avatar === 'string') {
    return normalizeAvatarUrl(avatar)
  }
  if (typeof avatar === 'object') {
    const media = avatar as MediaLike
    return (
      normalizeAvatarUrl(media.sizes?.thumbnail?.url) ||
      normalizeAvatarUrl(media.thumbnailURL) ||
      normalizeAvatarUrl(media.url)
    )
  }
  return null
}

function extractAvatarMediaId(avatar: unknown): number | null {
  if (typeof avatar === 'number' && Number.isInteger(avatar) && avatar > 0) {
    return avatar
  }
  if (typeof avatar === 'string' && /^\d+$/.test(avatar.trim())) {
    const parsed = Number(avatar.trim())
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null
  }
  if (avatar && typeof avatar === 'object' && 'id' in avatar) {
    const parsed = Number((avatar as MediaLike).id)
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null
  }
  return null
}

async function fetchAvatarMediaUrl(mediaId: number): Promise<string | null> {
  if (avatarUrlCache.has(mediaId)) {
    return avatarUrlCache.get(mediaId) ?? null
  }
  const existing = avatarInflight.get(mediaId)
  if (existing) return existing

  const promise = fetch(`/api/media/${mediaId}?depth=0`, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return null
      const doc = (await res.json().catch(() => null)) as MediaLike | null
      return extractAvatarUrl(doc)
    })
    .catch(() => null)
    .then((url) => {
      avatarUrlCache.set(mediaId, url)
      avatarInflight.delete(mediaId)
      return url
    })

  avatarInflight.set(mediaId, promise)
  return promise
}

function FallbackAvatarIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="dc-admin-user-avatar__fallback"
    >
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5.5 19.25a6.5 6.5 0 0 1 13 0" />
    </svg>
  )
}

export function AdminUserAvatar() {
  const { user } = useAuth<AuthUserWithAvatar>()
  const rawAvatar = user?.avatar ?? null
  const directUrl = extractAvatarUrl(rawAvatar)
  const mediaId = directUrl ? null : extractAvatarMediaId(rawAvatar)

  const [fetched, setFetched] = useState<{ mediaId: number; url: string | null } | null>(() => {
    if (mediaId !== null && avatarUrlCache.has(mediaId)) {
      return { mediaId, url: avatarUrlCache.get(mediaId) ?? null }
    }
    return null
  })
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  useEffect(() => {
    if (mediaId === null) return
    if (avatarUrlCache.has(mediaId)) {
      const cached = avatarUrlCache.get(mediaId) ?? null
      setFetched({ mediaId, url: cached })
      return
    }
    let cancelled = false
    void fetchAvatarMediaUrl(mediaId).then((url) => {
      if (!cancelled) {
        setFetched({ mediaId, url })
      }
    })
    return () => {
      cancelled = true
    }
  }, [mediaId])

  const resolvedUrl =
    directUrl || (mediaId !== null && fetched?.mediaId === mediaId ? fetched.url : null)

  const altLabel =
    (typeof user?.nickname === 'string' && user.nickname.trim()) ||
    (typeof user?.email === 'string' && user.email.trim()) ||
    '管理员头像'

  if (resolvedUrl && failedUrl !== resolvedUrl) {
    return (
      <span className="dc-admin-user-avatar dc-admin-user-avatar--image" data-admin-user-avatar="img">
        <img
          src={resolvedUrl}
          alt={altLabel}
          className="dc-admin-user-avatar__img"
          width={24}
          height={24}
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(resolvedUrl)}
        />
      </span>
    )
  }

  return (
    <span
      className="dc-admin-user-avatar dc-admin-user-avatar--fallback"
      data-admin-user-avatar="fallback"
      aria-hidden="true"
    >
      <FallbackAvatarIcon />
    </span>
  )
}
