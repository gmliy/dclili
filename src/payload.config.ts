import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { s3Storage } from '@payloadcms/storage-s3'
import { zh } from '@payloadcms/translations/languages/zh'
import { buildConfig } from 'payload'
import sharp from 'sharp'

// 限制 sharp (libvips) C++ 原生内存缓存与并发线程，避免批量传图/导入时服务器 RSS 内存持续飙升
sharp.cache({ memory: 20, files: 10, items: 40 })
sharp.concurrency(Math.min(2, Math.max(1, os.cpus().length)))

import { AdminAuditLogs } from './collections/AdminAuditLogs'
import { Articles } from './collections/Articles'
import { Bookmarks } from './collections/Bookmarks'
import { Categories } from './collections/Categories'
import { Comments } from './collections/Comments'
import { Follows } from './collections/Follows'
import { Galleries } from './collections/Galleries'
import { Likes } from './collections/Likes'
import { Media } from './collections/Media'
import { Notifications } from './collections/Notifications'
import { Orders } from './collections/Orders'
import { Plans } from './collections/Plans'
import { RedeemCodes } from './collections/RedeemCodes'
import { Reports } from './collections/Reports'
import { SearchLogs } from './collections/SearchLogs'
import { Series } from './collections/Series'
import { Tags } from './collections/Tags'
import { Users } from './collections/Users'
import { Videos } from './collections/Videos'
import { ViewHistory } from './collections/ViewHistory'
import { SiteSettings } from './globals/SiteSettings'
import { SystemIntegrations } from './globals/SystemIntegrations'
import { createPayloadEmailAdapter } from './lib/email'
import { getBootS3Config } from './lib/s3Presign'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

const rawSecret = process.env.PAYLOAD_SECRET?.trim() || ''
const isPlaceholderSecret = !rawSecret || rawSecret.includes('PLEASE_CHANGE_ME')
if (process.env.NODE_ENV === 'production' && isPlaceholderSecret) {
  throw new Error(
    '[dclili] 生产环境必须配置强随机 PAYLOAD_SECRET，禁止使用空值或默认占位密钥。请检查 .env 文件。',
  )
}
const payloadSecret = rawSecret || 'dclili-dev-secret-only-for-local-dev'

const bootS3 = getBootS3Config()
const s3Enabled = bootS3.enabled
const s3PublicUrl = bootS3.publicUrl

const serverURL = (
  process.env.SERVER_URL ||
  process.env.NEXT_PUBLIC_SERVER_URL ||
  'http://localhost:3000'
).replace(/\/+$/, '')

const csrfOrigins = [serverURL]
if (serverURL.startsWith('http://localhost:')) {
  csrfOrigins.push(serverURL.replace('http://localhost:', 'http://127.0.0.1:'))
} else if (serverURL.startsWith('http://127.0.0.1:')) {
  csrfOrigins.push(serverURL.replace('http://127.0.0.1:', 'http://localhost:'))
}

export default buildConfig({
  serverURL,
  csrf: csrfOrigins,
  admin: {
    user: Users.slug,
    avatar: {
      Component: '/components/payload/AdminUserAvatar#AdminUserAvatar',
    },
    dateFormat: 'yyyy-MM-dd HH:mm',
    importMap: {
      baseDir: path.resolve(dirname),
    },
    components: {
      Nav: '/components/payload/AdminSidebarNav#AdminSidebarNav',
      actions: ['/components/payload/AdminHeaderActions#AdminHeaderActions'],
      beforeDashboard: ['/components/payload/AdminDashboardOverview#AdminDashboardOverview'],
      providers: ['/components/payload/AdminThemeSyncProvider#AdminThemeSyncProvider'],
      graphics: {
        Icon: '/components/payload/AdminBrand#AdminIcon',
        Logo: '/components/payload/AdminBrand#AdminLogo',
      },
      views: {
        moderation: {
          Component: '/components/payload/views/ModerationView#ModerationView',
          path: '/moderation',
          meta: { title: '审核中心' },
        },
        batch: {
          Component: '/components/payload/views/BatchToolsView#BatchToolsView',
          path: '/batch',
          meta: { title: '批量工具' },
        },
        analytics: {
          Component: '/components/payload/views/AnalyticsView#AnalyticsView',
          path: '/analytics',
          meta: { title: '运营数据' },
        },
        maintenance: {
          Component: '/components/payload/views/MaintenanceView#MaintenanceView',
          path: '/maintenance',
          meta: { title: '维护巡检' },
        },
        seo: {
          Component: '/components/payload/views/SeoSettingsView#SeoSettingsView',
          path: '/seo',
          meta: { title: 'SEO 设置' },
        },
      },
    },
    meta: {
      titleSuffix: ' - dclili 管理后台',
    },
  },
  i18n: {
    supportedLanguages: { zh },
    fallbackLanguage: 'zh',
    translations: {
      zh: {
        general: {
          dashboard: '工作台',
          backToDashboard: '返回工作台',
          createNew: '新建',
          createNewLabel: '新建{{label}}',
          creatingNewLabel: '正在新建{{label}}',
          noResultsFound: '暂无数据',
          noResults: '暂无数据',
          noResultsDescription: '当前没有可展示的数据，或暂无符合筛选条件的记录。',
          noLabel: '未设置',
          perPage: '每页 {{limit}} 条',
          of: '共',
          leaveWithoutSaving: '放弃未保存的更改？',
          changesNotSaved: '当前有尚未保存的内容，离开后更改将丢失。',
          stayOnThisPage: '继续编辑',
          leaveAnyway: '确认离开',
        },
      },
    },
  },
  collections: [
    Users,
    Media,
    Categories,
    Tags,
    Videos,
    Galleries,
    Articles,
    Series,
    Plans,
    Orders,
    RedeemCodes,
    Likes,
    Bookmarks,
    Follows,
    Comments,
    ViewHistory,
    Notifications,
    Reports,
    AdminAuditLogs,
    SearchLogs,
  ],
  globals: [SiteSettings, SystemIntegrations],
  email: createPayloadEmailAdapter(),
  editor: lexicalEditor(),
  secret: payloadSecret,
  typescript: {
    autoGenerate: false,
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URI || '',
      max: Number(process.env.PG_POOL_MAX || 20),
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 20_000,
    },
    push: process.env.PAYLOAD_DB_PUSH !== 'false',
  }),
  sharp,
  plugins: [
    s3Storage({
      enabled: s3Enabled,
      collections: {
        media: s3PublicUrl
          ? {
              disablePayloadAccessControl: true,
              generateFileURL: ({ filename: fileName, prefix }) => {
                const pathPrefix = prefix ? `${prefix.replace(/^\/|\/$/g, '')}/` : ''
                return `${s3PublicUrl}/${pathPrefix}${encodeURIComponent(fileName)}`
              },
            }
          : true,
      },
      bucket: bootS3.bucket,
      config: {
        credentials: {
          accessKeyId: bootS3.accessKeyId,
          secretAccessKey: bootS3.secretAccessKey,
        },
        region: bootS3.region || 'auto',
        ...(bootS3.endpoint ? { endpoint: bootS3.endpoint } : {}),
        forcePathStyle: true,
      },
    }),
  ],
})
