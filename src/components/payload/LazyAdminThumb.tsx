'use client'

import { Image as ImageIcon } from 'lucide-react'
import React, { useState } from 'react'

export function LazyAdminThumb({
  src,
  alt,
  width = 48,
  height = 36,
}: {
  src: string | null
  alt: string
  width?: number
  height?: number
}) {
  const [failed, setFailed] = useState(false)

  if (!src || failed) {
    return (
      <span
        className="dc-admin-thumb dc-admin-thumb--empty"
        style={{ width, height }}
        aria-label={alt || '无封面'}
      >
        <ImageIcon size={14} strokeWidth={1.6} aria-hidden="true" />
      </span>
    )
  }

  return (
    <span className="dc-admin-thumb" style={{ width, height }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
      />
    </span>
  )
}
