'use client'

import { Check, Copy, Loader2 } from 'lucide-react'
import React, { useState } from 'react'

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

export type CopyButtonProps = {
  text?: string
  getText?: () => Promise<string | null | undefined>
  label?: string
  copiedLabel?: string
  iconOnly?: boolean
  size?: 'xs' | 'sm' | 'md'
  title?: string
  ariaLabel?: string
  disabled?: boolean
  stopPropagation?: boolean
  className?: string
  onCopied?: (copiedText: string) => void
  onError?: (errMsg: string) => void
}

export function CopyButton({
  text,
  getText,
  label = '复制',
  copiedLabel = '已复制',
  iconOnly = false,
  size = 'sm',
  title,
  ariaLabel,
  disabled = false,
  stopPropagation = false,
  className = '',
  onCopied,
  onError,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(false)

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) {
      e.preventDefault()
      e.stopPropagation()
    }
    if (disabled || loading) return
    setLoading(true)
    try {
      const value = getText ? await getText() : text
      if (!value) {
        onError?.('暂无可复制的内容')
        return
      }
      const ok = await copyTextToClipboard(value)
      if (!ok) {
        onError?.('剪贴板不可用，请手动复制')
        return
      }
      setCopied(true)
      onCopied?.(value)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      onError?.('复制失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }

  const sizeClass =
    size === 'xs'
      ? iconOnly
        ? 'h-7 w-7 rounded-[5px]'
        : 'min-h-7 rounded-[5px] px-2 text-[11px]'
      : size === 'md'
        ? iconOnly
          ? 'h-10 w-10 rounded-[6px]'
          : 'min-h-10 rounded-[6px] px-3 text-xs'
        : iconOnly
          ? 'h-8 w-8 rounded-[5px]'
          : 'min-h-8 rounded-[5px] px-2.5 text-[11.5px]'

  const iconClass = size === 'xs' ? 'h-3 w-3' : 'h-3.5 w-3.5'

  return (
    <button
      type="button"
      disabled={disabled || loading}
      onClick={(e) => void handleClick(e)}
      title={copied ? copiedLabel : title || label}
      aria-label={ariaLabel || (copied ? copiedLabel : title || label)}
      className={`touch-manipulation inline-flex shrink-0 items-center justify-center gap-1 border font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-45 ${sizeClass} ${className}`}
      style={
        copied
          ? {
              backgroundColor: 'var(--success-soft)',
              borderColor: 'var(--success-border, var(--success))',
              color: 'var(--success)',
            }
          : {
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--text-secondary)',
            }
      }
    >
      {loading ? (
        <Loader2 className={`${iconClass} animate-spin`} />
      ) : copied ? (
        <Check className={iconClass} />
      ) : (
        <Copy className={iconClass} />
      )}
      {!iconOnly && <span>{copied ? copiedLabel : label}</span>}
    </button>
  )
}
