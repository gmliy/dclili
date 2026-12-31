'use client'

import { CheckCircle2, ChevronDown, Cloud, Loader2, Mail, RefreshCw, Send, X } from 'lucide-react'
import React, { useCallback, useEffect, useState } from 'react'

import { CopyButton } from '@/components/ui/CopyButton'

type ServiceStatus = {
  configured: boolean
  state?: 'enabled' | 'configured_disabled' | 'unconfigured'
  provider?: string
  source?: 'admin' | 'env' | 'none'
}

type IntegrationSummary = {
  callbacks?: {
    stripeWebhookUrl: string
    epayNotifyUrl: string
  }
  status?: {
    email: ServiceStatus
    stripe: ServiceStatus
    epay: ServiceStatus
    turnstile: ServiceStatus
    s3: ServiceStatus
  }
}

export function IntegrationsTestField() {
  const [summary, setSummary] = useState<IntegrationSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [testEmailTo, setTestEmailTo] = useState('')
  const [mobileExpanded, setMobileExpanded] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const loadSummary = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/site-api/admin/integrations', { cache: 'no-store' })
      const json = (await res.json().catch(() => ({}))) as IntegrationSummary & { ok?: boolean }
      if (res.ok && json.ok) {
        setSummary(json)
      }
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSummary()
  }, [loadSummary])

  const runAction = async (action: 'verify_email' | 'test_email' | 'verify_s3') => {
    if (action === 'test_email' && !testEmailTo.trim()) {
      setNotice({ type: 'err', text: '请先输入测试收件邮箱' })
      return
    }
    setBusy(action)
    setNotice(null)
    try {
      const res = await fetch('/site-api/admin/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'test_email' ? { action, to: testEmailTo.trim() } : { action },
        ),
      })
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || json.ok === false) {
        throw new Error(json.message || json.error || '连接测试失败')
      }
      setNotice({ type: 'ok', text: json.message || '连接测试通过' })
      void loadSummary()
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '连接测试失败' })
    } finally {
      setBusy(null)
    }
  }

  const statusItems = [
    { key: 'email', label: '邮件发信', item: summary?.status?.email },
    { key: 'stripe', label: 'Stripe 支付', item: summary?.status?.stripe },
    { key: 'epay', label: '易支付', item: summary?.status?.epay },
    { key: 'turnstile', label: '人机验证', item: summary?.status?.turnstile },
    { key: 's3', label: 'S3 / R2 存储', item: summary?.status?.s3 },
  ]

  const callbackRows = summary?.callbacks
    ? [
        { key: 'stripe', label: 'Stripe Webhook', url: summary.callbacks.stripeWebhookUrl },
        { key: 'epay', label: '易支付回调', url: summary.callbacks.epayNotifyUrl },
      ]
    : []

  return (
    <div className="dc-admin-embed dc-list-toolbar" style={{ marginBottom: 16 }}>
      <div className="dc-list-toolbar__panel space-y-3">
        {/* 首屏概览行：状态小标 + 右侧手机折叠开关 / 桌面刷新按钮 */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold" style={{ color: 'var(--text)' }}>
              服务连接状态
            </span>
            {statusItems.map(({ key, label, item }) => {
              const ok = Boolean(item?.configured)
              return (
                <span
                  key={key}
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
                  style={{
                    borderColor: ok ? 'var(--success-border)' : 'var(--border)',
                    backgroundColor: ok ? 'var(--success-soft)' : 'var(--surface-subtle)',
                    color: ok ? 'var(--success)' : 'var(--text-muted)',
                  }}
                >
                  <CheckCircle2 size={11} />
                  <span>{label}</span>
                </span>
              )
            })}
          </div>

          {/* 手机端折叠开关（< 768px 显示） */}
          <button
            type="button"
            data-integrations-toggle="true"
            aria-expanded={mobileExpanded}
            onClick={() => setMobileExpanded((prev) => !prev)}
            className="dc-list-toolbar__btn shrink-0 md:hidden"
            style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
          >
            <span>测试与回调</span>
            <ChevronDown
              size={13}
              className={`transition-transform duration-150 ${mobileExpanded ? 'rotate-180' : ''}`}
            />
          </button>

          {/* 桌面 / iPad 刷新状态按钮（>= 768px 显示） */}
          <button
            type="button"
            onClick={() => void loadSummary()}
            disabled={loading}
            className="dc-list-toolbar__btn hidden shrink-0 md:inline-flex"
            style={{ minHeight: 28, padding: '0 9px', fontSize: 12 }}
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>刷新状态</span>
          </button>
        </div>

        {/* 测试操作与 Webhook 区域：手机端默认折叠，桌面/iPad 始终展开 */}
        <div
          data-integrations-collapsible="true"
          className={
            mobileExpanded
              ? 'block space-y-3 border-t pt-3'
              : 'hidden space-y-3 md:block md:border-t md:pt-3'
          }
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadSummary()}
              disabled={loading}
              className="dc-list-toolbar__btn md:hidden"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>刷新状态</span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runAction('verify_email')}
              className="dc-list-toolbar__btn"
            >
              {busy === 'verify_email' ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />}
              <span>验证邮件配置</span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runAction('verify_s3')}
              className="dc-list-toolbar__btn"
            >
              {busy === 'verify_s3' ? <Loader2 size={13} className="animate-spin" /> : <Cloud size={13} />}
              <span>测试 S3 / R2 连接</span>
            </button>

            <div className="flex w-full min-w-0 items-center gap-1.5 md:max-w-md md:flex-1">
              <input
                type="email"
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="收件邮箱（发送测试邮件）"
                className="h-[34px] min-w-0 flex-1 rounded-[7px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              />
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void runAction('test_email')}
                className="dc-list-toolbar__btn dc-list-toolbar__btn--primary shrink-0"
              >
                {busy === 'test_email' ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                <span>发测试信</span>
              </button>
            </div>
          </div>

          {callbackRows.length > 0 ? (
            <div
              className="flex flex-col gap-2 border-t pt-2.5 text-[11.5px]"
              style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
            >
              {callbackRows.map((row) => (
                <div
                  key={row.key}
                  className="flex min-w-0 flex-col gap-1 md:flex-row md:items-center md:gap-2.5"
                >
                  <span
                    className="shrink-0 text-[11.5px] font-medium md:w-28"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {row.label}
                  </span>
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <code
                      className="dc-no-scrollbar min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-[6px] border px-2 py-1 font-mono text-[11px]"
                      style={{
                        borderColor: 'var(--border)',
                        backgroundColor: 'var(--surface-subtle)',
                        color: 'var(--text)',
                      }}
                    >
                      {row.url}
                    </code>
                    <CopyButton
                      text={row.url}
                      label="复制"
                      className="shrink-0"
                      size="sm"
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {notice ? (
          <div className={`dc-list-toolbar__notice ${notice.type === 'ok' ? 'is-ok' : 'is-err'}`}>
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="关闭提示"
              className="inline-flex h-6 w-6 items-center justify-center border-0 bg-transparent text-current"
            >
              <X size={13} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
