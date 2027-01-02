import type { GlobalConfig } from 'payload'

import { isAdmin, isAdminField } from '../access/roles'
import { resolveUmamiConfig } from '../lib/analyticsConfig'
import { invalidateMaintenanceGateCache } from '../lib/maintenanceGate'
import { invalidateSiteSettingsCache } from '../lib/runtimeCache'

export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  label: '站点设置',
  admin: {
    group: '系统管理',
    description: '按功能分栏管理全站基础信息、注册与风控、公告导航、首页推荐、SEO 统计、图片导入策略与站内通知与发信，保存后即时生效。',
  },
  access: {
    read: () => true,
    update: isAdmin,
  },
  hooks: {
    beforeValidate: [
      ({ data }) => {
        if (!data || typeof data !== 'object') return data
        const rawScriptUrl = typeof data.umamiScriptUrl === 'string' ? data.umamiScriptUrl : null
        const rawWebsiteId = typeof data.umamiWebsiteId === 'string' ? data.umamiWebsiteId : null
        if (rawScriptUrl && /<script\b/i.test(rawScriptUrl)) {
          const resolved = resolveUmamiConfig(rawScriptUrl, rawWebsiteId)
          if (resolved.scriptUrl) {
            data.umamiScriptUrl = resolved.scriptUrl
          }
          if (!rawWebsiteId?.trim() && resolved.websiteId) {
            data.umamiWebsiteId = resolved.websiteId
          }
        }
        return data
      },
    ],
    afterChange: [
      async () => {
        invalidateSiteSettingsCache()
        // 立即清空 proxy 维护门禁缓存，保证「网站维护」开关保存后 0 秒生效
        invalidateMaintenanceGateCache()
        try {
          const { revalidatePath } = await import('next/cache')
          revalidatePath('/', 'layout')
        } catch {
          // Ignore when executed outside Next.js request lifecycle (e.g. CLI scripts)
        }
      },
    ],
  },
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          label: '基础信息',
          description: '管理站点名称、品牌徽标、副标题、页脚文案与全站搜索推荐热词。',
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'siteName',
                  label: '站点名称',
                  type: 'text',
                  defaultValue: 'dclili',
                  admin: { width: '50%' },
                },
                {
                  name: 'logoText',
                  label: '品牌徽标字母',
                  type: 'text',
                  defaultValue: 'DC',
                  maxLength: 4,
                  admin: { width: '50%', description: '最多 4 个字符，用于顶栏与后台品牌图标' },
                },
              ],
            },
            {
              name: 'siteTagline',
              label: '站点副标题 / 搜索摘要描述',
              type: 'text',
              defaultValue: '视频、高清图集与深度文章综合内容平台',
            },
            {
              name: 'hotSearchKeywords',
              label: '热门搜索关键词（用逗号分隔）',
              type: 'text',
              defaultValue: '高清写真, 人像摄影, 4K 影像, 黑白胶片, 独家特写',
              admin: {
                description: '展示在搜索弹窗与搜索页的「热门探索」标签中，支持中英文逗号分隔，最多展示 12 个',
              },
            },
            {
              name: 'footerText',
              label: '页脚简介文案',
              type: 'text',
              defaultValue: '视频 / 图集 / 文章综合内容平台',
            },
            {
              type: 'collapsible',
              label: '站点状态 / 维护模式（关站总开关）',
              admin: {
                initCollapsed: true,
                description:
                  '开启后普通访客访问前台将看到黑白极简维护页并收到真实 HTTP 503（Retry-After: 300）；/admin 后台、Payload REST 接口与 /site-api/health 不受影响；已登录管理员访问前台正常放行并显示维护提示条。',
              },
              fields: [
                {
                  name: 'maintenanceMode',
                  label: '开启网站维护模式',
                  type: 'checkbox',
                  defaultValue: false,
                  admin: {
                    description:
                      '总开关：开启即对普通访客全站关站（真实 503）；关闭后前台立即恢复正常，保存 0 秒生效',
                  },
                },
                {
                  name: 'maintenanceTitle',
                  label: '维护标题（选填）',
                  type: 'text',
                  admin: {
                    placeholder: '留空使用默认：网站维护中',
                  },
                },
                {
                  name: 'maintenanceMessage',
                  label: '维护说明（选填，支持多行）',
                  type: 'textarea',
                  admin: {
                    placeholder: '留空使用默认：我们正在对系统进行升级维护，请稍后再访问。感谢你的理解与支持。',
                  },
                },
                {
                  name: 'maintenanceEta',
                  label: '预计恢复时间（选填）',
                  type: 'date',
                  admin: {
                    placeholder: '选择预计恢复时间',
                    date: {
                      pickerAppearance: 'dayAndTime',
                      displayFormat: 'yyyy-MM-dd HH:mm',
                    },
                    description:
                      '填写且未过期时，维护页展示天/时/分/秒等宽实时倒计时；到期自动切换为「即将恢复，请刷新重试」',
                  },
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'maintenanceContactLabel',
                      label: '联系按钮文案（选填）',
                      type: 'text',
                      admin: {
                        width: '40%',
                        placeholder: '留空默认：联系我们',
                      },
                    },
                    {
                      name: 'maintenanceContactUrl',
                      label: '联系链接（选填）',
                      type: 'text',
                      admin: {
                        width: '60%',
                        placeholder: '例如：https://x.com/xxx 或 mailto:hi@example.com 或 /contact',
                        description:
                          '留空自动回退「SEO 与统计」中已配置的 X / Telegram 链接；仅允许 https://、http://、mailto: 或站内相对路径',
                      },
                      validate: (value: unknown) => {
                        if (value == null || value === '') return true
                        if (typeof value !== 'string') return '联系链接格式无效'
                        const trimmed = value.trim()
                        if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return true
                        if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) {
                          return true
                        }
                        return '仅允许 https://、http://、mailto: 或以 / 开头的站内相对路径'
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: '注册与风控',
          description: '控制新用户注册、邮箱验证、前台投稿与全站评论开关，以及邮箱域名黑名单和评论敏感词拦截策略。',
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'allowRegistration',
                  label: '开放前台新用户注册',
                  type: 'checkbox',
                  defaultValue: true,
                  admin: {
                    width: '34%',
                    components: {
                      Description: '/components/payload/RichFieldDescription#RichFieldDescription',
                    },
                  },
                },
                {
                  name: 'requireEmailVerification',
                  label: '新用户注册需验证邮箱',
                  type: 'checkbox',
                  defaultValue: false,
                  admin: {
                    width: '33%',
                    components: {
                      Description: '/components/payload/RichFieldDescription#RichFieldDescription',
                    },
                  },
                },
                {
                  name: 'commentRequireApproval',
                  label: '新评论需管理员审核后展示',
                  type: 'checkbox',
                  defaultValue: false,
                  admin: {
                    width: '33%',
                    components: {
                      Description: '/components/payload/RichFieldDescription#RichFieldDescription',
                    },
                  },
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'allowUserSubmissions',
                  label: '开放前台用户投稿',
                  type: 'checkbox',
                  defaultValue: true,
                  admin: {
                    width: '50%',
                    components: {
                      Description: '/components/payload/RichFieldDescription#RichFieldDescription',
                    },
                  },
                },
                {
                  name: 'allowComments',
                  label: '开放全站评论',
                  type: 'checkbox',
                  defaultValue: true,
                  admin: {
                    width: '50%',
                    description: '取消勾选后，前台隐藏评论发布框且评论提交接口拒绝新评论（已有评论仍正常展示）',
                  },
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'blockedEmailDomains',
                  label: '禁止注册邮箱域名（选填）',
                  type: 'textarea',
                  access: {
                    read: isAdminField,
                  },
                  admin: {
                    width: '50%',
                    placeholder: '例如：tempmail.com, guerrillamail.com\n或每行填写一个域名',
                    description: '留空不生效；支持逗号或换行分隔，忽略大小写，命中该域名及其子域名时注册接口自动拦截',
                  },
                },
                {
                  name: 'commentBlockedWords',
                  label: '评论敏感词（选填）',
                  type: 'textarea',
                  access: {
                    read: isAdminField,
                  },
                  admin: {
                    width: '50%',
                    placeholder: '例如：广告词, 违禁词\n或每行填写一个敏感词',
                    description: '留空不生效；支持逗号或换行分隔，忽略大小写，命中时评论提交接口将拦截并提示修改',
                  },
                },
              ],
            },
            {
              name: 'vipDailyZipDownloadLimit',
              label: 'VIP 每日图集打包下载上限',
              type: 'number',
              defaultValue: 20,
              min: 0,
              admin: {
                description:
                  '单个普通 VIP 账号每天（北京时间）可打包下载图集 ZIP 的最大次数；填 0 表示不限制，管理员不受此限制',
              },
            },
          ],
        },
        {
          label: '公告与导航',
          description: '配置前台顶部全站公告横幅、顶部自定义导航菜单与移动端底部导航栏。',
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'announcementEnabled',
                  label: '启用顶部公告栏',
                  type: 'checkbox',
                  defaultValue: true,
                  admin: {
                    width: '30%',
                  },
                },
                {
                  name: 'announcementDismissible',
                  label: '允许用户手动关闭公告',
                  type: 'checkbox',
                  defaultValue: true,
                  admin: {
                    width: '35%',
                    description: '关闭后按公告内容哈希记录于浏览器，更换新公告自动重新显示',
                  },
                },
                {
                  name: 'announcementTone',
                  label: '公告样式',
                  type: 'select',
                  defaultValue: 'default',
                  options: [
                    { label: '素雅默认', value: 'default' },
                    { label: 'VIP 活动金', value: 'vip' },
                    { label: '维护提醒橙', value: 'warning' },
                  ],
                  admin: {
                    width: '35%',
                  },
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'announcementStartAt',
                  label: '公告定时上线时间（选填）',
                  type: 'date',
                  admin: {
                    width: '50%',
                    placeholder: '选择定时上线时间（留空立即生效）',
                    date: {
                      pickerAppearance: 'dayAndTime',
                      displayFormat: 'yyyy-MM-dd HH:mm',
                    },
                    description: '留空则立即展示；未到上线时间前台自动隐藏',
                  },
                },
                {
                  name: 'announcementExpiresAt',
                  label: '公告自动下线时间（选填）',
                  type: 'date',
                  admin: {
                    width: '50%',
                    placeholder: '选择自动下线时间（留空长期展示）',
                    date: {
                      pickerAppearance: 'dayAndTime',
                      displayFormat: 'yyyy-MM-dd HH:mm',
                    },
                    description: '留空则长期展示；到点后前台自动隐藏',
                  },
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'announcement',
                  label: '顶部全站公告（留空不显示）',
                  type: 'text',
                  admin: {
                    width: '65%',
                    placeholder: '例如：新用户注册即可免费浏览部分专属图集，VIP 年卡限时优惠中',
                  },
                },
                {
                  name: 'announcementLink',
                  label: '公告跳转链接（选填）',
                  type: 'text',
                  admin: {
                    width: '35%',
                    placeholder: '例如：/vip',
                  },
                },
              ],
            },
            {
              name: 'headerNavItems',
              label: '顶部自定义导航菜单（留空显示默认：首页 / 视频 / 写真 / 文章）',
              type: 'array',
              labels: {
                singular: '导航菜单项',
                plural: '导航菜单项',
              },
              admin: {
                description:
                  '可自由增删、改名或拖拽排序；支持直接关联站内分类（自动解析为 /<slug>）或自定义站内/外部链接',
              },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'label',
                      label: '显示名称',
                      type: 'text',
                      required: true,
                      admin: {
                        width: '50%',
                        placeholder: '例如：首页 / 视频 / 日系写真',
                      },
                    },
                    {
                      name: 'linkType',
                      label: '链接类型',
                      type: 'select',
                      defaultValue: 'custom',
                      options: [
                        { label: '自定义链接', value: 'custom' },
                        { label: '站内分类', value: 'category' },
                      ],
                      admin: {
                        width: '30%',
                      },
                    },
                    {
                      name: 'openInNewTab',
                      label: '新窗口打开',
                      type: 'checkbox',
                      defaultValue: false,
                      admin: {
                        width: '20%',
                      },
                    },
                  ],
                },
                {
                  name: 'category',
                  label: '关联站内分类',
                  type: 'relationship',
                  relationTo: 'categories',
                  hasMany: false,
                  admin: {
                    condition: (_data, siblingData) => siblingData?.linkType === 'category',
                    description: '直接从分类集合选择，前台自动解析为 /<slug>',
                  },
                  validate: (value: unknown, { siblingData }: { siblingData?: Record<string, unknown> }) => {
                    if (siblingData?.linkType === 'category' && !value) {
                      return '请选择要关联的站内分类'
                    }
                    return true
                  },
                },
                {
                  name: 'href',
                  label: '跳转链接',
                  type: 'text',
                  admin: {
                    condition: (_data, siblingData) => (siblingData?.linkType || 'custom') !== 'category',
                    placeholder: '例如：/videos 或 /photos 或 https://...',
                  },
                  validate: (value: unknown, { siblingData }: { siblingData?: Record<string, unknown> }) => {
                    if ((siblingData?.linkType || 'custom') !== 'category') {
                      if (typeof value !== 'string' || !value.trim()) {
                        return '请填写跳转链接'
                      }
                    }
                    return true
                  },
                },
                {
                  name: 'children',
                  label: '二级子菜单（选填，留空则显示为普通单级菜单）',
                  type: 'array',
                  labels: {
                    singular: '二级子菜单',
                    plural: '二级子菜单',
                  },
                  fields: [
                    {
                      type: 'row',
                      fields: [
                        {
                          name: 'label',
                          label: '子菜单名称',
                          type: 'text',
                          required: true,
                          admin: {
                            width: '50%',
                            placeholder: '例如：日系写真 / 4K 精选',
                          },
                        },
                        {
                          name: 'linkType',
                          label: '链接类型',
                          type: 'select',
                          defaultValue: 'custom',
                          options: [
                            { label: '自定义链接', value: 'custom' },
                            { label: '站内分类', value: 'category' },
                          ],
                          admin: {
                            width: '30%',
                          },
                        },
                        {
                          name: 'openInNewTab',
                          label: '新窗口打开',
                          type: 'checkbox',
                          defaultValue: false,
                          admin: {
                            width: '20%',
                          },
                        },
                      ],
                    },
                    {
                      name: 'category',
                      label: '关联站内分类',
                      type: 'relationship',
                      relationTo: 'categories',
                      hasMany: false,
                      admin: {
                        condition: (_data, siblingData) => siblingData?.linkType === 'category',
                        description: '直接从分类集合选择，前台自动解析为 /<slug>',
                      },
                      validate: (value: unknown, { siblingData }: { siblingData?: Record<string, unknown> }) => {
                        if (siblingData?.linkType === 'category' && !value) {
                          return '请选择要关联的站内分类'
                        }
                        return true
                      },
                    },
                    {
                      name: 'href',
                      label: '跳转链接',
                      type: 'text',
                      admin: {
                        condition: (_data, siblingData) => (siblingData?.linkType || 'custom') !== 'category',
                        placeholder: '例如：/japanese',
                      },
                      validate: (value: unknown, { siblingData }: { siblingData?: Record<string, unknown> }) => {
                        if ((siblingData?.linkType || 'custom') !== 'category') {
                          if (typeof value !== 'string' || !value.trim()) {
                            return '请填写跳转链接'
                          }
                        }
                        return true
                      },
                    },
                  ],
                },
              ],
            },
            {
              name: 'mobileBottomNavItems',
              label: '移动端底部导航栏（留空显示默认 5 项：首页 / 视频 / 写真 / 文章 / 我的）',
              type: 'array',
              maxRows: 6,
              labels: {
                singular: '底部导航项',
                plural: '底部导航项',
              },
              admin: {
                description:
                  '自定义移动端底部 Tab 栏的名称、链接与内置图标（建议配置 4~5 项）；留空时自动回退默认 5 项（首页 / 视频 / 写真 / 文章 / 我的）',
              },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'label',
                      label: '显示名称',
                      type: 'text',
                      required: true,
                      admin: {
                        width: '40%',
                        placeholder: '例如：首页 / 视频 / 写真 / 我的',
                      },
                    },
                    {
                      name: 'linkType',
                      label: '链接类型',
                      type: 'select',
                      defaultValue: 'preset',
                      options: [
                        { label: '固定页面', value: 'preset' },
                        { label: '站内分类', value: 'category' },
                        { label: '自定义 URL', value: 'custom' },
                      ],
                      admin: {
                        width: '30%',
                      },
                    },
                    {
                      name: 'icon',
                      label: '内置图标',
                      type: 'select',
                      defaultValue: 'home',
                      options: [
                        { label: '首页 (Home)', value: 'home' },
                        { label: '视频 (Film)', value: 'film' },
                        { label: '写真 / 相机 (Camera)', value: 'camera' },
                        { label: '图集 / 图片 (Image)', value: 'image' },
                        { label: '文章 (FileText)', value: 'file-text' },
                        { label: '我的 / 用户 (User)', value: 'user' },
                        { label: '发现 / 指南针 (Compass)', value: 'compass' },
                        { label: '分类 / 文件夹 (Folder)', value: 'folder' },
                        { label: '合集 / 图层 (Layers)', value: 'layers' },
                        { label: '标签 (Hash)', value: 'hash' },
                        { label: '创作者 (Users)', value: 'users' },
                        { label: '会员 / 皇冠 (Crown)', value: 'crown' },
                        { label: '搜索 (Search)', value: 'search' },
                        { label: '关注 / 订阅 (Rss)', value: 'rss' },
                        { label: '热门 / 火焰 (Flame)', value: 'flame' },
                        { label: '精选 / 星星 (Star)', value: 'star' },
                        { label: '收藏 / 爱心 (Heart)', value: 'heart' },
                        { label: '链接 (Link)', value: 'link' },
                      ],
                      admin: {
                        width: '30%',
                      },
                    },
                  ],
                },
                {
                  name: 'presetPage',
                  label: '选择固定页面',
                  type: 'select',
                  defaultValue: 'home',
                  options: [
                    { label: '首页 (/)', value: 'home' },
                    { label: '视频 (/videos)', value: 'videos' },
                    { label: '写真 (/photos)', value: 'photosets' },
                    { label: '图集 (/photos)', value: 'galleries' },
                    { label: '文章 (/articles)', value: 'articles' },
                    { label: '发现 (/explore)', value: 'explore' },
                    { label: '合集 (/series)', value: 'series' },
                    { label: '全部分类 (/categories)', value: 'categories' },
                    { label: '标签 (/tags)', value: 'tags' },
                    { label: '创作者 (/creators)', value: 'creators' },
                    { label: '关注 (/following)', value: 'following' },
                    { label: '发布 (/submit)', value: 'submit' },
                    { label: '会员 (/vip)', value: 'vip' },
                    { label: '搜索 (/search)', value: 'search' },
                    { label: '我的 / 登录（已登录跳 /account，未登录跳 /login）', value: 'account' },
                  ],
                  admin: {
                    condition: (_data, siblingData) => (siblingData?.linkType || 'preset') === 'preset',
                  },
                  validate: (value: unknown, { siblingData }: { siblingData?: Record<string, unknown> }) => {
                    if ((siblingData?.linkType || 'preset') === 'preset' && !value) {
                      return '请选择固定页面'
                    }
                    return true
                  },
                },
                {
                  name: 'category',
                  label: '关联站内分类',
                  type: 'relationship',
                  relationTo: 'categories',
                  hasMany: false,
                  admin: {
                    condition: (_data, siblingData) => siblingData?.linkType === 'category',
                    description: '直接从分类集合选择，前台自动解析为 /<slug>',
                  },
                  validate: (value: unknown, { siblingData }: { siblingData?: Record<string, unknown> }) => {
                    if (siblingData?.linkType === 'category' && !value) {
                      return '请选择要关联的站内分类'
                    }
                    return true
                  },
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'href',
                      label: '自定义链接',
                      type: 'text',
                      admin: {
                        width: '75%',
                        condition: (_data, siblingData) => siblingData?.linkType === 'custom',
                        placeholder: '例如：/vip 或 /tags/4k 或 https://...',
                      },
                      validate: (value: unknown, { siblingData }: { siblingData?: Record<string, unknown> }) => {
                        if (siblingData?.linkType === 'custom') {
                          if (typeof value !== 'string' || !value.trim()) {
                            return '请填写自定义链接'
                          }
                        }
                        return true
                      },
                    },
                    {
                      name: 'openInNewTab',
                      label: '新窗口打开',
                      type: 'checkbox',
                      defaultValue: false,
                      admin: {
                        width: '25%',
                        condition: (_data, siblingData) => siblingData?.linkType === 'custom',
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: '首页推荐',
          description: '自定义前台首页主标题、简介文案、指定坑位人工推荐以及专题推荐横幅。',
          fields: [
            {
              type: 'collapsible',
              label: '首页指定坑位推荐（选填，留空自动回退现有自动逻辑）',
              admin: {
                initCollapsed: false,
                description:
                  '人工指定的内容优先按顺序渲染（仅展示已发布项，草稿或已删除项自动跳过），未填满的坑位自动按系统默认规则补齐，并严格跨区块去重。',
              },
              fields: [
                {
                  name: 'homeHeroVideo',
                  label: '首屏主推视频（单选）',
                  type: 'relationship',
                  relationTo: 'videos',
                  hasMany: false,
                  admin: {
                    description: '指定首页首屏左侧大图主推视频；留空则自动取置顶/最新视频',
                  },
                },
                {
                  name: 'homeHeroGalleries',
                  label: '首屏副推写真（最多 2 项）',
                  type: 'relationship',
                  relationTo: 'galleries',
                  hasMany: true,
                  maxRows: 2,
                  admin: {
                    description: '指定首页首屏右侧 2 个双联副推写真坑位；不足 2 项自动补齐',
                  },
                },
                {
                  name: 'homeFeaturedVideos',
                  label: '首页精选视频（多选）',
                  type: 'relationship',
                  relationTo: 'videos',
                  hasMany: true,
                  admin: {
                    description: '指定首页「精选视频」区块内容（按选择顺序展示最多 3 项，不足自动补齐，自动跳过首屏已展示视频）',
                  },
                },
                {
                  name: 'homeHotGalleries',
                  label: '首页热门写真（多选）',
                  type: 'relationship',
                  relationTo: 'galleries',
                  hasMany: true,
                  admin: {
                    description: '指定首页「热门写真」区块内容（按选择顺序展示最多 5 项：第 1 项为左侧主推画报 + 右侧 2×2 矩阵，不足自动补齐，自动跳过首屏已展示写真）',
                  },
                },
                {
                  name: 'homeFeaturedArticles',
                  label: '首页精选文章（多选）',
                  type: 'relationship',
                  relationTo: 'articles',
                  hasMany: true,
                  admin: {
                    description: '指定首页「专栏文章」区块内容（按选择顺序展示最多 5 项：第 1 项为左侧主推大图文章 + 右侧列表，不足自动补齐）',
                  },
                },
              ],
            },
            {
              name: 'heroTitle',
              label: '首页主标题',
              type: 'text',
              defaultValue: '视频、高清图集与深度文章',
            },
            {
              name: 'heroDescription',
              label: '首页简介文案',
              type: 'textarea',
              defaultValue: '一站式聚合多形态内容，支持 HLS 流媒体播放、全屏图集灯箱与移动端舒适阅读。',
            },
            {
              name: 'heroBanners',
              label: '首页推荐横幅 / 运营位（选填）',
              type: 'array',
              labels: {
                singular: '推荐横幅',
                plural: '推荐横幅',
              },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'enabled',
                      label: '启用该横幅',
                      type: 'checkbox',
                      defaultValue: true,
                      admin: {
                        width: '50%',
                        description: '取消勾选后前台暂时隐藏该推荐位，保留配置便于随时恢复',
                      },
                    },
                    {
                      name: 'openInNewTab',
                      label: '新窗口打开',
                      type: 'checkbox',
                      defaultValue: false,
                      admin: {
                        width: '50%',
                      },
                    },
                  ],
                },
                {
                  name: 'title',
                  label: '标题',
                  type: 'text',
                  required: true,
                },
                {
                  name: 'subtitle',
                  label: '副标题',
                  type: 'text',
                },
                {
                  name: 'badge',
                  label: '角标（如 精选 / 活动）',
                  type: 'text',
                },
                {
                  name: 'image',
                  label: '背景图',
                  type: 'upload',
                  relationTo: 'media',
                },
                {
                  name: 'link',
                  label: '跳转链接',
                  type: 'text',
                  required: true,
                  admin: {
                    placeholder: '例如：/vip 或 /videos/xxx 或 https://...',
                    description: '仅允许站内路径（以 / 开头）或完整网址（http:// / https://）',
                  },
                  validate: (value: unknown) => {
                    if (typeof value !== 'string' || !value.trim()) {
                      return '请填写跳转链接'
                    }
                    const trimmed = value.trim()
                    if (!/^(\/|https?:\/\/)/i.test(trimmed)) {
                      return '跳转链接必须以 /、http:// 或 https:// 开头'
                    }
                    return true
                  },
                },
              ],
            },
          ],
        },
        {
          label: 'SEO 与统计',
          description: '配置社交分享封面、搜索引擎站长验证、IndexNow 推送、官方社媒与第三方流量统计。',
          fields: [
            {
              type: 'collapsible',
              label: 'SEO、站长验证与官方社媒（选填）',
              admin: {
                initCollapsed: false,
              },
              fields: [
                {
                  name: 'seoDefaultImage',
                  label: '全站默认社交分享封面图',
                  type: 'upload',
                  relationTo: 'media',
                  admin: {
                    description:
                      '首页、频道页或未设置封面图的内容在微信 / Telegram / X 分享时显示的默认预览大图（建议 1200×630）',
                  },
                },
                {
                  name: 'seoDefaultDescription',
                  label: '全站默认 SEO 描述（Meta Description）',
                  type: 'textarea',
                  admin: {
                    placeholder: '留空时自动回退站点副标题；子页面未单独设置描述时自动使用此默认描述',
                    description: '建议 60~160 字，用于搜索引擎结果摘要与社交分享默认描述',
                  },
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'seoTitleSuffix',
                      label: '页面标题后缀',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '例如： - DCLILI（留空走默认「 · 站点名称」）',
                        description: '自动拼接在子页面标题末尾；留空时默认使用「 · 站点名称」',
                      },
                    },
                    {
                      name: 'seoNoindex',
                      label: '禁止搜索引擎收录（全站 noindex）',
                      type: 'checkbox',
                      defaultValue: false,
                      admin: {
                        width: '50%',
                        description: '开启后前台全站输出 robots: noindex, nofollow 且 /robots.txt 返回 Disallow: /；关闭时恢复正常收录与 sitemap 指向',
                      },
                    },
                  ],
                },
                {
                  name: 'seoDefaultKeywords',
                  label: '全站默认 SEO 关键词（逗号分隔）',
                  type: 'text',
                  admin: {
                    placeholder: '例如：高清写真, 4K视频, 人像摄影, 精品图集',
                  },
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'googleSiteVerification',
                      label: 'Google 站长验证码',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '填写 meta 标签中的 content 值',
                      },
                    },
                    {
                      name: 'bingSiteVerification',
                      label: '必应（Bing）站长验证码',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '填写 msvalidate.01 的 content 值',
                      },
                    },
                  ],
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'baiduSiteVerification',
                      label: '百度搜索资源平台验证码',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '填写 baidu-site-verification 的 content 值',
                      },
                    },
                    {
                      name: 'yandexSiteVerification',
                      label: 'Yandex 站长验证码',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '填写 yandex-verification 的 content 值',
                      },
                    },
                  ],
                },
                {
                  name: 'indexNowKey',
                  label: 'IndexNow 实时推送密钥（Bing / Yandex / DuckDuckGo）',
                  type: 'text',
                  admin: {
                    placeholder: '填写 8~128 位字母/数字/连字符（如 dclili-indexnow-2026a1b2）',
                    description: '填写后系统自动在 /indexnow-key.txt 托管密钥，并在发布/更新内容时秒级推送给搜索引擎',
                  },
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'twitterHandle',
                      label: '官方 X（Twitter）账号',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '例如：@dclili_official',
                        description: '用于 X 分享大图卡片署名及结构化数据绑定',
                      },
                    },
                    {
                      name: 'telegramChannel',
                      label: '官方 Telegram 频道',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '例如：@dclili_channel',
                        description: '用于 Telegram 转发卡片显示频道来源',
                      },
                    },
                  ],
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'instagramUrl',
                      label: '官方 Instagram 主页或用户名',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '例如：https://www.instagram.com/dclili/ 或 @dclili',
                      },
                    },
                    {
                      name: 'socialOtherUrls',
                      label: '其他官方社媒链接（逗号分隔，选填）',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '例如：Threads / YouTube / GitHub 主页链接',
                      },
                    },
                  ],
                },
              ],
            },
            {
              type: 'collapsible',
              label: '访问统计配置（GA4 / Umami / Clarity / 百度 / Cloudflare，选填）',
              admin: {
                initCollapsed: true,
              },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'umamiScriptUrl',
                      label: 'Umami 脚本地址',
                      type: 'text',
                      admin: {
                        width: '60%',
                        placeholder: '例如：https://umami.example.com/script.js',
                      },
                    },
                    {
                      name: 'umamiWebsiteId',
                      label: 'Umami 站点 ID',
                      type: 'text',
                      admin: {
                        width: '40%',
                        placeholder: '填写 UUID',
                      },
                    },
                  ],
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'googleAnalyticsId',
                      label: 'Google Analytics 4 衡量 ID',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '例如：G-XXXXXXXXXX',
                      },
                    },
                    {
                      name: 'cloudflareBeaconToken',
                      label: 'Cloudflare 统计令牌（Beacon Token）',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '填写 Cloudflare Insights Token',
                      },
                    },
                  ],
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'clarityProjectId',
                      label: 'Microsoft Clarity 项目 ID（免费热力图/录屏）',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '例如：abc123def4',
                      },
                    },
                    {
                      name: 'baiduTongjiId',
                      label: '百度统计站点 ID（hm.js? 后的 32 位哈希）',
                      type: 'text',
                      admin: {
                        width: '50%',
                        placeholder: '例如：a1b2c3d4e5f6...（32位十六进制）',
                      },
                    },
                  ],
                },
              ],
            },
            {
              type: 'collapsible',
              label: '自定义 robots.txt 与页面代码注入（高级，选填）',
              admin: {
                initCollapsed: true,
              },
              fields: [
                {
                  name: 'customRobotsTxt',
                  label: '自定义 robots.txt 规则（留空沿用系统默认规则）',
                  type: 'textarea',
                  admin: {
                    placeholder: 'User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: https://your-domain.com/sitemap.xml',
                    description: '保存后立即在 /robots.txt 生效；若上方开启了全站 noindex，则仍优先输出 Disallow: /',
                  },
                },
                {
                  name: 'customHeadCode',
                  label: '自定义 <head> 注入代码（选填）',
                  type: 'textarea',
                  admin: {
                    placeholder: '例如：<meta name="xxx" content="yyy" /> 或 <link ... /> / <script ...></script>',
                    description: '仅解析合法的 <meta>、<link>、<style>、<script> 标签并注入前台 <head>',
                  },
                },
                {
                  name: 'customBodyEndCode',
                  label: '自定义 </body> 前注入代码（选填）',
                  type: 'textarea',
                  admin: {
                    placeholder: '例如：第三方客服或统计 <script> / <noscript> 代码',
                    description: '仅解析合法的 <script>、<style>、<noscript> 标签并注入前台 </body> 前',
                  },
                },
              ],
            },
            {
              name: 'siteSeoToolsPanel',
              type: 'ui',
              admin: {
                components: {
                  Field: '/components/payload/SiteSeoToolsField#SiteSeoToolsField',
                },
              },
            },
          ],
        },
        {
          label: '图片与导入',
          description: '控制图片上传与批量导入时的 WebP 压缩、最大分辨率以及源包清理策略。',
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'imageAutoCompress',
                  label: '启用上传与批量导入自动压缩',
                  type: 'checkbox',
                  defaultValue: true,
                  access: {
                    read: isAdminField,
                  },
                  admin: {
                    width: '34%',
                    description: '自动转为轻量 WebP 并限制超大分辨率（GIF 动图自动跳过）',
                  },
                },
                {
                  name: 'imageKeepOriginal',
                  label: '压缩后保留未压缩原图备份',
                  type: 'checkbox',
                  defaultValue: false,
                  access: {
                    read: isAdminField,
                  },
                  admin: {
                    width: '33%',
                    description: '开启后原图归档到服务器 ./media-originals/ 目录；关闭则不保留原图，最省硬盘',
                  },
                },
                {
                  name: 'deleteImportArchiveAfterSuccess',
                  label: '导入成功后自动删除源压缩包',
                  type: 'checkbox',
                  defaultValue: true,
                  access: {
                    read: isAdminField,
                  },
                  admin: {
                    width: '33%',
                    description: '浏览器上传的压缩包始终自动清理；开启后服务器 ./imports 中的源压缩包导入成功也会自动删除',
                  },
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'imageMaxDimension',
                  label: '压缩后最大长边像素（800 ~ 4096）',
                  type: 'number',
                  defaultValue: 2400,
                  min: 800,
                  max: 4096,
                  access: {
                    read: isAdminField,
                  },
                  admin: {
                    width: '50%',
                    description: '推荐 1920 或 2400；小于该尺寸的图片不会被放大',
                  },
                },
                {
                  name: 'imageWebpQuality',
                  label: 'WebP 压缩画质（50 ~ 95）',
                  type: 'number',
                  defaultValue: 80,
                  min: 50,
                  max: 95,
                  access: {
                    read: isAdminField,
                  },
                  admin: {
                    width: '50%',
                    description: '数值越小体积越小、加载越快；推荐 75 ~ 82',
                  },
                },
              ],
            },
            {
              name: 'bulkImportDuplicateStrategy',
              label: '批量导入去重策略',
              type: 'select',
              defaultValue: 'skip',
              access: {
                read: isAdminField,
              },
              options: [
                { label: '跳过已存在（skip，推荐）', value: 'skip' },
                { label: '覆盖更新（overwrite）', value: 'overwrite' },
              ],
              admin: {
                isClearable: false,
                description: '批量导入图集或视频时遇到同名/同 Slug（或同视频链接）记录的处理方式：默认跳过防止产生重复内容，选「覆盖更新」则更新原记录',
              },
            },
          ],
        },
        {
          label: '站内通知与发信',
          description: '群发全站/VIP/普通会员站内通知，以及发信通道测试（无需点击顶部保存按钮）。',
          fields: [
            {
              name: 'siteNotifyToolsPanel',
              type: 'ui',
              admin: {
                components: {
                  Field: '/components/payload/SiteNotifyToolsField#SiteNotifyToolsField',
                },
              },
            },
          ],
        },
      ],
    },
  ],
}
