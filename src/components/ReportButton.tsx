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
}

export function ReportButton({ targetType, targetId, compact = false }: ReportButtonProps) {
  const [open, setOpen] = useState(false)
  const handleClose = useCallback(() => setOpen(false), [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          compact
            ? 'inline-flex h-7 items-center gap-1 rounded-[5px] px-1.5 text-[12px] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]'
            : 'inline-flex h-9 items-center gap-1.5 rounded-[6px] border px-3 text-[13px] font-medium transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]'
        }
        style={
          compact
            ? { color: 'var(--text-muted)' }
            : {
                backgroundColor: 'var(--surface-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text-muted)',
              }
        }
      >
        <Flag className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        <span>{compact ? '举报' : '反馈/举报'}</span>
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
