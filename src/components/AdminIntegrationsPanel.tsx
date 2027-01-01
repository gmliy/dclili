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

import { ToggleSwitch } from '@/components/ui/AdminControls'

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

type ServiceState = 'enabled' | 'configured_disabled' | 'unconfigured'

type IntegrationResponse = {
  ok: boolean
  serverUrl: string
  callbacks: {
    stripeWebhookUrl: string
    epayNotifyUrl: string
  }
  status: {
    email: { configured: boolean; hasCredentials?: boolean; state?: ServiceState; provider: string; source: 'admin' | 'env' | 'none' }
    stripe: { configured: boolean; hasCredentials?: boolean; state?: ServiceState; source: 'admin' | 'env' | 'none' }
    epay: { configured: boolean; hasCredentials?: boolean; state?: ServiceState; source: 'admin' | 'env' | 'none' }
    turnstile: { configured: boolean; hasCredentials?: boolean; state?: ServiceState; source: 'admin' | 'env' | 'none' }
    s3: { configured: boolean; hasCredentials?: boolean; state?: ServiceState; source: 'admin' | 'env' | 'none'; restartRequired: boolean }
  }
  envFallback?: {
    email: boolean
    stripe: boolean
    epay: boolean
    turnstile: boolean
    s3: boolean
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
  state,
  source,
  extra,
}: {
  state: ServiceState
  source: 'admin' | 'env' | 'none'
  extra?: string
}) {
  const label =
    state === 'unconfigured'
      ? '未配置'
      : state === 'configured_disabled'
        ? '已配置未启用'
        : source === 'env'
          ? `已启用 · 环境变量${extra ? ` (${extra})` : ''}`
          : `已启用${extra ? ` · ${extra}` : ''}`

  const style: React.CSSProperties =
    state === 'enabled'
      ? {
          backgroundColor: 'var(--success-soft)',
          borderColor: 'var(--success-border)',
          color: 'var(--success)',
        }
      : state === 'configured_disabled'
        ? {
            backgroundColor: 'var(--warning-soft)',
            borderColor: 'var(--warning-border)',
            color: 'var(--warning)',
          }
        : {
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--border)',
            color: 'var(--text-muted)',
          }

  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-[5px] border px-2 py-0.5 text-[11px] font-medium"
      style={style}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{
          backgroundColor:
            state === 'enabled'
              ? 'var(--success)'
              : state === 'configured_disabled'
                ? 'var(--warning)'
                : 'var(--border-strong)',
        }}
      />
      <span>{label}</span>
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

  const loadConfig = useCallback(
    async (signal?: AbortSignal) => {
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
    },
    [onMessage],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadConfig(controller.signal)
    return () => controller.abort()
  }, [loadConfig])

  // 计算前端当前有效凭据状态（用于即时防呆）
  const hasSecret = (key: SecretKey) => {
    if (clearSecrets.includes(key)) return false
    if (secretInputs[key].trim().length > 0) return true
    return Boolean(data?.secrets[key]?.configured)
  }

  const stripeHasKeys = Boolean(
    (hasSecret('stripeSecretKey') && hasSecret('stripeWebhookSecret')) || data?.envFallback?.stripe,
  )
  const epayHasKeys = Boolean(
    ((values?.epayApiUrl?.trim() || '') && (values?.epayPid?.trim() || '') && hasSecret('epayKey')) ||
      data?.envFallback?.epay,
  )
  const turnstileHasKeys = Boolean(
    ((values?.turnstileSiteKey?.trim() || '') && hasSecret('turnstileSecretKey')) ||
      data?.envFallback?.turnstile,
  )
  const s3HasKeys = Boolean(
    ((values?.s3Bucket?.trim() || '') && (values?.s3AccessKeyId?.trim() || '') && hasSecret('s3SecretAccessKey')) ||
      data?.envFallback?.s3,
  )

  // 仅拦截「本次新打开」的启用；若加载时该服务本就处于「已启用但缺钥」状态，
  // 允许原样保存其他字段（与服务端防呆校验口径一致，避免旧状态锁死整个面板）
  const wasEnabledBefore = (key: 'stripeEnabled' | 'epayEnabled' | 'turnstileEnabled' | 's3Enabled') =>
    Boolean(data?.values?.[key])

  const validateBeforeSave = (): string | null => {
    if (!values) return '配置尚未加载完成'
    if (values.stripeEnabled && !wasEnabledBefore('stripeEnabled') && !stripeHasKeys) {
      return '启用 Stripe 支付前，请先填写 Stripe Secret Key 与 Webhook Secret'
    }
    if (values.epayEnabled && !wasEnabledBefore('epayEnabled') && !epayHasKeys) {
      return '启用易支付前，请先填写易支付网关地址、商户 ID (PID) 与商户密钥 (KEY)'
    }
    if (values.turnstileEnabled && !wasEnabledBefore('turnstileEnabled') && !turnstileHasKeys) {
      return '启用 Turnstile 人机验证前，请先填写站点公钥（Site Key）与服务端私钥（Secret Key）'
    }
    if (values.s3Enabled && !wasEnabledBefore('s3Enabled') && !s3HasKeys) {
      return '启用 S3 / R2 对象存储前，请先填写存储桶名称、Access Key 与 Secret Key'
    }
    return null
  }

  const saveConfigInternal = async (silentOk = false): Promise<boolean> => {
    if (!values) return false
    const guardErr = validateBeforeSave()
    if (guardErr) {
      onMessage('err', guardErr)
      return false
    }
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

  const renderSecretField = (key: SecretKey, label: string, placeholder: string) => {
    const meta = data?.secrets[key]
    const markedClear = clearSecrets.includes(key)
    return (
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            {label}
          </label>
          {meta?.configured && (
            <button
              type="button"
              onClick={() => toggleClearSecret(key)}
              className="touch-manipulation inline-flex items-center gap-1 text-[11px] hover:underline"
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
          className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none disabled:opacity-50 sm:h-10 sm:text-sm"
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

  const emailState: ServiceState =
    data.status.email.state || (data.status.email.configured ? 'enabled' : 'unconfigured')
  const stripeState: ServiceState =
    data.status.stripe.state || (data.status.stripe.configured ? 'enabled' : 'unconfigured')
  const epayState: ServiceState =
    data.status.epay.state || (data.status.epay.configured ? 'enabled' : 'unconfigured')
  const turnstileState: ServiceState =
    data.status.turnstile.state || (data.status.turnstile.configured ? 'enabled' : 'unconfigured')
  const s3State: ServiceState =
    data.status.s3.state || (data.status.s3.configured ? 'enabled' : 'unconfigured')

  const paymentAnyEnabled = stripeState === 'enabled' || epayState === 'enabled'
  const paymentAnyConfigured =
    stripeState !== 'unconfigured' || epayState !== 'unconfigured'

  const sectionTabs: Array<{
    key: IntegrationSection
    label: string
    icon: React.ReactNode
    dotState: ServiceState
    badge?: string
  }> = [
    {
      key: 'email',
      label: '邮件发信',
      icon: <Mail className="h-3.5 w-3.5" />,
      dotState: emailState,
      badge: emailState === 'enabled' && data.status.email.provider !== 'none' ? data.status.email.provider.toUpperCase() : undefined,
    },
    {
      key: 'payment',
      label: '在线支付',
      icon: <CreditCard className="h-3.5 w-3.5" />,
      dotState: paymentAnyEnabled ? 'enabled' : paymentAnyConfigured ? 'configured_disabled' : 'unconfigured',
    },
    {
      key: 'turnstile',
      label: '人机验证',
      icon: <Shield className="h-3.5 w-3.5" />,
      dotState: turnstileState,
    },
    {
      key: 'storage',
      label: '对象存储',
      icon: <Cloud className="h-3.5 w-3.5" />,
      dotState: s3State,
      badge: data.status.s3.restartRequired ? '待重启' : undefined,
    },
  ]

  return (
    <form onSubmit={handleSave} className="max-w-[980px] space-y-5">
      {/* 二级 Tab 独立占一行，杜绝与保存按钮互相挤压，并附带状态圆点图例 */}
      <div
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b"
        style={{ borderColor: 'var(--border)' }}
      >
        <div
          role="tablist"
          aria-label="服务集成类别"
          className="flex flex-wrap items-center gap-x-6 gap-y-1"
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
                className="touch-manipulation relative inline-flex min-h-[44px] shrink-0 items-center gap-2 py-2 text-[13px] transition-colors"
                style={{
                  color: active ? 'var(--text)' : 'var(--text-muted)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor:
                      tab.dotState === 'enabled'
                        ? 'var(--success)'
                        : tab.dotState === 'configured_disabled'
                          ? 'var(--warning)'
                          : 'var(--border-strong)',
                  }}
                />
                {tab.icon}
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {tab.badge}
                  </span>
                )}
                {active && (
                  <span
                    className="absolute inset-x-0 -bottom-px h-[2px] rounded-full"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
              </button>
            )
          })}
        </div>

        <div
          aria-label="服务状态圆点图例"
          className="flex flex-wrap items-center gap-3 pb-2 text-[11px] sm:pb-0"
          style={{ color: 'var(--text-muted)' }}
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--success)' }} />
            <span>已启用</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--warning)' }} />
            <span>已配置未启用</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--border-strong)' }} />
            <span>未配置</span>
          </span>
        </div>
      </div>

      {/* 独立操作栏：明确标明保存范围（刷新 / 保存全部服务集成） */}
      <div
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-[8px] border px-3.5 py-2.5"
        style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
      >
        <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <span>保存范围：全部服务集成（邮件 / 支付 / 人机验证 / 对象存储），密钥 AES-256 加密存储</span>
          {hasUnsavedChanges && (
            <span
              className="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--warning-soft)',
                borderColor: 'var(--warning-border)',
                color: 'var(--warning)',
              }}
            >
              有未保存更改
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadConfig()}
            disabled={loading || saving}
            className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>刷新</span>
          </button>
          <button
            type="submit"
            disabled={saving}
            className="touch-manipulation inline-flex min-h-[40px] items-center gap-1.5 rounded-[6px] px-4 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>{saving ? '保存中...' : '保存全部集成配置'}</span>
          </button>
        </div>
      </div>

      {/* 1. SMTP / Resend 邮件发信 */}
      {activeSection === 'email' && (
        <section
          className="space-y-5 rounded-[10px] border p-5 sm:p-6"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-col justify-between gap-3 border-b pb-4 @xl:flex-row @xl:items-center" style={{ borderColor: 'var(--border)' }}>
            <div className="flex flex-wrap items-center gap-2">
              <Mail className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                邮件发信（SMTP / Resend）
              </h3>
              <StatusBadge
                state={emailState}
                source={data.status.email.source}
                extra={data.status.email.provider !== 'none' ? data.status.email.provider.toUpperCase() : undefined}
              />
            </div>
            <ToggleSwitch
              checked={values.emailEnabled}
              onChange={(next) => setValues({ ...values, emailEnabled: next })}
              label="启用后台邮件配置"
            />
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
                className="touch-manipulation min-h-8 rounded-[5px] border px-2.5 py-1 transition-colors hover:bg-[var(--surface-hover)]"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* Row 1: 发件人 & Resend */}
          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                发件人地址 (From)
              </label>
              <input
                type="text"
                value={values.smtpFrom}
                onChange={(e) => setValues({ ...values, smtpFrom: e.target.value })}
                placeholder="例如：DCLILI <noreply@dclili.com>"
                className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              />
            </div>
            {renderSecretField('resendApiKey', 'Resend API Key（选填，填写后优先走 Resend）', 're_xxxxxxxx')}
          </div>

          {/* Row 2: PC/iPad 同行排布 SMTP 服务器 / 端口 / 加密模式 */}
          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-12">
            <div className="min-w-0 space-y-1.5 @2xl:col-span-5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                SMTP 服务器地址
              </label>
              <input
                type="text"
                value={values.smtpHost}
                onChange={(e) => setValues({ ...values, smtpHost: e.target.value })}
                placeholder="例如：smtp.qq.com / smtp.gmail.com"
                className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              />
            </div>
            <div className="min-w-0 space-y-1.5 @2xl:col-span-3">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                SMTP 端口
              </label>
              <input
                type="number"
                value={values.smtpPort}
                onChange={(e) => setValues({ ...values, smtpPort: Number(e.target.value) || 465 })}
                className="tabular-nums h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              />
            </div>
            <div className="min-w-0 space-y-1.5 @2xl:col-span-4">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                TLS/SSL 模式
              </label>
              <select
                value={values.smtpSecure}
                onChange={(e) =>
                  setValues({ ...values, smtpSecure: e.target.value as 'auto' | 'true' | 'false' })
                }
                className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              >
                <option value="auto">自动（465 开 SSL）</option>
                <option value="true">强制 SSL/TLS</option>
                <option value="false">STARTTLS / 非 SSL</option>
              </select>
            </div>
          </div>

          {/* Row 3: 用户名 & 密码 */}
          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                SMTP 用户名 / 邮箱
              </label>
              <input
                type="text"
                value={values.smtpUser}
                onChange={(e) => setValues({ ...values, smtpUser: e.target.value })}
                placeholder="例如：noreply@dclili.com"
                className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              />
            </div>
            {renderSecretField('smtpPass', 'SMTP 密码 / 授权码', '输入邮箱授权码或密码')}
          </div>

          {/* 连通性测试行：防止测试邮箱输入框被按钮压扁 */}
          <div
            className="flex flex-col gap-2.5 border-t pt-4 @2xl:flex-row @2xl:items-center"
            style={{ borderColor: 'var(--border)' }}
          >
            <input
              type="email"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              placeholder="测试收件邮箱（留空则发至当前管理员邮箱）"
              className="h-11 w-full min-w-[240px] flex-1 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
              style={inputStyle}
            />
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleVerifyEmail}
                disabled={verifyingEmail || saving}
                className="touch-manipulation inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[6px] border px-3.5 text-xs font-medium transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50 sm:min-h-10 @2xl:flex-initial"
                style={inputStyle}
              >
                {verifyingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                <span>{verifyingEmail ? '校验中...' : hasUnsavedChanges ? '保存并验证连接' : '验证连接'}</span>
              </button>
              <button
                type="button"
                onClick={handleTestEmail}
                disabled={testingEmail || saving}
                className="touch-manipulation inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[6px] px-4 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50 sm:min-h-10 @2xl:flex-initial"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {testingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                <span>{testingEmail ? '发送中...' : hasUnsavedChanges ? '保存并发送测试' : '发送测试邮件'}</span>
              </button>
            </div>
          </div>

          {emailResult && (
            <div
              className="flex items-start gap-2.5 rounded-[8px] border px-3.5 py-3 text-xs leading-relaxed"
              style={{
                backgroundColor: emailResult.ok ? 'var(--success-soft)' : 'var(--danger-soft)',
                borderColor: emailResult.ok ? 'var(--success-border)' : 'var(--danger-border)',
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
              <p>1. QQ / 163 邮箱请填写客户端授权码而非网页密码；Gmail 请使用应用专用密码。</p>
              <p>2. 端口 465 选「强制 SSL/TLS」，端口 587 选「STARTTLS / 非 SSL」；云服务器通常封禁 25 端口。</p>
              <p>3. 建议「发件人地址 (From)」中的邮箱与「SMTP 用户名」一致，避免被邮局拦截退信。</p>
            </div>
          </div>
        </section>
      )}

      {/* 2. 支付渠道：去除双层嵌套边框，Stripe 与易支付各自独立卡片与专属状态徽章 */}
      {activeSection === 'payment' && (
        <div className="space-y-5">
          {/* Stripe 卡片 */}
          <section
            className="space-y-4 rounded-[10px] border p-5 sm:p-6"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <div className="flex flex-col justify-between gap-3 border-b pb-4 @xl:flex-row @xl:items-center" style={{ borderColor: 'var(--border)' }}>
              <div className="flex flex-wrap items-center gap-2">
                <CreditCard className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                  Stripe 国际信用卡支付
                </h3>
                <StatusBadge state={stripeState} source={data.status.stripe.source} />
              </div>
              <ToggleSwitch
                checked={values.stripeEnabled}
                onChange={(next) => {
                  if (next && !stripeHasKeys) {
                    onMessage('err', '请先填写 Stripe Secret Key 与 Webhook Secret 后再启用')
                    return
                  }
                  setValues({ ...values, stripeEnabled: next })
                }}
                label="启用 Stripe 支付"
              />
            </div>

            {!stripeHasKeys && (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                需同时填写 Secret Key 与 Webhook Secret 后才可开启 Stripe 支付开关。
              </p>
            )}

            {/* 独立回调地址复制条（支持优雅换行） */}
            <div
              className="flex flex-col justify-between gap-2 rounded-[6px] border px-3 py-2.5 @xl:flex-row @xl:items-center"
              style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            >
              <div className="min-w-0 space-y-0.5">
                <span className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Stripe Webhook 回调地址
                </span>
                <code className="block break-all font-mono text-xs" style={{ color: 'var(--text)' }}>
                  {data.callbacks.stripeWebhookUrl}
                </code>
              </div>
              <button
                type="button"
                onClick={() => copyText('stripe', data.callbacks.stripeWebhookUrl)}
                className="touch-manipulation inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium hover:bg-[var(--surface-hover)]"
                style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                {copiedKey === 'stripe' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'stripe' ? '已复制' : '复制地址'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
              {renderSecretField('stripeSecretKey', 'Stripe 服务端私钥（Secret Key）', 'sk_live_... 或 sk_test_...')}
              {renderSecretField('stripeWebhookSecret', 'Stripe 回调签名密钥（Webhook Secret）', 'whsec_...')}
            </div>
          </section>

          {/* 易支付卡片 */}
          <section
            className="space-y-4 rounded-[10px] border p-5 sm:p-6"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <div className="flex flex-col justify-between gap-3 border-b pb-4 @xl:flex-row @xl:items-center" style={{ borderColor: 'var(--border)' }}>
              <div className="flex flex-wrap items-center gap-2">
                <CreditCard className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                  易支付（支付宝 / 微信 CNY）
                </h3>
                <StatusBadge state={epayState} source={data.status.epay.source} />
              </div>
              <ToggleSwitch
                checked={values.epayEnabled}
                onChange={(next) => {
                  if (next && !epayHasKeys) {
                    onMessage('err', '请先填写易支付网关地址、商户 ID (PID) 与商户密钥 (KEY) 后再启用')
                    return
                  }
                  setValues({ ...values, epayEnabled: next })
                }}
                label="启用易支付"
              />
            </div>

            {!epayHasKeys && (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                需同时填写网关地址、商户 ID (PID) 与商户密钥 (KEY) 后才可开启易支付开关。
              </p>
            )}

            <div
              className="flex flex-col justify-between gap-2 rounded-[6px] border px-3 py-2.5 @xl:flex-row @xl:items-center"
              style={{ backgroundColor: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
            >
              <div className="min-w-0 space-y-0.5">
                <span className="block text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  易支付异步通知地址（Notify URL）
                </span>
                <code className="block break-all font-mono text-xs" style={{ color: 'var(--text)' }}>
                  {data.callbacks.epayNotifyUrl}
                </code>
              </div>
              <button
                type="button"
                onClick={() => copyText('epay', data.callbacks.epayNotifyUrl)}
                className="touch-manipulation inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-[6px] border px-3 text-xs font-medium hover:bg-[var(--surface-hover)]"
                style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                {copiedKey === 'epay' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'epay' ? '已复制' : '复制地址'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-3">
              <div className="min-w-0 space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  易支付网关地址
                </label>
                <input
                  type="url"
                  value={values.epayApiUrl}
                  onChange={(e) => setValues({ ...values, epayApiUrl: e.target.value })}
                  placeholder="https://pay.example.com"
                  className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                  style={inputStyle}
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  商户 ID (PID)
                </label>
                <input
                  type="text"
                  value={values.epayPid}
                  onChange={(e) => setValues({ ...values, epayPid: e.target.value })}
                  placeholder="例如：1001"
                  className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                  style={inputStyle}
                />
              </div>
              {renderSecretField('epayKey', '商户密钥 (KEY)', '输入易支付商户密钥')}
            </div>
          </section>
        </div>
      )}

      {/* 3. 人机验证 Cloudflare Turnstile */}
      {activeSection === 'turnstile' && (
        <section
          className="space-y-4 rounded-[10px] border p-5 sm:p-6"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-col justify-between gap-3 border-b pb-4 @xl:flex-row @xl:items-center" style={{ borderColor: 'var(--border)' }}>
            <div className="flex flex-wrap items-center gap-2">
              <Shield className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                人机验证（Cloudflare Turnstile）
              </h3>
              <StatusBadge state={turnstileState} source={data.status.turnstile.source} />
            </div>
            <ToggleSwitch
              checked={values.turnstileEnabled}
              onChange={(next) => {
                if (next && !turnstileHasKeys) {
                  onMessage('err', '启用人机验证前，请先同时填写站点公钥（Site Key）与服务端私钥（Secret Key）')
                  return
                }
                setValues({ ...values, turnstileEnabled: next })
              }}
              label="启用人机验证"
            />
          </div>

          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            保护登录、注册与找回密码接口免受暴力撞库与垃圾注册；需同时配置 Site Key 与 Secret Key 才会正式启用。
          </p>

          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                前台站点公钥（Site Key）
              </label>
              <input
                type="text"
                value={values.turnstileSiteKey}
                onChange={(e) => setValues({ ...values, turnstileSiteKey: e.target.value })}
                placeholder="0x4AAAAAAA..."
                className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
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
          className="space-y-4 rounded-[10px] border p-5 sm:p-6"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex flex-col justify-between gap-3 border-b pb-4 @xl:flex-row @xl:items-center" style={{ borderColor: 'var(--border)' }}>
            <div className="flex flex-wrap items-center gap-2">
              <Cloud className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
                对象存储与 CDN（Cloudflare R2 / AWS S3 / MinIO）
              </h3>
              <StatusBadge state={s3State} source={data.status.s3.source} />
            </div>
            <ToggleSwitch
              checked={values.s3Enabled}
              onChange={(next) => {
                if (next && !s3HasKeys) {
                  onMessage('err', '启用对象存储前，请先填写存储桶名称、Access Key 与 Secret Key')
                  return
                }
                setValues({ ...values, s3Enabled: next })
              }}
              label="启用 S3 / R2 对象存储"
            />
          </div>

          {data.status.s3.restartRequired && (
            <p
              className="rounded-[6px] border px-3.5 py-2.5 text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--warning-soft)',
                borderColor: 'var(--warning-border)',
                color: 'var(--text)',
              }}
            >
              检测到对象存储参数与当前进程启动时不一致：已同步写入加密运行快照，请重启一次应用进程使 Payload 媒体上传适配器切换生效。预签名链接与连通性测试已可立即验证。
            </p>
          )}

          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-3">
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                存储桶名称 (Bucket)
              </label>
              <input
                type="text"
                value={values.s3Bucket}
                onChange={(e) => setValues({ ...values, s3Bucket: e.target.value })}
                placeholder="例如：dclili-media"
                className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                区域 (Region)
              </label>
              <input
                type="text"
                value={values.s3Region}
                onChange={(e) => setValues({ ...values, s3Region: e.target.value })}
                placeholder="auto / us-east-1"
                className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                S3 Endpoint（R2/MinIO 必填）
              </label>
              <input
                type="url"
                value={values.s3Endpoint}
                onChange={(e) => setValues({ ...values, s3Endpoint: e.target.value })}
                placeholder="https://<account>.r2.cloudflarestorage.com"
                className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                访问密钥 ID（Access Key）
              </label>
              <input
                type="text"
                value={values.s3AccessKeyId}
                onChange={(e) => setValues({ ...values, s3AccessKeyId: e.target.value })}
                placeholder="输入访问密钥 ID"
                className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              />
            </div>
            {renderSecretField('s3SecretAccessKey', '私有访问密钥（Secret Key）', '输入私有访问密钥')}
          </div>

          <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-3">
            <div className="min-w-0 space-y-1.5 @2xl:col-span-2">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                公开 CDN 域名（选填；若含 VIP/私有图片请留空并开启预签名）
              </label>
              <input
                type="url"
                value={values.s3PublicUrl}
                onChange={(e) => setValues({ ...values, s3PublicUrl: e.target.value })}
                placeholder="例如：https://cdn.dclili.com"
                className="h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                预签名有效期（秒，60~86400）
              </label>
              <input
                type="number"
                min={60}
                max={86400}
                value={values.s3SignedUrlTtl}
                onChange={(e) => setValues({ ...values, s3SignedUrlTtl: Number(e.target.value) || 900 })}
                className="tabular-nums h-11 w-full min-w-0 rounded-[6px] border px-3 text-base focus:outline-none sm:h-10 sm:text-sm"
                style={inputStyle}
              />
            </div>
          </div>

          <div
            className="flex flex-col justify-between gap-3 border-t pt-4 @xl:flex-row @xl:items-center"
            style={{ borderColor: 'var(--border)' }}
          >
            <ToggleSwitch
              checked={values.s3SignedUrls}
              onChange={(next) => setValues({ ...values, s3SignedUrls: next })}
              label="启用私有桶临时预签名链接"
              description="适合保护 VIP 与登录可见原图，防止直链盗链"
            />
            <button
              type="button"
              onClick={handleTestS3}
              disabled={testingS3 || saving}
              className="touch-manipulation inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[6px] border px-4 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50 sm:min-h-10"
              style={inputStyle}
            >
              {testingS3 ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
              <span>{testingS3 ? '测试中...' : hasUnsavedChanges ? '保存并测试对象存储' : '测试对象存储连接'}</span>
            </button>
          </div>

          {s3Result && (
            <div
              className="flex items-start gap-2.5 rounded-[8px] border px-3.5 py-3 text-xs leading-relaxed"
              style={{
                backgroundColor: s3Result.ok ? 'var(--success-soft)' : 'var(--danger-soft)',
                borderColor: s3Result.ok ? 'var(--success-border)' : 'var(--danger-border)',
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
