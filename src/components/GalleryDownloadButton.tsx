'use client'

import { AlertCircle, Check, Download, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

type GalleryDownloadButtonProps = {
  galleryId: number
  totalImages: number
}

export function GalleryDownloadButton({
  galleryId,
  totalImages,
}: GalleryDownloadButtonProps) {
  const [status, setStatus] = useState<'idle' | 'checking' | 'started'>('idle')
  const [error, setError] = useState<string | null>(null)
  const resetTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (resetTimerRef.current) {
      window.clearTimeout(resetTimerRef.current)
      resetTimerRef.current = null
    }
    setStatus('idle')
    setError(null)
  }, [galleryId])

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current)
    }
  }, [])

  const handleDownload = async () => {
    if (status !== 'idle') return
    setStatus('checking')
    setError(null)

    try {
      const res = await fetch(`/site-api/galleries/${galleryId}/download?preflight=1`, {
        method: 'GET',
        cache: 'no-store',
      })

      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null
        setError(data?.error || '暂时无法打包下载，请稍后再试')
        setStatus('idle')
        return
      }

      setStatus('started')
      const link = document.createElement('a')
      link.href = `/site-api/galleries/${galleryId}/download`
      link.setAttribute('download', '')
      link.style.display = 'none'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)

      resetTimerRef.current = window.setTimeout(() => {
        setStatus('idle')
      }, 3000)
    } catch {
      setError('网络异常，请检查网络连接后重试')
      setStatus('idle')
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleDownload}
        disabled={status !== 'idle'}
        className="btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-[12px] px-4 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-70"
      >
        {status === 'checking' ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在校验并准备打包（{totalImages}P）...</span>
          </>
        ) : status === 'started' ? (
          <>
            <Check className="h-4 w-4" />
            <span>已开始流式打包下载，请留意下载列表</span>
          </>
        ) : (
          <>
            <Download className="h-4 w-4" />
            <span className="tabular-nums">打包下载全套原图 · {totalImages}P ZIP</span>
          </>
        )}
      </button>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[10px] border px-3.5 py-2.5 text-xs leading-relaxed"
          style={{
            backgroundColor: 'var(--danger-soft)',
            borderColor: 'var(--danger-border)',
            color: 'var(--danger)',
          }}
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  )
}
