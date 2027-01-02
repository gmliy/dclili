import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'

export const Follows: CollectionConfig = {
  slug: 'follows',
  labels: {
    singular: '关注关系',
    plural: '关注关系',
  },
  admin: {
    hidden: true,
    group: '互动与会员',
    defaultColumns: ['follower', 'following', 'createdAt'],
  },
  indexes: [
    { fields: ['follower', 'following'] },
    { fields: ['following', 'createdAt'] },
  ],
  access: {
    read: isAdmin,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  fields: [
    {
      name: 'follower',
      label: '关注者',
      type: 'relationship',
      relationTo: 'users',
      required: true,
      index: true,
    },
    {
      name: 'following',
      label: '被关注作者',
      type: 'relationship',
      relationTo: 'users',
      required: true,
      index: true,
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
