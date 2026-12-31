'use client'

import { ChevronDown, Cloud, Loader2, Mail, Send, X } from 'lucide-react'
import React, { useCallback, useEffect, useState } from 'react'

import { CopyButton } from '@/components/ui/CopyButton'

type IntegrationSummary = {
  callbacks?: {
    stripeWebhookUrl: string
    epayNotifyUrl: string
  }
}

export function IntegrationsTestField() {
  const [summary, setSummary] = useState<IntegrationSummary | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [testEmailTo, setTestEmailTo] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetch('/site-api/admin/integrations', { cache: 'no-store' })
      const json = (await res.json().catch(() => ({}))) as IntegrationSummary & { ok?: boolean }
      if (res.ok && json.ok) {
        setSummary(json)
      }
    } catch {
      // ignore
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

  const callbackRows = summary?.callbacks
    ? [
        { key: 'stripe', label: 'Stripe Webhook', url: summary.callbacks.stripeWebhookUrl },
        { key: 'epay', label: '易支付回调', url: summary.callbacks.epayNotifyUrl },
      ]
    : []

  return (
    <div className="dc-admin-embed dc-list-toolbar" style={{ marginBottom: 14 }}>
      <div className="dc-list-toolbar__panel" style={{ padding: 0, overflow: 'hidden' }}>
        <button
          type="button"
          data-integrations-toggle="true"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          style={{
            display: 'flex',
            width: '100%',
            minHeight: 44,
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '0 14px',
            border: 'none',
            background: 'transparent',
            color: 'var(--text)',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <span className="text-[13px] font-medium" style={{ color: 'var(--text)' }}>
            连通性测试与回调地址
          </span>
          <span
            className="inline-flex shrink-0 items-center gap-1 text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{expanded ? '收起' : '展开'}</span>
            <ChevronDown
              size={14}
              className={`transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
            />
          </span>
        </button>

        <div
          data-integrations-collapsible="true"
          className="space-y-3 border-t"
          style={{
            display: expanded ? 'block' : 'none',
            borderColor: 'var(--border)',
            padding: '12px 14px 14px',
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runAction('verify_email')}
              className="dc-list-toolbar__btn"
            >
              {busy === 'verify_email' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Mail size={13} />
              )}
              <span>验证邮件配置</span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runAction('verify_s3')}
              className="dc-list-toolbar__btn"
            >
              {busy === 'verify_s3' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Cloud size={13} />
              )}
              <span>测试 S3 / R2 连接</span>
            </button>

            <div className="flex w-full min-w-0 items-center gap-1.5 md:max-w-md md:flex-1">
              <input
                type="email"
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="收件邮箱（发送测试邮件）"
                className="h-[34px] min-w-0 flex-1 rounded-[7px] border px-2.5 text-xs"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: 'var(--bg)',
                  color: 'var(--text)',
                }}
              />
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void runAction('test_email')}
                className="dc-list-toolbar__btn dc-list-toolbar__btn--primary shrink-0"
              >
                {busy === 'test_email' ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Send size={13} />
                )}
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
                    <CopyButton text={row.url} label="复制" className="shrink-0" size="sm" />
                  </div>
                </div>
              ))}
            </div>
          ) : null}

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
    </div>
  )
}
