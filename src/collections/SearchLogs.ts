import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'

export const SearchLogs: CollectionConfig = {
  slug: 'search-logs',
  labels: {
    singular: '站内搜索日志',
    plural: '站内搜索日志',
  },
  admin: {
    useAsTitle: 'displayKeyword',
    group: '运营与转化',
    defaultColumns: ['displayKeyword', 'resultCount', 'hasResults', 'channel', 'createdAt'],
  },
  indexes: [
    { fields: ['createdAt', 'resultCount'] },
    { fields: ['keyword', 'createdAt'] },
  ],
  access: {
    read: isAdmin,
    create: () => false,
    update: () => false,
    delete: isAdmin,
  },
  fields: [
    {
      name: 'keyword',
      label: '归一化关键词',
      type: 'text',
      required: true,
      index: true,
    },
    {
      name: 'displayKeyword',
      label: '展示关键词',
      type: 'text',
      required: true,
    },
    {
      name: 'resultCount',
      label: '命中结果数',
      type: 'number',
      required: true,
      defaultValue: 0,
      index: true,
    },
    {
      name: 'hasResults',
      label: '是否有结果',
      type: 'checkbox',
      defaultValue: true,
      index: true,
      admin: {
        components: {
          Cell: '/components/payload/SearchHasResultsCell#SearchHasResultsCell',
        },
      },
    },
    {
      name: 'channel',
      label: '搜索频道',
      type: 'text',
      defaultValue: 'all',
      admin: {
        components: {
          Cell: '/components/payload/SearchChannelCell#SearchChannelCell',
        },
      },
    },
  ],
  timestamps: true,
}
