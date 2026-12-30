import type { CollectionConfig } from 'payload'

import { isAdmin } from '../access/roles'
import {
  invalidateContentListCache,
  invalidateSiteSettingsCache,
  invalidateTaxonomyListCache,
  invalidateTaxonomyStatsCache,
} from '../lib/runtimeCache'
import { formatSlug } from '../utils/slugify'

async function revalidateLayoutForNav() {
  invalidateSiteSettingsCache()
  try {
    const { revalidatePath } = await import('next/cache')
    revalidatePath('/', 'layout')
  } catch {
    // Ignore when executed outside Next.js request lifecycle
  }
}

export const Categories: CollectionConfig = {
  slug: 'categories',
  labels: {
    singular: '分类',
    plural: '分类管理',
  },
  admin: {
    useAsTitle: 'name',
    group: '媒体与分类',
    defaultColumns: ['name', 'slug', 'description', 'updatedAt'],
  },
  access: {
    read: () => true,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    afterChange: [
      async () => {
        invalidateTaxonomyListCache()
        invalidateTaxonomyStatsCache()
        invalidateContentListCache()
        await revalidateLayoutForNav()
      },
    ],
    afterDelete: [
      async () => {
        invalidateTaxonomyListCache()
        invalidateTaxonomyStatsCache()
        invalidateContentListCache()
        await revalidateLayoutForNav()
      },
    ],
  },
  fields: [
    {
      name: 'name',
      label: '分类名称',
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
        description: '留空将根据分类名称自动生成，建议简短易读',
      },
    },
    {
      name: 'description',
      label: '分类简介',
      type: 'textarea',
    },
  ],
}
