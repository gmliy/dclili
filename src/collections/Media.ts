import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CollectionConfig } from 'payload'

import { getVerifiedReqUser, isAdmin, isVipOrAdminUser } from '../access/roles'
import { getEffectiveImageSettings, optimizeImageBuffer } from '../lib/imageOptimizer'
import { invalidateMediaMetaCache } from '../lib/runtimeCache'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

function invalidateDocMediaMeta(doc: unknown): void {
  if (!doc || typeof doc !== 'object') {
    invalidateMediaMetaCache()
    return
  }
  const record = doc as {
    id?: unknown
    filename?: unknown
    sizes?: Record<string, { filename?: unknown } | null | undefined> | null
  }
  const mediaId =
    typeof record.id === 'number' && Number.isInteger(record.id) && record.id > 0 ? record.id : null
  const filenames = new Set<string>()
  if (typeof record.filename === 'string' && record.filename) {
    filenames.add(record.filename)
  }
  if (record.sizes && typeof record.sizes === 'object') {
    for (const sizeObj of Object.values(record.sizes)) {
      if (sizeObj && typeof sizeObj.filename === 'string' && sizeObj.filename) {
        filenames.add(sizeObj.filename)
      }
    }
  }
  if (filenames.size === 0 && mediaId === null) {
    invalidateMediaMetaCache()
    return
  }
  if (filenames.size === 0) {
    invalidateMediaMetaCache(null, mediaId)
    return
  }
  let invalidatedId = false
  for (const name of filenames) {
    invalidateMediaMetaCache(name, invalidatedId ? null : mediaId)
    invalidatedId = true
  }
}

function isDirectMediaFileRequest(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) return false
  try {
    const parsed = new URL(rawUrl, 'http://localhost')
    const pathname = parsed.pathname
    return pathname.startsWith('/api/media/file/') && pathname.length > '/api/media/file/'.length
  } catch {
    return false
  }
}

