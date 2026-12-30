import Link from 'next/link'
import type { DefaultServerCellComponentProps } from 'payload'
import React from 'react'

type UserRef =
  | number
  | string
  | {
      id?: number | string
      email?: string | null
      nickname?: string | null
    }
  | null
  | undefined

export async function CommentUserCell(props: DefaultServerCellComponentProps) {
  const { cellData, link, payload, rowData } = props
  const raw = cellData as UserRef

  let label = '未知用户'
  let subEmail = ''

  if (raw && typeof raw === 'object') {
    const nick = typeof raw.nickname === 'string' ? raw.nickname.trim() : ''
    const email = typeof raw.email === 'string' ? raw.email.trim() : ''
    if (nick && email) {
      label = nick
      subEmail = email
    } else if (nick || email) {
      label = nick || email
    } else if (raw.id !== undefined) {
      label = `用户 #${raw.id}`
    }
  } else if (typeof raw === 'number' || (typeof raw === 'string' && raw.trim())) {
    const idNum = Number(raw)
    if (Number.isFinite(idNum) && idNum > 0 && payload) {
      try {
        const userDoc = (await payload.findByID({
          collection: 'users',
          id: idNum,
          depth: 0,
          overrideAccess: true,
        })) as { email?: string | null; nickname?: string | null } | null
        if (userDoc) {
          const nick = typeof userDoc.nickname === 'string' ? userDoc.nickname.trim() : ''
          const email = typeof userDoc.email === 'string' ? userDoc.email.trim() : ''
          if (nick && email) {
            label = nick
            subEmail = email
          } else {
            label = nick || email || `用户 #${idNum}`
          }
        } else {
          label = `已注销用户 #${idNum}`
        }
      } catch {
        label = `已注销用户 #${idNum}`
      }
    } else {
      label = `用户 #${String(raw)}`
    }
  }

  const content = (
    <span className="dc-cell-user">
      <span className="dc-cell-user__name">{label}</span>
      {subEmail ? <span className="dc-cell-user__email">{subEmail}</span> : null}
    </span>
  )

  const docId =
    rowData && typeof rowData === 'object' && 'id' in rowData
      ? (rowData as { id?: number | string }).id
      : undefined

  if (link && docId !== undefined && docId !== null) {
    return (
      <Link href={`/admin/collections/comments/${docId}`} prefetch={false} className="dc-cell-link">
        {content}
      </Link>
    )
  }

  return content
}
