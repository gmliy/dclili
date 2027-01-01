import type { GlobalConfig } from 'payload'

import { isAdmin } from '../access/roles'
import { invalidateIntegrationsCache } from '../lib/integrations'
import { syncRuntimeS3FromDoc } from '../lib/s3Presign'
import { encryptSecret } from '../lib/secretVault'

const SECRET_FIELDS = [
  'resendApiKey',
  'smtpPass',
  'stripeSecretKey',
  'stripeWebhookSecret',
  'epayKey',
  'turnstileSecretKey',
  's3SecretAccessKey',
] as const

/**
 * 全部可写字段清单。globals 更新是「整文档覆盖」语义：任何一次保存请求若缺少某些字段
 * （跨 Tab 提交不完整、旧版前端、第三方 REST 客户端部分更新），缺失字段会被默认值/空值覆写，
 * 导致「加密私钥仍在、明文字段丢失」的偶发数据丢失（审计日志可见 smtpHost/smtpUser/turnstileSiteKey
 * 被写成空串、启用开关被写成 false）。此清单用于 beforeChange 合并保护：
 * 请求未携带的字段一律沿用数据库原值，显式传入的值（含空串=主动清空）照常写入。
 */
const ALL_MUTABLE_FIELDS = [
  'emailEnabled',
  'smtpFrom',
  'resendApiKey',
  'smtpHost',
  'smtpPort',
  'smtpSecure',
  'smtpUser',
  'smtpPass',
  'stripeEnabled',
  'stripeSecretKey',
  'stripeWebhookSecret',
  'epayEnabled',
  'epayApiUrl',
  'epayPid',
  'epayKey',
  'turnstileEnabled',
  'turnstileSiteKey',
  'turnstileSecretKey',
  's3Enabled',
  's3Bucket',
  's3Region',
  's3Endpoint',
  's3AccessKeyId',
  's3SecretAccessKey',
  's3PublicUrl',
  's3SignedUrls',
  's3SignedUrlTtl',
] as const

