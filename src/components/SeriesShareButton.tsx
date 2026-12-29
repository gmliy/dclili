'use client'

import { Share2 } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useCallback, useState } from 'react'

const ShareModal = dynamic(
  () => import('@/components/ShareModal').then((m) => m.ShareModal),
  { ssr: false },
)

type SeriesShareButtonProps = {
  seriesId: number
  title: string
  coverUrl?: string | null
  siteName?: string | null
  twitterHandle?: string | null
}

export function SeriesShareButton({
  seriesId,
  title,
  coverUrl,
  siteName,
  twitterHandle,
}: SeriesShareButtonProps) {
  const [open, setOpen] = useState(false)
  const handleClose = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-outline inline-flex min-h-10 items-center gap-1.5 px-3.5 text-xs font-medium sm:min-h-9"
      >
        <Share2 className="h-3.5 w-3.5" />
        <span>分享专题</span>
      </button>

      {open && (
        <ShareModal
          open={open}
          onClose={handleClose}
          targetType="series"
          targetId={seriesId}
          title={title}
          coverUrl={coverUrl}
          siteName={siteName}
          twitterHandle={twitterHandle}
        />
      )}
    </>
  )
}

export function CreatorShareButton({
  creatorId,
  creatorName,
  avatarUrl,
  siteName,
  twitterHandle,
}: {
  creatorId: number
  creatorName: string
  avatarUrl?: string | null
  siteName?: string | null
  twitterHandle?: string | null
}) {
  const [open, setOpen] = useState(false)
  const handleClose = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-outline inline-flex min-h-10 items-center gap-1.5 px-3.5 text-xs font-medium sm:min-h-9"
      >
        <Share2 className="h-3.5 w-3.5" />
        <span>分享主页</span>
      </button>

      {open && (
        <ShareModal
          open={open}
          onClose={handleClose}
          targetType="creator"
          targetId={creatorId}
          title={`${creatorName} 的创作者主页`}
          coverUrl={avatarUrl}
          authorName={creatorName}
          siteName={siteName}
          twitterHandle={twitterHandle}
        />
      )}
    </>
  )
}

export function SiteShareButton({
  title,
  coverUrl,
  siteName,
  twitterHandle,
}: {
  title: string
  coverUrl?: string | null
  siteName?: string | null
  twitterHandle?: string | null
}) {
  const [open, setOpen] = useState(false)
  const handleClose = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-outline inline-flex min-h-9 shrink-0 items-center gap-1.5 px-3 text-xs font-medium"
        aria-label="分享本站首页"
      >
        <Share2 className="h-3.5 w-3.5" />
        <span>分享本站</span>
      </button>

      {open && (
        <ShareModal
          open={open}
          onClose={handleClose}
          targetType="site"
          targetId={0}
          title={title}
          coverUrl={coverUrl}
          siteName={siteName}
          twitterHandle={twitterHandle}
        />
      )}
    </>
  )
}
