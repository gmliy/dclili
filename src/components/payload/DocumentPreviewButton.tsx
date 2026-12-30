'use client'

import { useDocumentInfo, useFormFields } from '@payloadcms/ui'
import { ExternalLink } from 'lucide-react'
import React from 'react'

const PREVIEW_PREFIX: Record<string, string> = {
  videos: '/videos',
  galleries: '/galleries',
  articles: '/articles',
}

export function DocumentPreviewButton() {
  const { collectionSlug } = useDocumentInfo()
  const slug = useFormFields(([fields]) => fields.slug?.value as string | undefined)

  const prefix = collectionSlug ? PREVIEW_PREFIX[collectionSlug] : undefined
  const cleanSlug = typeof slug === 'string' ? slug.trim() : ''

  if (!prefix || !cleanSlug) {
    return null
  }

  const href = `${prefix}/${encodeURIComponent(cleanSlug)}`

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={`在新窗口预览前台页面 (${href})`}
      className="dc-doc-preview-btn"
    >
      <span>前台预览</span>
      <ExternalLink size={13} strokeWidth={2} aria-hidden="true" />
    </a>
  )
}
