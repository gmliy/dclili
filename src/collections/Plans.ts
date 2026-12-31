import type { CollectionConfig } from 'payload'

import { getVerifiedReqUser, isAdmin } from '../access/roles'
import { invalidatePlansCache } from '../lib/runtimeCache'
import { formatSlug } from '../utils/slugify'

export const Plans: CollectionConfig = {
  slug: 'plans',
  labels: {
    singular: '会员套餐',
    plural: '会员套餐',
  },
  admin: {
    useAsTitle: 'name',
    group: '互动与会员',
    defaultColumns: ['name', 'priceCents', 'originalPriceCents', 'currency', 'durationDays', 'active', 'sortOrder'],
  },
  access: {
    read: ({ req }) => {
      if (getVerifiedReqUser(req)?.role === 'admin') return true
      return {
        active: {
          equals: true,
        },
      }
    },
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [
      () => {
        invalidatePlansCache()
      },
    ],
    afterDelete: [
      () => {
        invalidatePlansCache()
      },
    ],
  },
  fields: [
    {
      name: 'name',
      label: '套餐名称',
      type: 'text',
      required: true,
      admin: {
        placeholder: '例如：VIP 月卡 / VIP 年卡 / 永久 VIP',
      },
    },
    {
      name: 'slug',
      label: '套餐标识 (Slug)',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      hooks: {
        beforeValidate: [formatSlug('name')],
      },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'priceCents',
          label: '现价（分）',
          type: 'number',
          required: true,
          min: 1,
          defaultValue: 2900,
          admin: {
            width: '25%',
            description: '最小货币单位，例如 2900 = ¥29.00',
          },
        },
        {
          name: 'originalPriceCents',
          label: '划线原价（分，选填）',
          type: 'number',
          min: 1,
          admin: {
            width: '25%',
            description: '高于现价时前台展示划线原价与折扣力度',
          },
        },
        {
          name: 'currency',
          label: '币种',
          type: 'select',
          required: true,
          defaultValue: 'CNY',
          options: [
            { label: '人民币 (CNY ¥)', value: 'CNY' },
            { label: '美元 (USD $)', value: 'USD' },
          ],
          admin: {
            width: '25%',
          },
        },
        {
          name: 'durationDays',
          label: '有效天数',
          type: 'number',
          required: true,
          min: 0,
          defaultValue: 30,
          admin: {
            width: '25%',
            description: '填 0 表示永久 VIP；月卡 30 / 季卡 90 / 年卡 365',
          },
        },
      ],
    },
    {
      name: 'badge',
      label: '推荐角标（选填）',
      type: 'text',
      admin: {
        placeholder: '例如：最受欢迎 / 限时特惠',
      },
    },
    {
      name: 'description',
      label: '套餐简介',
      type: 'textarea',
    },
    {
      name: 'features',
      label: '权益亮点列表',
      type: 'array',
      labels: {
        singular: '权益项',
        plural: '权益项',
      },
      fields: [
        {
          name: 'text',
          label: '权益说明',
          type: 'text',
          required: true,
        },
      ],
    },
    {
      name: 'sortOrder',
      label: '排序权重（越小越靠前）',
      type: 'number',
      defaultValue: 10,
      admin: {
        position: 'sidebar',
      },
    },
    {
      name: 'active',
      label: '前台展示上架',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        position: 'sidebar',
      },
    },
  ],
}
