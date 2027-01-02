import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'

export const ViewHistory: CollectionConfig = {
  slug: 'view-history',
  labels: {
    singular: '浏览记录',
    plural: '浏览记录',
  },
  admin: {
    hidden: true,
    group: '互动与会员',
    defaultColumns: ['user', 'targetType', 'targetId', 'lastViewedAt'],
  },
  access: {
    read: isAdmin,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  indexes: [
    { fields: ['user', 'lastViewedAt'] },
  ],
  fields: [
    {
      name: 'user',
      label: '用户',
      type: 'relationship',
      relationTo: 'users',
      required: true,
      index: true,
    },
    {
      name: 'targetType',
      label: '内容类型',
      type: 'select',
      required: true,
      options: [
        { label: '视频', value: 'videos' },
        { label: '图集', value: 'galleries' },
        { label: '文章', value: 'articles' },
      ],
    },
    {
      name: 'targetId',
      label: '内容 ID',
      type: 'number',
      required: true,
      index: true,
    },
    {
      name: 'uniqueKey',
      label: '唯一键',
      type: 'text',
      required: true,
      unique: true,
      index: true,
    },
    {
      name: 'lastViewedAt',
      label: '最近访问时间',
      type: 'date',
      required: true,
      index: true,
    },
    {
      name: 'progressSeconds',
      label: '播放进度（秒）',
      type: 'number',
      min: 0,
    },
    {
      name: 'durationSeconds',
      label: '总时长（秒）',
      type: 'number',
      min: 0,
    },
  ],
}
