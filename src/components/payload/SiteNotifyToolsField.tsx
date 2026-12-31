'use client'

import { Bell, Loader2, Mail, Send, X } from 'lucide-react'
import React, { useState } from 'react'

export function SiteNotifyToolsField() {
  const [audience, setAudience] = useState<'all' | 'vip' | 'member'>('all')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [link, setLink] = useState('')
  const [testEmailTo, setTestEmailTo] = useState('')
  const [busy, setBusy] = useState<'broadcast' | 'email' | null>(null)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !message.trim()) {
      setNotice({ type: 'err', text: '请填写通知标题与正文内容' })
      return
    }
    setBusy('broadcast')
    setNotice(null)
    try {
      const res = await fetch('/site-api/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'notify',
          audience,
          title: title.trim(),
          message: message.trim(),
          link: link.trim(),
        }),
      })
      const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) throw new Error(json.error || '站内通知发送失败')
      setNotice({ type: 'ok', text: json.message || '站内通知已发送' })
      setTitle('')
      setMessage('')
      setLink('')
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '站内通知发送失败' })
    } finally {
      setBusy(null)
    }
  }

  const handleTestEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!testEmailTo.trim()) {
      setNotice({ type: 'err', text: '请输入收件邮箱地址' })
      return
    }
    setBusy('email')
    setNotice(null)
    try {
      const res = await fetch('/site-api/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test_email',
          to: testEmailTo.trim(),
        }),
      })
      const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) throw new Error(json.error || '测试邮件发送失败')
      setNotice({ type: 'ok', text: json.message || '测试邮件已发送，请检查收件箱' })
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '测试邮件发送失败' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="dc-admin-embed space-y-5">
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

      <div className="dc-list-toolbar__panel space-y-3">
        <div className="flex items-center gap-2">
          <Bell size={15} />
          <h3 className="m-0 text-sm font-semibold" style={{ color: 'var(--text)' }}>
            站内通知群发
          </h3>
        </div>
        <p className="m-0 text-xs" style={{ color: 'var(--text-muted)' }}>
          向全站用户、VIP 会员或普通会员推送站内消息，发送后即时到达用户消息中心。
        </p>

        <form onSubmit={(e) => void handleBroadcast(e)} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                目标受众
              </label>
              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as 'all' | 'vip' | 'member')}
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              >
                <option value="all">全部注册用户</option>
                <option value="vip">仅有效 VIP 会员</option>
                <option value="member">仅普通用户</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                通知标题
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例如：系统升级完成公告"
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                跳转链接（选填）
              </label>
              <input
                type="text"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="如：/vip 或 /photos"
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              通知正文
            </label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="输入站内通知正文内容..."
              className="w-full rounded-[6px] border p-2.5 text-xs"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
            />
          </div>

          <button
            type="submit"
            disabled={busy === 'broadcast'}
            className="dc-list-toolbar__btn dc-list-toolbar__btn--primary"
          >
            {busy === 'broadcast' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            <span>{busy === 'broadcast' ? '发送中...' : '发送站内通知'}</span>
          </button>
        </form>
      </div>

      <div className="dc-list-toolbar__panel space-y-3">
        <div className="flex items-center gap-2">
          <Mail size={15} />
          <h3 className="m-0 text-sm font-semibold" style={{ color: 'var(--text)' }}>
            发信通道测试
          </h3>
        </div>
        <form onSubmit={(e) => void handleTestEmail(e)} className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <input
            type="email"
            value={testEmailTo}
            onChange={(e) => setTestEmailTo(e.target.value)}
            placeholder="输入测试收件邮箱，如 admin@example.com"
            className="h-9 flex-1 rounded-[6px] border px-2.5 text-xs"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
          />
          <button
            type="submit"
            disabled={busy === 'email'}
            className="dc-list-toolbar__btn"
          >
            {busy === 'email' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            <span>{busy === 'email' ? '发送中...' : '发送测试邮件'}</span>
          </button>
        </form>
      </div>
    </div>
  )
}
