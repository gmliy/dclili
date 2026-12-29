import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'
import { invalidateUnreadCountCache } from '../lib/runtimeCache'

function extractRecipientId(recipient: unknown): number | null {
  if (typeof recipient === 'number' && Number.isFinite(recipient)) return recipient
  if (recipient && typeof recipient === 'object' && 'id' in recipient) {
    const id = Number((recipient as { id?: unknown }).id)
    return Number.isFinite(id) ? id : null
  }
  return null
}

export const Notifications: CollectionConfig = {
  slug: 'notifications',
  labels: {
    singular: '消息通知',
    plural: '消息通知',
  },
  admin: {
    group: '互动与会员',
    defaultColumns: ['recipient', 'type', 'title', 'read', 'createdAt'],
  },
  access: {
    read: isAdmin,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [
      ({ doc, previousDoc }) => {
        const nextId = extractRecipientId(doc?.recipient)
        const prevId = extractRecipientId(previousDoc?.recipient)
        if (nextId) invalidateUnreadCountCache(nextId)
        if (prevId && prevId !== nextId) invalidateUnreadCountCache(prevId)
      },
    ],
    afterDelete: [
      ({ doc }) => {
        const recipientId = extractRecipientId(doc?.recipient)
        if (recipientId) invalidateUnreadCountCache(recipientId)
      },
    ],
  },
  indexes: [
    { fields: ['recipient', 'read'] },
  ],
  fields: [
    {
      name: 'recipient',
      label: '接收用户',
      type: 'relationship',
      relationTo: 'users',
      required: true,
      index: true,
    },
    {
      name: 'actor',
      label: '触发用户（选填）',
      type: 'relationship',
      relationTo: 'users',
    },
    {
      name: 'type',
      label: '通知类型',
      type: 'select',
      required: true,
      defaultValue: 'system',
      options: [
        { label: '新评论', value: 'comment' },
        { label: '新粉丝关注', value: 'follow' },
        { label: 'VIP 权益变动', value: 'vip' },
        { label: '系统通知', value: 'system' },
      ],
    },
    {
      name: 'title',
      label: '通知标题',
      type: 'text',
      required: true,
    },
    {
      name: 'message',
      label: '通知详情',
      type: 'textarea',
    },
    {
      name: 'link',
      label: '跳转路径',
      type: 'text',
    },
    {
      name: 'read',
      label: '已读',
      type: 'checkbox',
      defaultValue: false,
      index: true,
    },
  ],
}
