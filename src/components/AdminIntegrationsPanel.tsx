'use client'

import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  CreditCard,
  Info,
  Loader2,
  Mail,
  RefreshCw,
  Save,
  Send,
  Shield,
  Trash2,
} from 'lucide-react'
import React, { useCallback, useEffect, useState } from 'react'

const SMTP_PRESETS: Array<{
  label: string
  host: string
  port: number
  secure: 'auto' | 'true' | 'false'
}> = [
  { label: 'QQ 邮箱', host: 'smtp.qq.com', port: 465, secure: 'true' },
  { label: '163 邮箱', host: 'smtp.163.com', port: 465, secure: 'true' },
  { label: 'Gmail', host: 'smtp.gmail.com', port: 465, secure: 'true' },
  { label: '阿里企业邮', host: 'smtp.qiye.aliyun.com', port: 465, secure: 'true' },
  { label: 'Outlook / 365', host: 'smtp.office365.com', port: 587, secure: 'false' },
]

type SecretKey =
  | 'resendApiKey'
  | 'smtpPass'
  | 'stripeSecretKey'
  | 'stripeWebhookSecret'
  | 'epayKey'
  | 'turnstileSecretKey'
  | 's3SecretAccessKey'

type IntegrationResponse = {
  ok: boolean
  serverUrl: string
  callbacks: {
    stripeWebhookUrl: string
    epayNotifyUrl: string
  }
  status: {
    email: { configured: boolean; provider: string; source: 'admin' | 'env' | 'none' }
    stripe: { configured: boolean; source: 'admin' | 'env' | 'none' }
    epay: { configured: boolean; source: 'admin' | 'env' | 'none' }
    turnstile: { configured: boolean; source: 'admin' | 'env' | 'none' }
    s3: { configured: boolean; source: 'admin' | 'env' | 'none'; restartRequired: boolean }
  }
  values: {
    emailEnabled: boolean
    smtpFrom: string
    smtpHost: string
    smtpPort: number
    smtpSecure: 'auto' | 'true' | 'false'
    smtpUser: string
    stripeEnabled: boolean
    epayEnabled: boolean
    epayApiUrl: string
    epayPid: string
    turnstileEnabled: boolean
    turnstileSiteKey: string
    s3Enabled: boolean
    s3Bucket: string
    s3Region: string
    s3Endpoint: string
    s3AccessKeyId: string
    s3PublicUrl: string
    s3SignedUrls: boolean
    s3SignedUrlTtl: number
  }
  secrets: Record<SecretKey, { configured: boolean; masked: string }>
}

const EMPTY_SECRETS: Record<SecretKey, string> = {
  resendApiKey: '',
  smtpPass: '',
  stripeSecretKey: '',
  stripeWebhookSecret: '',
  epayKey: '',
  turnstileSecretKey: '',
  s3SecretAccessKey: '',
}

function StatusBadge({
  configured,
  source,
  extra,
}: {
  configured: boolean
  source: 'admin' | 'env' | 'none'
  extra?: string
}) {
  const label = !configured
    ? '未配置'
    : source === 'admin'
      ? `后台已生效${extra ? ` · ${extra}` : ''}`
      : `环境变量生效${extra ? ` · ${extra}` : ''}`
  return (
    <span
      className="inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-medium"
      style={{
        backgroundColor: configured ? 'var(--success-soft)' : 'var(--surface-subtle)',
        borderColor: configured ? 'var(--success)' : 'var(--border)',
        color: configured ? 'var(--success)' : 'var(--text-muted)',
      }}
    >
      {label}
    </span>
  )
}

type IntegrationSection = 'email' | 'payment' | 'turnstile' | 'storage'

type InlineTestResult = {
  ok: boolean
  title: string
  detail: string
}

