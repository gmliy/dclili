'use client'

import { useListDrawerContext } from '@payloadcms/ui'
import Link from 'next/link'
import type { CollectionSlug } from 'payload'
import React from 'react'

type MediaCellActionProps = {
  ariaLabel: string
  children: React.ReactNode
  className: string
  collectionSlug?: string
  docId?: number | string | null
  rowData?: Record<string, unknown> | null
  title?: string
}

export function MediaCellAction({
  ariaLabel,
  children,
  className,
  collectionSlug = 'media',
  docId,
  rowData,
  title,
}: MediaCellActionProps) {
  const { isInDrawer, onSelect } = useListDrawerContext()

  const hasId = docId !== undefined && docId !== null && String(docId).trim() !== ''

  if (isInDrawer && typeof onSelect === 'function' && hasId) {
    return (
      <button
        type="button"
        className={`${className} dc-cell-drawer-select`}
        aria-label={`选择 ${ariaLabel}`}
        title={title || ariaLabel}
        data-dc-media-select={String(docId)}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const docPayload =
            rowData && typeof rowData === 'object' ? { ...rowData, id: docId } : { id: docId }
          onSelect({
            collectionSlug: collectionSlug as CollectionSlug,
            doc: docPayload,
            docID: String(docId),
          })
        }}
      >
        {children}
      </button>
    )
  }

  if (hasId) {
    return (
      <Link
        href={`/admin/collections/${collectionSlug}/${docId}`}
        prefetch={false}
        className={className}
        aria-label={`编辑 ${ariaLabel}`}
        title={title || ariaLabel}
      >
        {children}
      </Link>
    )
  }

  return <span className={className}>{children}</span>
}
