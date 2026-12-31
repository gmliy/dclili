'use client'

import { Check, Clock } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import type { TargetCollection } from '@/payload-types'

export function WatchLaterButton({
  targetType,
  targetId,
  className = '',
}: {
  targetType: TargetCollection
  targetId: number
  className?: string
}) {
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const flashFeedback = (text: string) => {
    setFeedback(text)
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setFeedback(null), 1500)
  }

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    const prevSaved = saved
    const optimisticSaved = !prevSaved
    setSaved(optimisticSaved)
    flashFeedback(optimisticSaved ? '已加入' : '已移出')
    setBusy(true)
    try {
      const res = await fetch('/site-api/engage/bookmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType,
          targetId,
          folder: '稍后再看',
          mode: 'watch_later',
        }),
      })
      if (res.status === 401) {
        setSaved(prevSaved)
        const current = `${window.location.pathname}${window.location.search}`
        window.location.href = `/login?redirect=${encodeURIComponent(current || '/')}`
        return
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        bookmarked?: boolean
      }
      if (res.ok && data.ok) {
        setSaved(Boolean(data.bookmarked))
      } else {
        setSaved(prevSaved)
        flashFeedback('失败')
      }
    } catch {
      setSaved(prevSaved)
      flashFeedback('失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      aria-label={saved ? '已加入稍后再看，点击移出' : '加入稍后再看'}
      title={saved ? '已加入「稍后再看」（点击移出）' : '加入「稍后再看」'}
      className={`inline-flex h-9 min-w-9 sm:h-8 sm:min-w-8 items-center justify-center gap-1 rounded-[6px] bg-black/68 px-1.5 text-white backdrop-blur-[2px] transition-colors hover:bg-black/85 disabled:opacity-50 ${className}`}
    >
      {saved ? <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--success)' }} /> : <Clock className="h-3.5 w-3.5 shrink-0" />}
      {feedback && <span className="text-[11px] font-medium whitespace-nowrap">{feedback}</span>}
    </button>
  )
}
