'use client'

import { useListQuery } from '@payloadcms/ui'
import { Check, Copy } from 'lucide-react'
import React, { useMemo, useState } from 'react'

import { copyTextToClipboard } from '@/components/ui/CopyButton'

export function RedeemListActions() {
  const { data } = useListQuery()
  const [copiedCount, setCopiedCount] = useState<number | null>(null)

  const unusedCodes = useMemo(() => {
    const docs = Array.isArray(data?.docs) ? (data.docs as Array<{ code?: unknown; status?: unknown }>) : []
    return docs
      .filter((d) => d && d.status === 'unused' && typeof d.code === 'string' && d.code.trim().length > 0)
      .map((d) => String(d.code).trim())
  }, [data?.docs])

  const handleCopyPageUnused = async () => {
    if (unusedCodes.length === 0) return
    const ok = await copyTextToClipboard(unusedCodes.join('\n'))
    if (ok) {
      setCopiedCount(unusedCodes.length)
      window.setTimeout(() => setCopiedCount(null), 2000)
    }
  }

  return (
    <div className="dc-redeem-list-bar">
      <button
        type="button"
        disabled={unusedCodes.length === 0}
        onClick={() => void handleCopyPageUnused()}
        className={`dc-redeem-list-bar__btn ${copiedCount !== null ? 'is-copied' : ''}`}
      >
        {copiedCount !== null ? <Check size={14} strokeWidth={2.2} /> : <Copy size={14} strokeWidth={2} />}
        <span>
          {copiedCount !== null
            ? `已复制本页 ${copiedCount} 张未用卡密`
            : `复制本页未用卡密 (${unusedCodes.length})`}
        </span>
      </button>
    </div>
  )
}
