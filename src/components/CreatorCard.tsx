import { ArrowUpRight, Crown, Users } from 'lucide-react'
import Link from 'next/link'

import { getDisplayName, getMediaUrl, hasVipAccess } from '@/lib/payload'
import type { User } from '@/payload-types'

type CreatorCardProps = {
  creator: User
  variant?: 'row' | 'card'
  worksCount?: number
}

export function CreatorCard({ creator, variant = 'row', worksCount }: CreatorCardProps) {
  const name = getDisplayName(creator)
  const avatarUrl = getMediaUrl(creator.avatar, 'thumbnail')
  const isVip = hasVipAccess(creator)

  if (variant === 'card') {
    return (
      <Link
      prefetch={false}
        href={`/r/${creator.id}`}
        className="card-interactive group flex flex-col justify-between gap-4 p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={name}
                width={48}
                height={48}
                loading="lazy"
                decoding="async"
                className="h-12 w-12 shrink-0 rounded-full border object-cover"
                style={{ borderColor: 'var(--border)' }}
              />
            ) : (
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3
                  className="truncate text-[15px] font-semibold group-hover:underline"
                  style={{ color: 'var(--text)' }}
                >
                  {name}
                </h3>
                {isVip && (
                  <Crown
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--vip-text)' }}
                    aria-label="VIP 创作者"
                  />
                )}
              </div>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                {creator.role === 'admin' ? '官方编辑' : isVip ? '认证创作者' : '视觉创作者'}
              </p>
            </div>
          </div>
          <ArrowUpRight
            className="h-4 w-4 shrink-0 opacity-40 transition-[opacity,transform] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
            style={{ color: 'var(--text)' }}
          />
        </div>

        <p
          className="line-clamp-2 text-xs leading-relaxed"
          style={{ color: 'var(--text-secondary)' }}
        >
          {creator.bio || '专注高品质影像、人像写真与视觉内容创作。'}
        </p>

        <div
          className="tabular-nums flex items-center gap-3 border-t pt-3 text-xs"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          <span className="inline-flex items-center gap-1">
            <Users className="h-3.5 w-3.5" />
            {creator.followersCount ?? 0} 粉丝
          </span>
          {typeof worksCount === 'number' && worksCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{worksCount} 作品</span>
            </>
          )}
        </div>
      </Link>
    )
  }

  return (
    <Link
      prefetch={false}
      href={`/r/${creator.id}`}
      className="card-interactive group flex items-center justify-between gap-3 p-3"
    >
      <div className="flex min-w-0 items-center gap-3">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={name}
            width={40}
            height={40}
            loading="lazy"
            decoding="async"
            className="h-10 w-10 shrink-0 rounded-full border object-cover"
            style={{ borderColor: 'var(--border)' }}
          />
        ) : (
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className="truncate text-sm font-semibold group-hover:underline"
              style={{ color: 'var(--text)' }}
            >
              {name}
            </span>
            {isVip && (
              <Crown
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--vip-text)' }}
              />
            )}
          </div>
          <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
            {creator.bio || '视觉内容创作者'}
          </p>
        </div>
      </div>
      <span
        className="tabular-nums inline-flex shrink-0 items-center gap-1 text-xs"
        style={{ color: 'var(--text-muted)' }}
      >
        <Users className="h-3.5 w-3.5" />
        {creator.followersCount ?? 0}
      </span>
    </Link>
  )
}
