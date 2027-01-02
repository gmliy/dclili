import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'

export const Bookmarks: CollectionConfig = {
  slug: 'bookmarks',
  labels: {
    singular: '收藏记录',
    plural: '收藏记录',
  },
  admin: {
    hidden: true,
    group: '互动与会员',
    defaultColumns: ['user', 'targetType', 'targetId', 'createdAt'],
  },
  access: {
    read: isAdmin,
    create: () => false,
    update: isAdmin,
    delete: isAdmin,
  },
  indexes: [
    { fields: ['user', 'folder'] },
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
    {
      name: 'folder',
      label: '所属收藏夹',
      type: 'text',
      defaultValue: '默认收藏',
      maxLength: 32,
      index: true,
    },
  ],
}
