'use client'

import { useFormFields } from '@payloadcms/ui'
import Link from 'next/link'
import React from 'react'

const TARGET_META: Record<string, { label: string; collection: string }> = {
  videos: { label: '视频', collection: 'videos' },
  galleries: { label: '图集', collection: 'galleries' },
  articles: { label: '文章', collection: 'articles' },
  comments: { label: '评论', collection: 'comments' },
}

export function ReportTargetLink() {
  const targetType = useFormFields(([fields]) => fields.targetType?.value as string | undefined)
  const targetId = useFormFields(([fields]) => fields.targetId?.value as number | string | undefined)

  const idNum = Number(targetId)
  const meta = targetType ? TARGET_META[targetType] : undefined

  if (!meta || !Number.isInteger(idNum) || idNum <= 0) {
    return null
  }

  const href = `/admin/collections/${meta.collection}/${idNum}`

  return (
    <div className="dc-report-target-link">
      <Link href={href} prefetch={false} target="_blank" rel="noopener noreferrer" className="dc-report-target-link__btn">
        <span>一键跳转目标{meta.label}（#{idNum}）</span>
        <span aria-hidden="true">↗</span>
      </Link>
    </div>
  )
}