export const Media: CollectionConfig = {
  slug: 'media',
  labels: {
    singular: '媒体文件',
    plural: '媒体库',
  },
  admin: {
    group: '媒体与分类',
    defaultColumns: ['preview', 'filename', 'alt', 'formattedFilesize', 'width', 'height', 'updatedAt'],
    components: {
      edit: {
        beforeDocumentControls: ['/components/payload/FormPristineGuard#FormPristineGuard'],
      },
    },
  },
  access: {
    read: ({ req }) => {
      const user = getVerifiedReqUser(req)
      if (user?.role === 'admin') return true
      // 仅允许浏览器访问具体的静态媒体文件路径 (/api/media/file/<filename>)，严格禁止通过 REST API 枚举媒体库
      if (!isDirectMediaFileRequest(req.url)) return false
      // VIP 可访问除仅管理员私有（待审核投稿）外的全部媒体文件
      if (isVipOrAdminUser(user)) {
        return {
          or: [
            { accessLevel: { equals: 'public' } },
            { accessLevel: { equals: 'login' } },
            { accessLevel: { equals: 'vip' } },
            { accessLevel: { exists: false } },
          ],
        }
      }
      // 已登录普通用户可访问 public、login 及历史未标记权限的文件
      if (user) {
        return {
          or: [
            { accessLevel: { equals: 'public' } },
            { accessLevel: { equals: 'login' } },
            { accessLevel: { exists: false } },
          ],
        }
      }
      // 匿名访客仅可访问 public 及历史未标记权限的文件
      return {
        or: [
          { accessLevel: { equals: 'public' } },
          { accessLevel: { exists: false } },
        ],
      }
    },
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  hooks: {
    beforeOperation: [
      async ({ operation, req }) => {
        if ((operation !== 'create' && operation !== 'update') || req.context?.skipImageOptimizer) return
        const file = req.file
        if (!file || !file.data || !Buffer.isBuffer(file.data)) return

        const mime = file.mimetype || ''
        if (!mime.startsWith('image/') || mime === 'image/gif') return

        const imgSettings = await getEffectiveImageSettings(req.payload)
        if (!imgSettings.autoCompress) return

        const ext = path.extname(file.name || '').replace(/^\./, '') || 'jpg'
        const optimized = await optimizeImageBuffer(file.data, mime, ext, {
          enabled: imgSettings.autoCompress,
          maxDimension: imgSettings.maxDimension,
          quality: imgSettings.webpQuality,
          keepOriginal: imgSettings.keepOriginal,
          filenameHint: file.name || `upload.${ext}`,
        })

        if (optimized.compressed) {
          const baseName = path.basename(file.name || 'image', path.extname(file.name || ''))
          file.data = optimized.buffer
          file.size = optimized.buffer.length
          file.mimetype = optimized.mimetype
          file.name = `${baseName}.${optimized.ext}`
        }
      },
    ],
    afterChange: [
      ({ doc, previousDoc }) => {
        invalidateDocMediaMeta(doc)
        if (previousDoc && previousDoc !== doc) {
          invalidateDocMediaMeta(previousDoc)
        }
      },
    ],
    afterDelete: [
      ({ doc }) => {
        invalidateDocMediaMeta(doc)
      },
    ],
  },
  upload: {
    staticDir: path.resolve(dirname, '../../media'),
    mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'],
    adminThumbnail: 'thumbnail',
    displayPreview: false,
    modifyResponseHeaders: ({ headers }) => {
      const next = new Headers(headers)
      // 默认保守设为 private；公开媒体会在 /api/[...slug]/route.ts 按 accessLevel === 'public' 升级为 public 强缓存
      next.set('Cache-Control', 'private, no-store')
      const existingVary = next.get('Vary')
      if (!existingVary) {
        next.set('Vary', 'Cookie')
      } else if (!existingVary.toLowerCase().includes('cookie')) {
        next.set('Vary', `${existingVary}, Cookie`)
      }
      return next
    },
    imageSizes: [
      {
        name: 'thumbnail',
        width: 480,
        height: 320,
        position: 'centre',
        withoutEnlargement: true,
        formatOptions: {
          format: 'webp',
          options: {
            quality: 74,
            effort: 4,
          },
        },
      },
      {
        name: 'card',
        width: 720,
        height: 1080,
        fit: 'inside',
        withoutEnlargement: true,
        formatOptions: {
          format: 'webp',
          options: {
            quality: 76,
            effort: 4,
          },
        },
      },
      {
        name: 'large',
        width: 1440,
        height: 1920,
        fit: 'inside',
        withoutEnlargement: true,
        formatOptions: {
          format: 'webp',
          options: {
            quality: 80,
            effort: 4,
          },
        },
      },
    ],
  },
  fields: [
    {
      name: 'preview',
      label: '缩略图',
      type: 'ui',
      admin: {
        components: {
          Cell: '/components/payload/MediaThumbnailCell#MediaThumbnailCell',
        },
      },
    },
    {
      name: 'filename',
      type: 'text',
      admin: {
        components: {
          Cell: '/components/payload/MediaFilenameCell#MediaFilenameCell',
        },
      },
    },
    {
      name: 'formattedFilesize',
      label: '文件大小',
      type: 'ui',
      admin: {
        components: {
          Cell: '/components/payload/MediaFilesizeCell#MediaFilesizeCell',
        },
      },
    },
    {
      name: 'alt',
      label: '图片说明 (Alt)',
      type: 'text',
      admin: {
        description: '用于无障碍访问、SEO 及图片加载失败时的替代说明',
      },
    },
    {
      name: 'accessLevel',
      label: '文件访问权限',
      type: 'select',
      defaultValue: 'public',
      index: true,
      options: [
        { label: '完全公开', value: 'public' },
        { label: '登录后可见', value: 'login' },
        { label: 'VIP 专属', value: 'vip' },
        { label: '仅管理员可见（待审核/私有）', value: 'private' },
      ],
      admin: {
        position: 'sidebar',
        description: '关联到受限图集的正文图片会自动同步权限；若启用了公开 S3/R2 CDN 域名，请勿将私密图片暴露在公开桶中',
      },
    },
  ],
}
