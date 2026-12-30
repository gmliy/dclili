'use client'

import { useField } from '@payloadcms/ui'
import { Check, Copy } from 'lucide-react'
import React, { useState } from 'react'

import { copyTextToClipboard } from '@/components/ui/CopyButton'

export function FieldCopyAction({ path }: { path: string }) {
  const { value } = useField<string>({ path })
  const [copied, setCopied] = useState(false)

  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return null

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(text)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    }
  }

  return (
    <div className="dc-field-copy-wrap">
      <button
        type="button"
        onClick={() => void handleCopy()}
        title={copied ? '已复制' : '一键复制当前字段值'}
        aria-label={copied ? '已复制' : '一键复制当前字段值'}
        className={`dc-inline-copy-btn ${copied ? 'is-copied' : ''}`}
      >
        {copied ? <Check size={12} strokeWidth={2.2} /> : <Copy size={12} strokeWidth={2} />}
        <span>{copied ? '已复制' : '一键复制'}</span>
      </button>
    </div>
  )
}
