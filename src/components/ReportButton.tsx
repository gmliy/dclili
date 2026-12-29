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
}

export function ReportButton({ targetType, targetId, compact = false, iconOnlyOnMobile = false }: ReportButtonProps) {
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
            ? 'inline-flex h-7 items-center gap-1 rounded-[5px] px-1.5 text-[12px] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
            : iconOnlyOnMobile
              ? 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface-subtle)] text-[13px] font-medium transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)] sm:w-auto sm:gap-1.5 sm:px-3'
              : 'inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3 text-[13px] font-medium transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]'
        }
        style={{ color: 'var(--text-muted)' }}
      >
        <Flag className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4 shrink-0'} />
        <span className={iconOnlyOnMobile ? 'hidden sm:inline' : ''}>{compact ? '举报' : '举报'}</span>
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
