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

export async function RedeemUsedByCell(props: DefaultServerCellComponentProps) {
  const { cellData, payload } = props
  const raw = cellData as UserRef

  if (raw === null || raw === undefined || raw === '') {
    return <span className="dc-cell-muted">未兑换</span>
  }

  if (typeof raw === 'object') {
    const email = typeof raw.email === 'string' ? raw.email.trim() : ''
    const nick = typeof raw.nickname === 'string' ? raw.nickname.trim() : ''
    return <span>{email || nick || (raw.id !== undefined ? `用户 #${raw.id}` : '未兑换')}</span>
  }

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
        return <span>{userDoc.email || userDoc.nickname || `用户 #${idNum}`}</span>
      }
      return <span className="dc-cell-muted">已注销用户 #{idNum}</span>
    } catch {
      return <span className="dc-cell-muted">已注销用户 #{idNum}</span>
    }
  }

  return <span>用户 #{String(raw)}</span>
}
