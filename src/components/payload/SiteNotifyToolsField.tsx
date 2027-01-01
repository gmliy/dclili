'use client'

import { Bell, Clock, Loader2, Mail, Search, Send, UserCheck, X } from 'lucide-react'
import React, { useCallback, useEffect, useState } from 'react'

type UserCandidate = {
  id: number
  email: string
  nickname: string
  role: string
}

type BroadcastHistoryItem = {
  id: number
  createdAt: string
  audienceLabel: string
  title: string
  targetCount: number
}

function formatHistoryTime(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

export function SiteNotifyToolsField() {
  const [audience, setAudience] = useState<'all' | 'vip' | 'member' | 'single'>('all')
  const [userQuery, setUserQuery] = useState('')
  const [searchingUsers, setSearchingUsers] = useState(false)
  const [userCandidates, setUserCandidates] = useState<UserCandidate[]>([])
  const [selectedUser, setSelectedUser] = useState<UserCandidate | null>(null)
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [link, setLink] = useState('')
  const [testEmailTo, setTestEmailTo] = useState('')
  const [busy, setBusy] = useState<'broadcast' | 'email' | null>(null)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [history, setHistory] = useState<BroadcastHistoryItem[]>([])
  const [loadingHistory, setLoadingHistory] = useState(true)

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch('/site-api/admin/broadcast?include=history', { cache: 'no-store' })
      if (!res.ok) return
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        recentBroadcasts?: BroadcastHistoryItem[]
      }
      if (json.ok && Array.isArray(json.recentBroadcasts)) {
        setHistory(json.recentBroadcasts)
      }
    } catch {
      // ignore
    } finally {
      setLoadingHistory(false)
    }
  }, [])

  useEffect(() => {
    void loadHistory()
  }, [loadHistory])

  useEffect(() => {
    if (audience !== 'single') return
    const q = userQuery.trim()
    if (!q) {
      setUserCandidates([])
      return
    }
    const timer = window.setTimeout(async () => {
      setSearchingUsers(true)
      try {
        const res = await fetch(`/site-api/admin/broadcast?userQuery=${encodeURIComponent(q)}`, {
          cache: 'no-store',
        })
        if (!res.ok) return
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          users?: UserCandidate[]
        }
        if (json.ok && Array.isArray(json.users)) {
          setUserCandidates(json.users)
        }
      } catch {
        // ignore
      } finally {
        setSearchingUsers(false)
      }
    }, 260)
    return () => window.clearTimeout(timer)
  }, [audience, userQuery])

  // 注意：本组件渲染在 Payload 后台的全局编辑 <form> 内部。
  // 严禁再嵌套 <form> 或使用 type="submit" 按钮——浏览器解析 SSR HTML 时会丢弃嵌套 form 标签
  // （内层 </form> 会提前闭合外层 Payload 表单），导致点击事件被外层表单接管、按钮「点了没反应」。
  // 统一使用 type="button" + onClick（与 SiteSeoToolsField 一致）。
  const handleBroadcast = async () => {
    if (busy) return
    if (audience === 'single' && !selectedUser) {
      setNotice({ type: 'err', text: '请先搜索并选中目标用户' })
      return
    }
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
          ...(audience === 'single' && selectedUser ? { targetUserId: selectedUser.id } : {}),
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
      void loadHistory()
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : '站内通知发送失败' })
    } finally {
      setBusy(null)
    }
  }

  const handleTestEmail = async () => {
    if (busy) return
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
    // pb-28：移动端（<768px）后台底部固定「保存」栏会悬浮遮挡内容，
    // 为本 Tab 预留足够底部留白，确保「发信通道测试」输入框与按钮完整可见可点
    <div className="dc-admin-embed space-y-5 pb-28 md:pb-6" data-testid="site-notify-tools">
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
            站内通知群发与定向发送
          </h3>
        </div>
        <p className="m-0 text-xs" style={{ color: 'var(--text-muted)' }}>
          向全站用户、VIP 会员、普通会员或指定单个用户推送站内消息，发送后即时到达用户消息中心。
        </p>

        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                目标受众
              </label>
              <select
                value={audience}
                onChange={(e) => {
                  const next = e.target.value as 'all' | 'vip' | 'member' | 'single'
                  setAudience(next)
                  if (next !== 'single') {
                    setSelectedUser(null)
                    setUserCandidates([])
                  }
                }}
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              >
                <option value="all">全部注册用户</option>
                <option value="vip">仅有效 VIP 会员</option>
                <option value="member">仅普通用户</option>
                <option value="single">指定单个用户</option>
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
                data-testid="notify-title-input"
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

          {audience === 'single' ? (
            <div
              className="space-y-2 rounded-[8px] border p-3"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-soft)' }}
            >
              <label className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                搜索并选择用户（按邮箱或昵称）
              </label>
              {selectedUser ? (
                <div
                  className="inline-flex max-w-full items-center gap-2 rounded-[6px] border px-2.5 py-1.5 text-xs"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                >
                  <UserCheck size={13} className="shrink-0" />
                  <span className="truncate">
                    {selectedUser.nickname ? `${selectedUser.nickname} · ` : ''}
                    {selectedUser.email}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUser(null)
                      setUserQuery('')
                    }}
                    aria-label="清除已选用户"
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border-0 bg-transparent text-current opacity-70 hover:opacity-100"
                  >
                    <X size={12} />
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="relative">
                    <Search
                      size={13}
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 opacity-60"
                    />
                    <input
                      type="text"
                      value={userQuery}
                      onChange={(e) => setUserQuery(e.target.value)}
                      placeholder="输入邮箱或昵称关键词搜索用户..."
                      className="h-9 w-full rounded-[6px] border pl-8 pr-2.5 text-xs"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
                    />
                  </div>
                  {searchingUsers ? (
                    <p className="m-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      正在搜索用户...
                    </p>
                  ) : userCandidates.length > 0 ? (
                    <div
                      className="max-h-40 overflow-y-auto rounded-[6px] border"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
                    >
                      {userCandidates.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setSelectedUser(u)
                            setUserCandidates([])
                          }}
                          className="flex w-full items-center justify-between gap-2 border-0 border-b bg-transparent px-3 py-2 text-left text-xs transition-colors last:border-b-0 hover:opacity-80"
                          style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
                        >
                          <span className="truncate font-medium">
                            {u.nickname ? `${u.nickname} (${u.email})` : u.email}
                          </span>
                          <span className="shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {u.role === 'vip' ? 'VIP' : u.role === 'admin' ? '管理员' : '普通'}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : userQuery.trim() ? (
                    <p className="m-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      未找到匹配用户
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              通知正文
            </label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="输入站内通知正文内容..."
              data-testid="notify-message-input"
              className="w-full rounded-[6px] border p-2.5 text-xs"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
            />
          </div>

          <button
            type="button"
            disabled={busy === 'broadcast'}
            onClick={() => void handleBroadcast()}
            data-testid="notify-send-btn"
            className="dc-list-toolbar__btn dc-list-toolbar__btn--primary"
          >
            {busy === 'broadcast' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            <span>{busy === 'broadcast' ? '发送中...' : '发送站内通知'}</span>
          </button>
        </div>
      </div>

      <div className="dc-list-toolbar__panel space-y-2.5" data-testid="recent-broadcast-history">
        <div className="flex items-center gap-2">
          <Clock size={14} />
          <h3 className="m-0 text-sm font-semibold" style={{ color: 'var(--text)' }}>
            最近发送记录
          </h3>
        </div>
        {loadingHistory ? (
          <p className="m-0 text-xs" style={{ color: 'var(--text-muted)' }}>
            正在加载发送记录...
          </p>
        ) : history.length === 0 ? (
          <p className="m-0 text-xs" style={{ color: 'var(--text-muted)' }}>
            暂无站内通知发送记录。
          </p>
        ) : (
          <div
            className="overflow-hidden rounded-[6px] border text-xs"
            style={{ borderColor: 'var(--border)' }}
          >
            {history.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 last:border-b-0"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span
                    className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--text-secondary)' }}
                  >
                    {item.audienceLabel}
                  </span>
                  <span className="truncate font-medium" style={{ color: 'var(--text)' }}>
                    {item.title}
                  </span>
                </div>
                <span className="shrink-0 tabular-nums text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {formatHistoryTime(item.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="dc-list-toolbar__panel space-y-3">
        <div className="flex items-center gap-2">
          <Mail size={15} />
          <h3 className="m-0 text-sm font-semibold" style={{ color: 'var(--text)' }}>
            发信通道测试
          </h3>
        </div>
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <input
            type="email"
            value={testEmailTo}
            onChange={(e) => setTestEmailTo(e.target.value)}
            placeholder="输入测试收件邮箱，如 admin@example.com"
            data-testid="email-test-input"
            className="h-9 flex-1 rounded-[6px] border px-2.5 text-xs"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
          />
          <button
            type="button"
            disabled={busy === 'email'}
            onClick={() => void handleTestEmail()}
            data-testid="email-test-btn"
            className="dc-list-toolbar__btn"
          >
            {busy === 'email' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            <span>{busy === 'email' ? '发送中...' : '发送测试邮件'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
