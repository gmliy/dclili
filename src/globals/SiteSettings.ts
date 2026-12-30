import type { GlobalConfig } from 'payload'

import { isAdmin } from '../access/roles'
import { resolveUmamiConfig } from '../lib/analyticsConfig'
import { invalidateSiteSettingsCache } from '../lib/runtimeCache'

export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  label: '站点设置',
  admin: {
    group: '系统管理',
    description: '按功能分栏管理全站基础信息、注册安全、公告导航、首页推荐、SEO 统计与图片压缩策略，保存后即时生效。',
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
          ],
        },
        {
          label: '注册与审核',
          description: '控制新用户注册入口、注册邮箱验证强制策略以及评论审核开关。',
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
                    description: '取消勾选后，前台 /register 将暂停新用户注册（不影响已有用户登录）',
                  },
                },
                {
                  name: 'requireEmailVerification',
                  label: '新用户注册需验证邮箱',
                  type: 'checkbox',
                  defaultValue: false,
                  admin: {
                    width: '33%',
                    description: '开启前请先在「服务与密钥设置 → 邮件发信」配置并测通发信通道；不影响老用户与管理员',
                  },
                },
                {
                  name: 'commentRequireApproval',
                  label: '新评论需管理员审核后展示',
                  type: 'checkbox',
                  defaultValue: false,
                  admin: {
                    width: '33%',
                    description: '勾选后，普通用户发表的评论需在「评论管理」审核通过才会公开显示',
                  },
                },
              ],
            },
          ],
        },
        {
          label: '公告与导航',
          description: '配置前台顶部全站公告横幅与顶部自定义导航菜单。',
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
                    width: '20%',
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
                    width: '30%',
                  },
                },
                {
                  name: 'announcementExpiresAt',
                  label: '公告自动下线时间（选填）',
                  type: 'date',
                  admin: {
                    width: '50%',
                    date: {
                      pickerAppearance: 'dayAndTime',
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
              label: '顶部自定义导航菜单（留空显示默认：首页 / 视频 / 写真 / 图集 / 文章）',
              type: 'array',
              labels: {
                singular: '导航菜单项',
                plural: '导航菜单项',
              },
              admin: {
                description:
                  '可自由增删、改名或拖拽排序；支持站内路径（如 /videos、/categories/你的栏目、/tags/某标签、/vip）或外部链接',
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
                        placeholder: '例如：首页 / 视频 / 日系写真',
                      },
                    },
                    {
                      name: 'href',
                      label: '跳转链接',
                      type: 'text',
                      required: true,
                      admin: {
                        width: '45%',
                        placeholder: '例如：/videos 或 /categories/portrait',
                      },
                    },
                    {
                      name: 'openInNewTab',
                      label: '新窗口打开',
                      type: 'checkbox',
                      defaultValue: false,
                      admin: {
                        width: '15%',
                      },
                    },
                  ],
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
                            width: '40%',
                            placeholder: '例如：日系写真 / 4K 精选',
                          },
                        },
                        {
                          name: 'href',
                          label: '跳转链接',
                          type: 'text',
                          required: true,
                          admin: {
                            width: '45%',
                            placeholder: '例如：/categories/japanese',
                          },
                        },
                        {
                          name: 'openInNewTab',
                          label: '新窗口打开',
                          type: 'checkbox',
                          defaultValue: false,
                          admin: {
                            width: '15%',
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: '首页与运营位',
          description: '自定义前台首页主标题、简介文案以及轮播推荐运营横幅。',
          fields: [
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
                    placeholder: '例如：/vip 或 /videos/xxx',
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
                  admin: {
                    width: '50%',
                    description: '数值越小体积越小、加载越快；推荐 75 ~ 82',
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
}
