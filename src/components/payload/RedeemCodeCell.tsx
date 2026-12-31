'use client'

import { Check, Copy } from 'lucide-react'
import Link from 'next/link'
import React, { useState } from 'react'

import { copyTextToClipboard } from '@/components/ui/CopyButton'

type RedeemCodeCellProps = {
  cellData?: unknown
  rowData?: { id?: number | string }
  linkURL?: string
}

export function RedeemCodeCell({ cellData, rowData, linkURL }: RedeemCodeCellProps) {
  const [copied, setCopied] = useState(false)
  const code = typeof cellData === 'string' ? cellData.trim() : ''

  if (!code) {
    return <span className="dc-cell-muted">-</span>
  }

  const href = linkURL || (rowData?.id ? `/admin/collections/redeem-codes/${rowData.id}` : '')

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const ok = await copyTextToClipboard(code)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    }
  }

  return (
    <div className="dc-redeem-code-cell whitespace-nowrap">
      {href ? (
        <Link href={href} prefetch={false} className="dc-redeem-code-cell__link whitespace-nowrap font-mono text-xs">
          <code className="whitespace-nowrap font-mono text-xs">{code}</code>
        </Link>
      ) : (
        <code className="dc-redeem-code-cell__code whitespace-nowrap font-mono text-xs">{code}</code>
      )}
      <button
        type="button"
        onClick={(e) => void handleCopy(e)}
        onMouseDown={(e) => e.stopPropagation()}
        title={copied ? '已复制' : `复制兑换码 ${code}`}
        aria-label={copied ? '已复制' : `复制兑换码 ${code}`}
        className={`dc-inline-copy-btn dc-inline-copy-btn--icon ${copied ? 'is-copied' : ''}`}
      >
        {copied ? <Check size={12} strokeWidth={2.2} /> : <Copy size={12} strokeWidth={2} />}
      </button>
    </div>
  )
}
