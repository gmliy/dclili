import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'

export const Likes: CollectionConfig = {
  slug: 'likes',
  labels: {
    singular: '点赞记录',
    plural: '点赞记录',
  },
  admin: {
    hidden: true,
    group: '互动与会员',
    defaultColumns: ['user', 'targetType', 'targetId', 'createdAt'],
  },
  indexes: [
    { fields: ['user', 'targetType', 'targetId'] },
    { fields: ['targetType', 'targetId'] },
  ],
  access: {
    read: isAdmin,
    create: () => false,
    update: isAdmin,
    delete: isAdmin,
  },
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
      admin: {
        components: {
          Cell: '/components/payload/EngagementTargetCell#EngagementTargetCell',
        },
      },
    },
    {
      name: 'uniqueKey',
      label: '唯一防重键',
      type: 'text',
      required: true,
      unique: true,
      index: true,
    },
  ],
}
