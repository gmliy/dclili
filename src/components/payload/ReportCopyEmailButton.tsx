'use client'

import { Check, Copy } from 'lucide-react'
import React, { useState } from 'react'

import { copyTextToClipboard } from '@/components/ui/CopyButton'

export function ReportCopyEmailButton({ email }: { email: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(email)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={`dc-report-card__copy-btn ${copied ? 'is-copied' : ''}`}
      data-report-copy-email="true"
      title={copied ? '已复制邮箱' : `复制邮箱 ${email}`}
      aria-label={copied ? '已复制邮箱' : `复制邮箱 ${email}`}
    >
      {copied ? <Check size={12} strokeWidth={2.2} /> : <Copy size={12} strokeWidth={2} />}
      <span>{copied ? '已复制' : '复制邮箱'}</span>
    </button>
  )
}
