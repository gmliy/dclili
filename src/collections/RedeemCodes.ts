import crypto from 'node:crypto'
import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'
import { invalidateAdminAnalyticsCache } from '../lib/runtimeCache'

function generateRedeemCode(): string {
  const raw = crypto.randomBytes(6).toString('hex').toUpperCase()
  return `DCLI-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`
}

export const RedeemCodes: CollectionConfig = {
  slug: 'redeem-codes',
  labels: {
    singular: 'VIP 兑换码',
    plural: 'VIP 兑换码',
  },
  admin: {
    useAsTitle: 'code',
    group: '高级与底层数据',
    defaultColumns: ['code', 'durationDays', 'status', 'usedBy', 'usedAt'],
    components: {
      Description: '/components/payload/RedeemListDescription#RedeemListDescription',
      beforeListTable: ['/components/payload/RedeemListActions#RedeemListActions'],
    },
  },
  access: {
    read: isAdmin,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [
      () => {
        invalidateAdminAnalyticsCache()
      },
    ],
    afterDelete: [
      () => {
        invalidateAdminAnalyticsCache()
      },
    ],
  },
  indexes: [
    { fields: ['status', 'note'] },
  ],
  fields: [
    {
      name: 'code',
      label: '兑换码',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      hooks: {
        beforeValidate: [
          ({ value }) => {
            if (typeof value === 'string' && value.trim().length > 0) {
              return value.trim().toUpperCase()
            }
            return generateRedeemCode()
          },
        ],
      },
      admin: {
        description: '留空将自动生成随机 16 位大写兑换码（如 DCLI-XXXX-XXXX-XXXX）',
        components: {
          Cell: '/components/payload/RedeemCodeCell#RedeemCodeCell',
          afterInput: ['/components/payload/FieldCopyAction#FieldCopyAction'],
        },
      },
    },
    {
      name: 'durationDays',
      label: 'VIP 有效天数',
      type: 'number',
      required: true,
      defaultValue: 30,
      min: 0,
      max: 3650,
      admin: {
        description: '填 0 表示永久 VIP；月卡 30 天 / 季卡 90 天 / 年卡 365 天，兑换后自动叠加到用户到期时间',
        components: {
          Cell: '/components/payload/RedeemDurationCell#RedeemDurationCell',
        },
      },
    },
    {
      name: 'status',
      label: '状态',
      type: 'select',
      required: true,
      defaultValue: 'unused',
      index: true,
      options: [
        { label: '未使用', value: 'unused' },
        { label: '已使用', value: 'used' },
        { label: '已作废', value: 'disabled' },
      ],
    },
    {
      name: 'usedBy',
      label: '兑换用户',
      type: 'relationship',
      relationTo: 'users',
      admin: {
        readOnly: true,
        components: {
          Cell: '/components/payload/RedeemUsedByCell#RedeemUsedByCell',
        },
      },
    },
    {
      name: 'usedAt',
      label: '兑换时间',
      type: 'date',
      admin: {
        readOnly: true,
        date: {
          pickerAppearance: 'dayAndTime',
          displayFormat: 'yyyy-MM-dd HH:mm',
        },
      },
    },
    {
      name: 'note',
      label: '备注（批次/渠道）',
      type: 'text',
      index: true,
    },
  ],
}
