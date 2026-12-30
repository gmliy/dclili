'use client'

import { ChevronDown, ChevronUp } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'

import type { DetailTagChip } from '@/lib/contentTags'

type VideoDescriptionBoxProps = {
  description?: string | null
  tags: DetailTagChip[]
}

export function VideoDescriptionBox({ description, tags }: VideoDescriptionBoxProps) {
  const trimmedDesc = description?.trim() || ''
  const [expanded, setExpanded] = useState(false)

  if (!trimmedDesc && tags.length === 0) return null

  const isLong = trimmedDesc.length > 72 || trimmedDesc.includes('\n')

  return (
    <div className="space-y-2.5 border-t pt-3.5" style={{ borderColor: 'var(--border)' }}>
      {trimmedDesc && (
        <div>
          <p
            className={`whitespace-pre-line text-[13.5px] leading-[1.65] ${
              !expanded && isLong ? 'line-clamp-2' : ''
            }`}
            style={{ color: 'var(--text-secondary)' }}
          >
            {trimmedDesc}
          </p>
          {isLong && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="mt-1 inline-flex items-center gap-0.5 text-[12px] font-medium transition-colors hover:text-[var(--text)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>{expanded ? '收起' : '展开全部'}</span>
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      )}

      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="视频标签">
          {tags.map((item) => (
            <Link
              prefetch={false}
              key={item.key}
              href={item.href}
              className="inline-flex h-7 items-center rounded-full border px-3 text-[12px] transition-colors hover:border-[var(--text)] hover:text-[var(--text)]"
              style={{
                borderColor: item.kind === 'category' ? 'var(--border-strong)' : 'var(--border)',
                color: item.kind === 'category' ? 'var(--text)' : 'var(--text-secondary)',
                fontWeight: item.kind === 'category' ? 500 : 400,
              }}
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