export function AdminIntegrationsPanel({
  onMessage,
}: {
  onMessage: (type: 'ok' | 'err', text: string) => void
}) {
  const [activeSection, setActiveSection] = useState<IntegrationSection>('email')
  const [data, setData] = useState<IntegrationResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [verifyingEmail, setVerifyingEmail] = useState(false)
  const [testingEmail, setTestingEmail] = useState(false)
  const [testingS3, setTestingS3] = useState(false)
  const [testTo, setTestTo] = useState('')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [emailResult, setEmailResult] = useState<InlineTestResult | null>(null)
  const [s3Result, setS3Result] = useState<InlineTestResult | null>(null)

  const [values, setValues] = useState<IntegrationResponse['values'] | null>(null)
  const [secretInputs, setSecretInputs] = useState<Record<SecretKey, string>>(EMPTY_SECRETS)
  const [clearSecrets, setClearSecrets] = useState<SecretKey[]>([])

  const hasUnsavedChanges = Boolean(
    data &&
      values &&
      (JSON.stringify(values) !== JSON.stringify(data.values) ||
        clearSecrets.length > 0 ||
        Object.values(secretInputs).some((v) => v.trim().length > 0)),
  )

  const loadConfig = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    try {
      const res = await fetch('/site-api/admin/integrations', { cache: 'no-store', signal })
      const json = (await res.json().catch(() => ({}))) as IntegrationResponse & { error?: string }
      if (signal?.aborted) return
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '加载服务集成配置失败')
        return
      }
      setData(json)
      setValues(json.values)
      setSecretInputs(EMPTY_SECRETS)
      setClearSecrets([])
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) return
      onMessage('err', '网络异常，无法加载服务集成配置')
    } finally {
      if (!signal?.aborted) {
        setLoading(false)
      }
    }
  }, [onMessage])

  useEffect(() => {
    const controller = new AbortController()
    void loadConfig(controller.signal)
    return () => controller.abort()
  }, [loadConfig])

  const saveConfigInternal = async (silentOk = false): Promise<boolean> => {
    if (!values) return false
    setSaving(true)
    try {
      const res = await fetch('/site-api/admin/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          values,
          secrets: secretInputs,
          clearSecrets,
        }),
      })
      const json = (await res.json().catch(() => ({}))) as IntegrationResponse & {
        error?: string
        message?: string
      }
      if (!res.ok || !json.ok) {
        onMessage('err', json.error || '保存失败')
        return false
      }
      setData(json)
      setValues(json.values)
      setSecretInputs(EMPTY_SECRETS)
      setClearSecrets([])
      if (!silentOk) {
        onMessage('ok', json.message || '配置已保存')
      }
      return true
    } catch {
      onMessage('err', '网络异常，保存失败')
      return false
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!values || saving) return
    await saveConfigInternal(false)
  }

  const handleVerifyEmail = async () => {
    if (verifyingEmail || saving) return
    setEmailResult(null)
    if (hasUnsavedChanges) {
      const saved = await saveConfigInternal(true)
      if (!saved) return
    }
    setVerifyingEmail(true)
    try {
      const res = await fetch('/site-api/admin/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify_email' }),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || !json.ok) {
        const errText = json.error || json.message || '发信连接校验失败'
        setEmailResult({ ok: false, title: '发信通道连接失败', detail: errText })
        onMessage('err', errText)
        return
      }
      const okText = json.message || '发信连接验证通过'
      setEmailResult({ ok: true, title: '发信连接校验通过', detail: okText })
      onMessage('ok', okText)
    } catch {
      const errText = '网络异常，发信连接校验失败'
      setEmailResult({ ok: false, title: '发信通道连接失败', detail: errText })
      onMessage('err', errText)
    } finally {
      setVerifyingEmail(false)
    }
  }

  const handleTestEmail = async () => {
    if (testingEmail || saving) return
    setEmailResult(null)
    if (hasUnsavedChanges) {
      const saved = await saveConfigInternal(true)
      if (!saved) return
    }
    setTestingEmail(true)
    try {
      const res = await fetch('/site-api/admin/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_email', testTo: testTo.trim() }),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || !json.ok) {
        const errText = json.error || '测试邮件发送失败'
        setEmailResult({ ok: false, title: '测试邮件发送失败', detail: errText })
        onMessage('err', errText)
        return
      }
      const okText = json.message || '测试邮件已发送'
      setEmailResult({
        ok: true,
        title: '测试邮件已投递',
        detail: `${okText}。请检查目标邮箱收件箱，若 1 分钟内未收到请同时查看垃圾邮件箱。`,
      })
      onMessage('ok', okText)
    } catch {
      const errText = '网络异常，测试邮件发送失败'
      setEmailResult({ ok: false, title: '测试邮件发送失败', detail: errText })
      onMessage('err', errText)
    } finally {
      setTestingEmail(false)
    }
  }

  const handleTestS3 = async () => {
    if (testingS3) return
    setS3Result(null)
    if (hasUnsavedChanges) {
      const saved = await saveConfigInternal(true)
      if (!saved) return
    }
    setTestingS3(true)
    try {
      const res = await fetch('/site-api/admin/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_s3' }),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || !json.ok) {
        const errText = json.message || json.error || '对象存储连通性测试失败'
        setS3Result({ ok: false, title: '对象存储连接失败', detail: errText })
        onMessage('err', errText)
        return
      }
      const okText = json.message || '对象存储连通性测试成功'
      setS3Result({ ok: true, title: '对象存储连接正常', detail: okText })
      onMessage('ok', okText)
    } catch {
      const errText = '网络异常，对象存储连通性测试失败'
      setS3Result({ ok: false, title: '对象存储连接失败', detail: errText })
      onMessage('err', errText)
    } finally {
      setTestingS3(false)
    }
  }

  const copyText = async (key: string, text: string) => {
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(text)
      } else {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(ta)
        if (!ok) throw new Error('copy_failed')
      }
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(null), 1800)
    } catch {
      onMessage('err', '复制失败，请手动选中复制')
    }
  }

  const toggleClearSecret = (key: SecretKey) => {
    setClearSecrets((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    )
    setSecretInputs((prev) => ({ ...prev, [key]: '' }))
  }

  const inputStyle: React.CSSProperties = {
    backgroundColor: 'var(--surface-subtle)',
    borderColor: 'var(--border)',
    color: 'var(--text)',
  }

  const renderSecretField = (
    key: SecretKey,
    label: string,
    placeholder: string,
  ) => {
    const meta = data?.secrets[key]
    const markedClear = clearSecrets.includes(key)
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            {label}
          </label>
          {meta?.configured && (
            <button
              type="button"
              onClick={() => toggleClearSecret(key)}
              className="inline-flex items-center gap-1 text-[11px] hover:underline"
              style={{ color: markedClear ? 'var(--danger)' : 'var(--text-muted)' }}
            >
              <Trash2 className="h-3 w-3" />
              <span>{markedClear ? '已标记清除（点此撤销）' : `已保存 ${meta.masked} · 清除`}</span>
            </button>
          )}
        </div>
        <input
          type="password"
          autoComplete="new-password"
          disabled={markedClear}
          value={secretInputs[key]}
          onChange={(e) => setSecretInputs((prev) => ({ ...prev, [key]: e.target.value }))}
          placeholder={
            markedClear
              ? '保存后将清空该密钥'
              : meta?.configured
                ? `留空保持已加密密钥 (${meta.masked})，输入新值则覆盖`
                : placeholder
          }
          className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none disabled:opacity-50 sm:text-sm"
          style={inputStyle}
        />
      </div>
    )
  }

  if (loading || !data || !values) {
    return (
      <div
        className="flex items-center justify-center gap-2 rounded-[8px] border py-16 text-sm"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
      >
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>正在加载服务集成配置...</span>
      </div>
    )
  }

  const sectionTabs: Array<{
    key: IntegrationSection
    label: string
    icon: React.ReactNode
    configured: boolean
    badge?: string
  }> = [
    {
      key: 'email',
      label: '邮件发信',
      icon: <Mail className="h-3.5 w-3.5" />,
      configured: data.status.email.configured,
      badge: data.status.email.configured ? data.status.email.provider.toUpperCase() : undefined,
    },
    {
      key: 'payment',
      label: '在线支付',
      icon: <CreditCard className="h-3.5 w-3.5" />,
      configured: data.status.stripe.configured || data.status.epay.configured,
    },
    {
      key: 'turnstile',
      label: '人机验证',
      icon: <Shield className="h-3.5 w-3.5" />,
      configured: data.status.turnstile.configured,
    },
    {
      key: 'storage',
      label: '对象存储',
      icon: <Cloud className="h-3.5 w-3.5" />,
      configured: data.status.s3.configured,
      badge: data.status.s3.restartRequired ? '待重启' : undefined,
    },
  ]

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border p-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold" style={{ color: 'var(--text)' }}>
              第三方服务与密钥集成中心
            </h2>
            {hasUnsavedChanges && (
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--warning-soft, rgba(217,119,6,0.1))',
                  borderColor: 'var(--warning, #d97706)',
                  color: 'var(--warning, #b45309)',
                }}
              >
                有未保存修改
              </span>
            )}
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            按服务分组配置，所有密钥均使用 AES-256-GCM 服务端加密存储，留空自动回退服务器 .env 环境变量。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadConfig()}
            disabled={loading || saving}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[7px] border px-3 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
            style={inputStyle}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>刷新状态</span>
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[7px] px-4 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>{saving ? '保存中...' : '保存全部配置'}</span>
          </button>
        </div>
      </div>

      {/* 服务分类切换栏 */}
      <div
        role="tablist"
        aria-label="服务集成类别"
        className="no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-[10px] border p-2"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        {sectionTabs.map((tab) => {
          const active = activeSection === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSection(tab.key)}
              className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-[7px] px-3.5 text-xs font-medium transition-[background-color,color] duration-150"
              style={{
                backgroundColor: active ? 'var(--accent)' : 'var(--surface-subtle)',
                color: active ? 'var(--accent-ink)' : 'var(--text-secondary)',
              }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: tab.configured
                    ? active
                      ? '#4ade80'
                      : 'var(--success, #16a34a)'
                    : active
                      ? 'rgba(255,255,255,0.4)'
                      : 'var(--text-muted)',
                }}
              />
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none"
                  style={
                    active
                      ? { backgroundColor: 'var(--accent-badge-hover)', color: 'var(--accent-ink)' }
                      : { backgroundColor: 'var(--surface-muted)', color: 'var(--text)' }
                  }
                >
                  {tab.badge}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* 1. SMTP / Resend 邮件发信 */}
      {activeSection === 'email' && (
      <section
        className="space-y-4 rounded-[10px] border p-5"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              邮件发信（SMTP / Resend）
            </h3>
            <StatusBadge
              configured={data.status.email.configured}
              source={data.status.email.source}
              extra={data.status.email.provider !== 'none' ? data.status.email.provider.toUpperCase() : undefined}
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={values.emailEnabled}
              onChange={(e) => setValues({ ...values, emailEnabled: e.target.checked })}
            />
            启用后台邮件配置（即时生效）
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span style={{ color: 'var(--text-muted)' }}>常用 SMTP 预设：</span>
          {SMTP_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() =>
                setValues((prev) =>
                  prev
                    ? {
                        ...prev,
                        smtpHost: preset.host,
                        smtpPort: preset.port,
                        smtpSecure: preset.secure,
                      }
                    : prev,
                )
              }
              className="rounded-[5px] border px-2 py-1 transition-colors hover:bg-[var(--surface-hover)]"
              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              发件人地址 (From)
            </label>
            <input
              type="text"
              value={values.smtpFrom}
              onChange={(e) => setValues({ ...values, smtpFrom: e.target.value })}
              placeholder="例如：DCLILI <noreply@dclili.com>"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
              style={inputStyle}
            />
          </div>
          {renderSecretField('resendApiKey', 'Resend API Key（选填，填写后优先走 Resend）', 're_xxxxxxxx')}
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              SMTP 服务器地址
            </label>
            <input
              type="text"
              value={values.smtpHost}
              onChange={(e) => setValues({ ...values, smtpHost: e.target.value })}
              placeholder="例如：smtp.qq.com / smtp.gmail.com"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
              style={inputStyle}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                SMTP 端口
              </label>
              <input
                type="number"
                value={values.smtpPort}
                onChange={(e) => setValues({ ...values, smtpPort: Number(e.target.value) || 465 })}
                className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
                style={inputStyle}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                TLS/SSL 模式
              </label>
              <select
                value={values.smtpSecure}
                onChange={(e) =>
                  setValues({ ...values, smtpSecure: e.target.value as 'auto' | 'true' | 'false' })
                }
                className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
                style={inputStyle}
              >
                <option value="auto">自动（465 开 SSL）</option>
                <option value="true">强制 SSL/TLS</option>
                <option value="false">STARTTLS / 非 SSL</option>
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              SMTP 用户名 / 邮箱
            </label>
            <input
              type="text"
              value={values.smtpUser}
              onChange={(e) => setValues({ ...values, smtpUser: e.target.value })}
              placeholder="例如：noreply@dclili.com"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
              style={inputStyle}
            />
          </div>
          {renderSecretField('smtpPass', 'SMTP 密码 / 授权码', '输入邮箱授权码或密码')}
        </div>

        <div
          className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:flex-wrap sm:items-center"
          style={{ borderColor: 'var(--border)' }}
        >
          <input
            type="email"
            value={testTo}
            onChange={(e) => setTestTo(e.target.value)}
            placeholder="测试收件邮箱（留空则发至当前管理员邮箱）"
            className="h-10 w-full min-w-0 flex-1 rounded-[6px] border px-3 text-base focus:outline-none sm:h-9 sm:text-xs"
            style={inputStyle}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleVerifyEmail}
              disabled={verifyingEmail || saving}
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50 sm:flex-initial"
              style={inputStyle}
            >
              {verifyingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              <span>{verifyingEmail ? '校验中...' : hasUnsavedChanges ? '保存并验证连接' : '验证 SMTP/API 连接'}</span>
            </button>
            <button
              type="button"
              onClick={handleTestEmail}
              disabled={testingEmail || saving}
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-[6px] px-3.5 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50 sm:flex-initial"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {testingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              <span>{testingEmail ? '发送中...' : hasUnsavedChanges ? '保存并发送测试邮件' : '发送测试邮件'}</span>
            </button>
          </div>
        </div>

        {emailResult && (
          <div
            className="flex items-start gap-2.5 rounded-[8px] border px-3.5 py-3 text-xs leading-relaxed"
            style={{
              backgroundColor: emailResult.ok ? 'var(--success-soft)' : 'var(--danger-soft)',
              borderColor: emailResult.ok ? 'var(--success-border, var(--success))' : 'var(--danger)',
              color: 'var(--text)',
            }}
          >
            {emailResult.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--danger)' }} />
            )}
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold">{emailResult.title}</p>
              <p style={{ color: 'var(--text-secondary)' }}>{emailResult.detail}</p>
            </div>
          </div>
        )}

        <div
          className="flex items-start gap-2.5 rounded-[8px] border px-3.5 py-3 text-[11.5px] leading-relaxed"
          style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <div className="space-y-1">
            <p className="font-medium" style={{ color: 'var(--text)' }}>常见发信配置提示</p>
            <p>1. QQ / 163 邮箱请填写邮箱设置中生成的「客户端授权码」，而非网页登录密码；Gmail 请使用「应用专用密码」。</p>
            <p>2. 端口 465 请选「强制 SSL/TLS」，端口 587 请选「STARTTLS / 非 SSL」；云服务器大多封禁 25 端口。</p>
            <p>3. 建议「发件人地址 (From)」中的邮箱与「SMTP 用户名」一致，避免被邮局拦截退信。</p>
          </div>
        </div>
      </section>
      )}

      {/* 2. 支付渠道（Stripe + 易支付） */}
      {activeSection === 'payment' && (
      <section
        className="space-y-4 rounded-[10px] border p-5"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              支付渠道（Stripe / 易支付，保存即时生效）
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              configured={data.status.stripe.configured}
              source={data.status.stripe.source}
              extra="Stripe"
            />
            <StatusBadge
              configured={data.status.epay.configured}
              source={data.status.epay.source}
              extra="易支付"
            />
          </div>
        </div>

        {/* Stripe */}
        <div className="space-y-3 rounded-[6px] border p-4" style={{ borderColor: 'var(--border)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--text)' }}>
              <input
                type="checkbox"
                checked={values.stripeEnabled}
                onChange={(e) => setValues({ ...values, stripeEnabled: e.target.checked })}
              />
              启用 Stripe 在线支付
            </label>
            <button
              type="button"
              onClick={() => copyText('stripe', data.callbacks.stripeWebhookUrl)}
              className="inline-flex items-center gap-1 text-[11px] hover:underline"
              style={{ color: 'var(--text-muted)' }}
            >
              {copiedKey === 'stripe' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>回调地址：{data.callbacks.stripeWebhookUrl}</span>
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {renderSecretField('stripeSecretKey', 'Stripe 服务端私钥（Secret Key）', 'sk_live_... 或 sk_test_...')}
            {renderSecretField('stripeWebhookSecret', 'Stripe 回调签名密钥（Webhook Secret）', 'whsec_...')}
          </div>
        </div>

        {/* 易支付 */}
        <div className="space-y-3 rounded-[6px] border p-4" style={{ borderColor: 'var(--border)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--text)' }}>
              <input
                type="checkbox"
                checked={values.epayEnabled}
                onChange={(e) => setValues({ ...values, epayEnabled: e.target.checked })}
              />
              启用易支付（支付宝 / 微信 CNY）
            </label>
            <button
              type="button"
              onClick={() => copyText('epay', data.callbacks.epayNotifyUrl)}
              className="inline-flex items-center gap-1 text-[11px] hover:underline"
              style={{ color: 'var(--text-muted)' }}
            >
              {copiedKey === 'epay' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>异步回调: {data.callbacks.epayNotifyUrl}</span>
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                易支付网关地址
              </label>
              <input
                type="url"
                value={values.epayApiUrl}
                onChange={(e) => setValues({ ...values, epayApiUrl: e.target.value })}
                placeholder="https://pay.example.com"
                className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
                style={inputStyle}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                商户 ID (PID)
              </label>
              <input
                type="text"
                value={values.epayPid}
                onChange={(e) => setValues({ ...values, epayPid: e.target.value })}
                placeholder="例如：1001"
                className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
                style={inputStyle}
              />
            </div>
            {renderSecretField('epayKey', '商户密钥 (KEY)', '输入易支付商户密钥')}
          </div>
        </div>
      </section>
      )}

      {/* 3. 人机验证 Cloudflare Turnstile */}
      {activeSection === 'turnstile' && (
      <section
        className="space-y-4 rounded-[10px] border p-5"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              人机验证（Cloudflare Turnstile，保存即时生效）
            </h3>
            <StatusBadge
              configured={data.status.turnstile.configured}
              source={data.status.turnstile.source}
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={values.turnstileEnabled}
              onChange={(e) => setValues({ ...values, turnstileEnabled: e.target.checked })}
            />
            启用人机验证
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              前台站点公钥（Site Key）
            </label>
            <input
              type="text"
              value={values.turnstileSiteKey}
              onChange={(e) => setValues({ ...values, turnstileSiteKey: e.target.value })}
              placeholder="0x4AAAAAAA..."
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
              style={inputStyle}
            />
          </div>
          {renderSecretField('turnstileSecretKey', '服务端私钥（Secret Key）', '0x4AAAAAAA...')}
        </div>
      </section>
      )}

      {/* 4. 对象存储与 CDN（S3 / R2） */}
      {activeSection === 'storage' && (
      <section
        className="space-y-4 rounded-[10px] border p-5"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
              对象存储与 CDN（Cloudflare R2 / AWS S3 / MinIO）
            </h3>
            <StatusBadge configured={data.status.s3.configured} source={data.status.s3.source} />
          </div>
          <label className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={values.s3Enabled}
              onChange={(e) => setValues({ ...values, s3Enabled: e.target.checked })}
            />
            启用 S3 / R2 对象存储
          </label>
        </div>

        {data.status.s3.restartRequired && (
          <p
            className="rounded-[6px] border px-3.5 py-2.5 text-xs"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text)',
            }}
          >
            检测到对象存储参数与当前进程启动时不一致：已同步写入加密运行快照，请重启一次应用进程（如 pm2 / Docker）使 Payload 媒体上传适配器切换生效。预签名链接与连通性测试已可立即验证。
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              存储桶名称 (Bucket)
            </label>
            <input
              type="text"
              value={values.s3Bucket}
              onChange={(e) => setValues({ ...values, s3Bucket: e.target.value })}
              placeholder="例如：dclili-media"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
              style={inputStyle}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              区域 (Region)
            </label>
            <input
              type="text"
              value={values.s3Region}
              onChange={(e) => setValues({ ...values, s3Region: e.target.value })}
              placeholder="auto / us-east-1"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
              style={inputStyle}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              S3 Endpoint（R2/MinIO 必填）
            </label>
            <input
              type="url"
              value={values.s3Endpoint}
              onChange={(e) => setValues({ ...values, s3Endpoint: e.target.value })}
              placeholder="https://<account>.r2.cloudflarestorage.com"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
              style={inputStyle}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              访问密钥 ID（Access Key）
            </label>
            <input
              type="text"
              value={values.s3AccessKeyId}
              onChange={(e) => setValues({ ...values, s3AccessKeyId: e.target.value })}
              placeholder="输入访问密钥 ID"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
              style={inputStyle}
            />
          </div>
          {renderSecretField('s3SecretAccessKey', '私有访问密钥（Secret Key）', '输入私有访问密钥')}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-2">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              公开 CDN 域名（选填；若含 VIP/私有图片请留空并开启下方预签名）
            </label>
            <input
              type="url"
              value={values.s3PublicUrl}
              onChange={(e) => setValues({ ...values, s3PublicUrl: e.target.value })}
              placeholder="例如：https://cdn.dclili.com"
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
              style={inputStyle}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              预签名有效期（秒，60~86400）
            </label>
            <input
              type="number"
              min={60}
              max={86400}
              value={values.s3SignedUrlTtl}
              onChange={(e) => setValues({ ...values, s3SignedUrlTtl: Number(e.target.value) || 900 })}
              className="h-10 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:text-sm"
              style={inputStyle}
            />
          </div>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-3 border-t pt-3"
          style={{ borderColor: 'var(--border)' }}
        >
          <label className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={values.s3SignedUrls}
              onChange={(e) => setValues({ ...values, s3SignedUrls: e.target.checked })}
            />
            启用私有桶临时预签名链接（适合保护 VIP / 登录可见图片）
          </label>
          <button
            type="button"
            onClick={handleTestS3}
            disabled={testingS3 || saving}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[6px] border px-3.5 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
            style={inputStyle}
          >
            {testingS3 ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
            <span>{testingS3 ? '测试中...' : hasUnsavedChanges ? '保存并测试对象存储连接' : '测试对象存储连接'}</span>
          </button>
        </div>

        {s3Result && (
          <div
            className="flex items-start gap-2.5 rounded-[8px] border px-3.5 py-3 text-xs leading-relaxed"
            style={{
              backgroundColor: s3Result.ok ? 'var(--success-soft)' : 'var(--danger-soft)',
              borderColor: s3Result.ok ? 'var(--success-border, var(--success))' : 'var(--danger)',
              color: 'var(--text)',
            }}
          >
            {s3Result.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--danger)' }} />
            )}
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold">{s3Result.title}</p>
              <p style={{ color: 'var(--text-secondary)' }}>{s3Result.detail}</p>
            </div>
          </div>
        )}
      </section>
      )}
    </form>
  )
}
