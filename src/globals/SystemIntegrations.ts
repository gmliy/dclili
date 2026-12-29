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

export const SystemIntegrations: GlobalConfig = {
  slug: 'system-integrations',
  label: '服务与密钥设置',
  admin: {
    group: '系统管理',
    description:
      '仅管理员可读写。所有密钥字段在服务端自动 AES-256-GCM 加密后入库；留空字段自动回退读取服务器 .env 环境变量。推荐使用「运营工具箱 → 服务集成」面板进行可视化配置与连通性测试。',
  },
  access: {
    read: isAdmin,
    update: isAdmin,
  },
  hooks: {
    beforeChange: [
      ({ data }) => {
        if (!data || typeof data !== 'object') return data
        const next = { ...data } as Record<string, unknown>
        for (const field of SECRET_FIELDS) {
          if (typeof next[field] === 'string') {
            const trimmed = (next[field] as string).trim()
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
      type: 'collapsible',
      label: '邮件发信（SMTP / Resend，保存即时生效）',
      admin: { initCollapsed: false },
      fields: [
        {
          name: 'emailEnabled',
          label: '启用后台邮件配置（关闭则仅使用 .env）',
          type: 'checkbox',
          defaultValue: true,
        },
        {
          type: 'row',
          fields: [
            {
              name: 'smtpFrom',
              label: '发件人地址 (From)',
              type: 'text',
              admin: {
                width: '50%',
                placeholder: '例如：DCLILI <noreply@dclili.com>',
              },
            },
            {
              name: 'resendApiKey',
              label: 'Resend API Key（选填，填写后优先走 Resend）',
              type: 'text',
              admin: {
                width: '50%',
                placeholder: 're_xxxxxxxx',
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
                width: '45%',
                placeholder: '例如：smtp.qq.com / smtp.gmail.com',
              },
            },
            {
              name: 'smtpPort',
              label: 'SMTP 端口',
              type: 'number',
              defaultValue: 465,
              admin: {
                width: '25%',
              },
            },
            {
              name: 'smtpSecure',
              label: 'TLS/SSL 模式',
              type: 'select',
              defaultValue: 'auto',
              options: [
                { label: '自动（465 开启 SSL）', value: 'auto' },
                { label: '强制 SSL/TLS', value: 'true' },
                { label: 'STARTTLS / 非 SSL', value: 'false' },
              ],
              admin: {
                width: '30%',
              },
            },
          ],
        },
        {
          type: 'row',
          fields: [
            {
              name: 'smtpUser',
              label: 'SMTP 用户名 / 邮箱',
              type: 'text',
              admin: { width: '50%' },
            },
            {
              name: 'smtpPass',
              label: 'SMTP 密码 / 授权码（加密存储）',
              type: 'text',
              admin: { width: '50%' },
            },
          ],
        },
      ],
    },
    {
      type: 'collapsible',
      label: '支付渠道（Stripe / 易支付，保存即时生效）',
      admin: { initCollapsed: false },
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
              label: 'Stripe Secret Key（加密存储）',
              type: 'text',
              admin: { width: '50%', placeholder: 'sk_live_... 或 sk_test_...' },
            },
            {
              name: 'stripeWebhookSecret',
              label: 'Stripe Webhook Secret（加密存储）',
              type: 'text',
              admin: { width: '50%', placeholder: 'whsec_...' },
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
              label: '商户 ID (PID)',
              type: 'text',
              admin: { width: '25%' },
            },
            {
              name: 'epayKey',
              label: '商户密钥 (KEY，加密存储)',
              type: 'text',
              admin: { width: '35%' },
            },
          ],
        },
      ],
    },
    {
      type: 'collapsible',
      label: '人机验证（Cloudflare Turnstile，保存即时生效）',
      admin: { initCollapsed: true },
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
              label: 'Turnstile Site Key（前台公钥）',
              type: 'text',
              admin: { width: '50%', placeholder: '0x4AAAAAAA...' },
            },
            {
              name: 'turnstileSecretKey',
              label: 'Turnstile Secret Key（服务端私钥，加密存储）',
              type: 'text',
              admin: { width: '50%', placeholder: '0x4AAAAAAA...' },
            },
          ],
        },
      ],
    },
    {
      type: 'collapsible',
      label: '对象存储与 CDN（AWS S3 / Cloudflare R2，修改存储桶/端点后需重启服务生效）',
      admin: { initCollapsed: true },
      fields: [
        {
          name: 's3Enabled',
          label: '启用 S3 / Cloudflare R2 对象存储',
          type: 'checkbox',
          defaultValue: false,
          admin: {
            description:
              '若包含 VIP 或登录专属图片，请勿将私有桶绑定公开 CDN 域名（s3PublicUrl 留空并开启私有预签名 URL）。',
          },
        },
        {
          type: 'row',
          fields: [
            {
              name: 's3Bucket',
              label: '存储桶名称 (Bucket)',
              type: 'text',
              admin: { width: '40%' },
            },
            {
              name: 's3Region',
              label: '区域 (Region)',
              type: 'text',
              defaultValue: 'auto',
              admin: { width: '20%', placeholder: 'auto' },
            },
            {
              name: 's3Endpoint',
              label: 'S3 Endpoint（R2/MinIO 必填）',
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
              label: 'Access Key ID',
              type: 'text',
              admin: { width: '50%' },
            },
            {
              name: 's3SecretAccessKey',
              label: 'Secret Access Key（加密存储）',
              type: 'text',
              admin: { width: '50%' },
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
}
