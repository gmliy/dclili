'use client'

import { Loader2, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

export function ClearHistoryButton({ variant = 'button' }: { variant?: 'button' | 'text' }) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleClearAll = async () => {
    if (clearing) return

    setClearing(true)
    setError(null)
    try {
      const res = await fetch('/site-api/account/history', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearAll: true }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setError(data.error || '清空失败，请稍后重试')
        return
      }
      setConfirming(false)
      router.refresh()
    } catch {
      setError('网络异常，清空失败')
    } finally {
      setClearing(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {error && (
        <span className="text-xs" style={{ color: 'var(--danger)' }}>
          {error}
        </span>
      )}
      {confirming ? (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={clearing}
            onClick={handleClearAll}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--danger)',
              borderColor: 'var(--danger)',
              color: '#ffffff',
            }}
          >
            {clearing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{clearing ? '清空中...' : '确认清空'}</span>
          </button>
          <button
            type="button"
            disabled={clearing}
            onClick={() => {
              setConfirming(false)
              setError(null)
            }}
            className="inline-flex min-h-8 items-center rounded-[6px] border px-2.5 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            取消
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={clearing}
          onClick={() => {
            setError(null)
            setConfirming(true)
          }}
          className={
            variant === 'text'
              ? 'inline-flex min-h-[44px] items-center gap-1 px-1 text-[12.5px] font-medium transition-opacity hover:opacity-75 disabled:opacity-50'
              : 'inline-flex min-h-8 items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50'
          }
          style={
            variant === 'text'
              ? { color: 'var(--text-secondary)' }
              : {
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-secondary)',
                }
          }
        >
          {variant !== 'text' && <Trash2 className="h-3.5 w-3.5" />}
          <span>清空足迹</span>
        </button>
      )}
    </div>
  )
}
