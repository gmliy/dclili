'use client'

import { X } from 'lucide-react'
import React, { useCallback, useState } from 'react'

import { AdminAnalyticsPanel } from '@/components/AdminAnalyticsPanel'

export function AnalyticsViewClient() {
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const handleMessage = useCallback((type: 'ok' | 'err', text: string) => {
    setBanner({ type, text })
  }, [])

  return (
    <div className="space-y-4">
      {banner ? (
        <div className={`dc-list-toolbar__notice ${banner.type === 'ok' ? 'is-ok' : 'is-err'}`}>
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="关闭提示"
            className="inline-flex h-6 w-6 items-center justify-center rounded border-0 bg-transparent text-current"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
      <AdminAnalyticsPanel onMessage={handleMessage} />
    </div>
  )
}
