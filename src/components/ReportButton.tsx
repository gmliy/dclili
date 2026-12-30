'use client'

import { Flag } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useCallback, useState } from 'react'

import type { TargetCollection } from '@/payload-types'

const ReportDialog = dynamic(
  () => import('@/components/ReportDialog').then((m) => m.ReportDialog),
  { ssr: false },
)

type ReportButtonProps = {
  targetType: TargetCollection | 'comments'
  targetId: number
  compact?: boolean
  iconOnlyOnMobile?: boolean
  pill?: boolean
}

export function ReportButton({
  targetType,
  targetId,
  compact = false,
  iconOnlyOnMobile = false,
  pill = false,
}: ReportButtonProps) {
  const [open, setOpen] = useState(false)
  const handleClose = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="反馈或举报"
        title="反馈/举报"
        className={
          compact
            ? 'inline-flex h-7 items-center gap-1 rounded-[6px] px-1.5 text-[12px] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
            : pill
              ? 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[12.5px] font-medium transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] sm:h-8 sm:w-8'
              : iconOnlyOnMobile
                ? 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-[13px] font-medium transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
                : 'inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-medium transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
        }
        style={{ color: 'var(--text-muted)' }}
      >
        <Flag className={compact || pill ? 'h-3.5 w-3.5' : 'h-4 w-4 shrink-0'} />
        <span className={iconOnlyOnMobile || pill ? 'sr-only' : ''}>举报</span>
      </button>

      {open && (
        <ReportDialog
          targetType={targetType}
          targetId={targetId}
          onClose={handleClose}
        />
      )}
    </>
  )
}