export const SystemIntegrations: GlobalConfig = {
  slug: 'system-integrations',
  label: '服务集成',
  admin: {
    group: '系统管理',
    description:
      '统一管理邮件发信、在线支付、人机验证与对象存储密钥，支持上方一键测试服务连通性。所有密钥字段在服务端自动 AES-256-GCM 加密入库，页面已隐藏密文；留空保持原值不变。',
  },
  access: {
    read: isAdmin,
    update: isAdmin,
  },
  hooks: {
    beforeChange: [
      ({ data, originalDoc }) => {
        if (!data || typeof data !== 'object') return data
        const next = { ...data } as Record<string, unknown>
        // 合并保护：本次请求未携带的字段沿用数据库原值，避免跨 Tab / 部分更新覆盖丢失
        const prev = (originalDoc || {}) as Record<string, unknown>
        for (const field of ALL_MUTABLE_FIELDS) {
          if (next[field] === undefined && prev[field] !== undefined) {
            next[field] = prev[field]
          }
        }
        for (const field of SECRET_FIELDS) {
          if (typeof next[field] === 'string') {
            const trimmed = (next[field] as string).trim()
            // 留空 = 主动清除（EncryptedSecretField「清除密钥」）；已加密值原样保留，避免二次加密
            next[field] = trimmed ? encryptSecret(trimmed) : ''
          }
        }
        return next
      },
    ],
    afterChange: [
      ({ doc }) => {
        invalidateIntegrationsCache()
        syncRuntimeS3FromDoc(doc as Record<string, unknown> | null)
      },
    ],
  },
  fields: [
    {
      name: 'integrationsTestBar',
      type: 'ui',
      admin: {
        components: {
          Field: '/components/payload/IntegrationsTestField#IntegrationsTestField',
        },
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: '邮件发信',
          description: '配置 SMTP 或 Resend 邮件服务，用于新用户注册邮箱验证、找回密码与系统通知，保存即时生效。',
          fields: [
            {
              name: 'emailEnabled',
              label: '启用后台邮件配置（关闭则仅使用服务器 .env）',
              type: 'checkbox',
              defaultValue: true,
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'smtpFrom',
                  label: '发件人邮箱地址（From）',
                  type: 'text',
                  admin: {
                    width: '50%',
                    placeholder: '例如：DCLILI <noreply@dclili.com>',
                    description: '建议与下方 SMTP 用户名保持一致，避免被邮局拒信',
                  },
                },
                {
                  name: 'resendApiKey',
                  label: 'Resend API 密钥（选填，填写后优先走 Resend）',
                  type: 'text',
                  admin: {
                    width: '50%',
                    placeholder: 're_xxxxxxxx',
                    components: {
                      Field: '/components/payload/EncryptedSecretField#EncryptedSecretField',
                    },
                  },
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'smtpHost',
                  label: 'SMTP 服务器地址',
                  type: 'text',
                  admin: {
                    width: '42%',
                    placeholder: '例如：smtp.qq.com / smtp.gmail.com',
                  },
                },
                {
                  name: 'smtpPort',
                  label: 'SMTP 端口',
                  type: 'number',
                  defaultValue: 465,
                  admin: {
                    width: '22%',
                  },
                },
                {
                  name: 'smtpSecure',
                  label: '加密传输模式',
                  type: 'select',
                  defaultValue: 'auto',
                  options: [
                    { label: '自动（465 开 SSL）', value: 'auto' },
                    { label: '强制 SSL/TLS (465)', value: 'true' },
                    { label: 'STARTTLS / 非 SSL (587)', value: 'false' },
                  ],
                  admin: {
                    width: '36%',
                  },
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'smtpUser',
                  label: 'SMTP 登录账号 / 邮箱',
                  type: 'text',
                  admin: { width: '50%' },
                },
                {
                  name: 'smtpPass',
                  label: 'SMTP 密码 / 授权码（加密存储）',
                  type: 'text',
                  admin: {
                    width: '50%',
                    description: 'QQ / 163 邮箱请填写客户端授权码，Gmail 请填写应用专用密码',
                    components: {
                      Field: '/components/payload/EncryptedSecretField#EncryptedSecretField',
                    },
                  },
                },
              ],
            },
          ],
        },
        {
          label: '在线支付',
          description: '配置 Stripe 国际卡支付与易支付（支付宝 / 微信），保存后即时生效。',
          fields: [
            {
              name: 'stripeEnabled',
              label: '启用 Stripe 在线支付',
              type: 'checkbox',
              defaultValue: true,
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'stripeSecretKey',
                  label: 'Stripe 服务端私钥（Secret Key，加密存储）',
                  type: 'text',
                  admin: {
                    width: '50%',
                    placeholder: 'sk_live_... 或 sk_test_...',
                    components: {
                      Field: '/components/payload/EncryptedSecretField#EncryptedSecretField',
                    },
                  },
                },
                {
                  name: 'stripeWebhookSecret',
                  label: 'Stripe 回调签名密钥（Webhook Secret，加密存储）',
                  type: 'text',
                  admin: {
                    width: '50%',
                    placeholder: 'whsec_...',
                    components: {
                      Field: '/components/payload/EncryptedSecretField#EncryptedSecretField',
                    },
                  },
                },
              ],
            },
            {
              name: 'epayEnabled',
              label: '启用易支付（支付宝 / 微信）',
              type: 'checkbox',
              defaultValue: true,
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'epayApiUrl',
                  label: '易支付网关地址',
                  type: 'text',
                  admin: { width: '40%', placeholder: '例如：https://pay.example.com' },
                },
                {
                  name: 'epayPid',
                  label: '商户编号（PID）',
                  type: 'text',
                  admin: { width: '25%' },
                },
                {
                  name: 'epayKey',
                  label: '商户密钥（KEY，加密存储）',
                  type: 'text',
                  admin: {
                    width: '35%',
                    components: {
                      Field: '/components/payload/EncryptedSecretField#EncryptedSecretField',
                    },
                  },
                },
              ],
            },
          ],
        },
        {
          label: '人机验证',
          description: '配置 Cloudflare Turnstile 防刷人机验证，保护登录、注册与找回密码接口，保存即时生效。',
          fields: [
            {
              name: 'turnstileEnabled',
              label: '启用 Cloudflare Turnstile 人机验证',
              type: 'checkbox',
              defaultValue: true,
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'turnstileSiteKey',
                  label: '前台站点公钥（Site Key）',
                  type: 'text',
                  admin: { width: '50%', placeholder: '0x4AAAAAAA...' },
                },
                {
                  name: 'turnstileSecretKey',
                  label: '服务端私钥（Secret Key，加密存储）',
                  type: 'text',
                  admin: {
                    width: '50%',
                    placeholder: '0x4AAAAAAA...',
                    components: {
                      Field: '/components/payload/EncryptedSecretField#EncryptedSecretField',
                    },
                  },
                },
              ],
            },
          ],
        },
        {
          label: '对象存储',
          description: '配置 AWS S3 / Cloudflare R2 / MinIO 媒体存储与 CDN；修改存储桶或端点后需重启服务生效。',
          fields: [
            {
              name: 's3Enabled',
              label: '启用 S3 / Cloudflare R2 对象存储',
              type: 'checkbox',
              defaultValue: false,
              admin: {
                description:
                  '若包含 VIP 或登录专属图片，请勿将私有桶绑定公开 CDN 域名（公开 CDN 域名留空并开启私有预签名链接）。',
              },
            },
            {
              type: 'row',
              fields: [
                {
                  name: 's3Bucket',
                  label: '存储桶名称（Bucket）',
                  type: 'text',
                  admin: { width: '40%' },
                },
                {
                  name: 's3Region',
                  label: '存储区域（Region）',
                  type: 'text',
                  defaultValue: 'auto',
                  admin: { width: '20%', placeholder: 'auto' },
                },
                {
                  name: 's3Endpoint',
                  label: '对象存储接口地址（Endpoint，R2/MinIO 必填）',
                  type: 'text',
                  admin: { width: '40%', placeholder: 'https://<account>.r2.cloudflarestorage.com' },
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 's3AccessKeyId',
                  label: '访问密钥 ID（Access Key）',
                  type: 'text',
                  admin: { width: '50%' },
                },
                {
                  name: 's3SecretAccessKey',
                  label: '私有访问密钥（Secret Key，加密存储）',
                  type: 'text',
                  admin: {
                    width: '50%',
                    components: {
                      Field: '/components/payload/EncryptedSecretField#EncryptedSecretField',
                    },
                  },
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 's3PublicUrl',
                  label: '公开 CDN 域名（选填，私密内容请留空）',
                  type: 'text',
                  admin: { width: '50%', placeholder: 'https://cdn.dclili.com' },
                },
                {
                  name: 's3SignedUrls',
                  label: '启用私有预签名临时访问链接',
                  type: 'checkbox',
                  defaultValue: false,
                  admin: { width: '25%' },
                },
                {
                  name: 's3SignedUrlTtl',
                  label: '签名有效期（秒）',
                  type: 'number',
                  defaultValue: 900,
                  min: 60,
                  max: 86400,
                  admin: { width: '25%' },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
}
