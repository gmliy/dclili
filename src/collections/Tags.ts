import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'
import { invalidateContentListCache, invalidateTaxonomyListCache, invalidateTaxonomyStatsCache } from '../lib/runtimeCache'
import { formatSlug } from '../utils/slugify'

export const Tags: CollectionConfig = {
  slug: 'tags',
  labels: {
    singular: '标签',
    plural: '标签管理',
  },
  admin: {
    useAsTitle: 'name',
    group: '媒体与分类',
    defaultColumns: ['name', 'isModel', 'slug', 'contentCount', 'description', 'updatedAt'],
  },
  access: {
    read: () => true,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [
      () => {
        invalidateTaxonomyListCache()
        invalidateTaxonomyStatsCache()
        invalidateContentListCache()
      },
    ],
    afterDelete: [
      () => {
        invalidateTaxonomyListCache()
        invalidateTaxonomyStatsCache()
        invalidateContentListCache()
      },
    ],
  },
  fields: [
    {
      name: 'name',
      label: '标签名称',
      type: 'text',
      required: true,
    },
    {
      name: 'slug',
      label: 'URL 标识 (Slug)',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      hooks: {
        beforeValidate: [formatSlug('name')],
      },
      admin: {
        description: '留空将根据标签名称自动生成',
      },
    },
    {
      name: 'isModel',
      label: '是否为模特',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        description:
          '勾选后该标签被视为「模特」，前台模特专栏（/photos/models 与 /videos/models）的标签聚合仅收录已勾选的标签；JK、丝袜、清纯等风格/属性标签请保持不勾选。',
        components: {
          Cell: '/components/payload/IsModelBadgeCell#IsModelBadgeCell',
        },
      },
    },
    {
      name: 'contentCount',
      label: '关联内容数',
      type: 'ui',
      admin: {
        components: {
          Cell: '/components/payload/TaxonomyCountCell#TaxonomyCountCell',
        },
      },
    },
    {
      name: 'description',
      label: '标签简介',
      type: 'textarea',
    },
  ],
}
