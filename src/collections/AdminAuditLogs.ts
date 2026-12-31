import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'

export const AdminAuditLogs: CollectionConfig = {
  slug: 'admin-audit-logs',
  labels: {
    singular: '管理员操作日志',
    plural: '管理员操作日志',
  },
  admin: {
    useAsTitle: 'summary',
    group: '运营与转化',
    defaultColumns: ['action', 'operatorEmail', 'targetType', 'targetCount', 'summary', 'createdAt'],
  },
  indexes: [
    { fields: ['action', 'createdAt'] },
  ],
  access: {
    read: isAdmin,
    create: () => false,
    update: () => false,
    delete: isAdmin,
  },
  fields: [
    {
      name: 'action',
      label: '操作类型',
      type: 'text',
      required: true,
      index: true,
      admin: {
        components: {
          Cell: '/components/payload/AuditActionCell#AuditActionCell',
        },
      },
    },
    {
      name: 'operator',
      label: '操作管理员',
      type: 'relationship',
      relationTo: 'users',
      index: true,
    },
    {
      name: 'operatorEmail',
      label: '管理员邮箱',
      type: 'text',
      index: true,
    },
    {
      name: 'targetType',
      label: '作用对象',
      type: 'text',
      index: true,
      admin: {
        components: {
          Cell: '/components/payload/AuditTargetTypeCell#AuditTargetTypeCell',
        },
      },
    },
    {
      name: 'targetCount',
      label: '影响条数',
      type: 'number',
      defaultValue: 1,
    },
    {
      name: 'summary',
      label: '操作摘要',
      type: 'text',
      required: true,
      admin: {
        components: {
          Cell: '/components/payload/AuditSummaryCell#AuditSummaryCell',
        },
      },
    },
    {
      name: 'details',
      label: '变更明细',
      type: 'textarea',
    },
  ],
  timestamps: true,
}
