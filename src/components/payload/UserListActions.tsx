'use client'

import { ChevronDown, Crown, Loader2, Users, X } from 'lucide-react'
import dynamic from 'next/dynamic'
import React, { useCallback, useState } from 'react'

const AdminUsersPanel = dynamic(
  () => import('@/components/AdminUsersPanel').then((m) => m.AdminUsersPanel),
  { ssr: false },
)

const VIP_PRESETS = [
  { label: '30 天', value: '30' },
  { label: '90 天', value: '90' },
  { label: '365 天', value: '365' },
  { label: '永久', value: '0' },
] as const

export function UserListActions() {
  const [activePanel, setActivePanel] = useState<'none' | 'vip' | 'manage'>('none')
  const [email, setEmail] = useState('')
  const [days, setDays] = useState('30')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const showMsg = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text })
  }, [])

  const handleGrantVip = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim()) {
      showMsg('err', '请输入目标用户邮箱')
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const res = await fetch('/site-api/admin/redeem-codes/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'grant_vip',
          email: email.trim(),
          days: Number(days),
          note: note.trim(),
        }),
      })
      const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) throw new Error(json.error || '发放 VIP 失败')
      showMsg('ok', json.message || 'VIP 权益发放成功')
      setEmail('')
      setNote('')
    } catch (err) {
      showMsg('err', err instanceof Error ? err.message : '发放 VIP 失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dc-admin-embed dc-list-toolbar">
      <div className="dc-list-toolbar__row">
        <button
          type="button"
          onClick={() => setActivePanel((p) => (p === 'vip' ? 'none' : 'vip'))}
          className="dc-list-toolbar__btn dc-list-toolbar__btn--primary"
          aria-expanded={activePanel === 'vip'}
        >
          <Crown size={14} strokeWidth={1.9} />
          <span>快捷 VIP 发放</span>
          <ChevronDown
            size={13}
            className={`transition-transform ${activePanel === 'vip' ? 'rotate-180' : ''}`}
          />
        </button>

        <button
          type="button"
          onClick={() => setActivePanel((p) => (p === 'manage' ? 'none' : 'manage'))}
          className="dc-list-toolbar__btn"
          aria-expanded={activePanel === 'manage'}
        >
          <Users size={14} strokeWidth={1.8} />
          <span>高级用户管控</span>
          <ChevronDown
            size={13}
            className={`transition-transform ${activePanel === 'manage' ? 'rotate-180' : ''}`}
          />
        </button>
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

      {activePanel === 'vip' ? (
        <div className="dc-list-toolbar__panel space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              快捷时长：
            </span>
            {VIP_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => setDays(preset.value)}
                className="rounded-[5px] border px-2 py-0.5 text-xs"
                style={{
                  borderColor: days === preset.value ? 'var(--accent)' : 'var(--border)',
                  backgroundColor: days === preset.value ? 'var(--accent)' : 'var(--surface)',
                  color: days === preset.value ? 'var(--accent-ink)' : 'var(--text-secondary)',
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => void handleGrantVip(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-4 sm:items-end">
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                用户邮箱
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@example.com"
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                增加天数（0=永久）
              </label>
              <input
                type="number"
                min={0}
                max={3650}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                赠送原因（选填）
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="如：活动奖励 / 人工补发"
                className="h-9 w-full rounded-[6px] border px-2.5 text-xs"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)', color: 'var(--text)' }}
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="dc-list-toolbar__btn dc-list-toolbar__btn--primary h-9 justify-center"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Crown size={14} />}
              <span>{busy ? '处理中...' : '确认发放'}</span>
            </button>
          </form>
        </div>
      ) : null}

      {activePanel === 'manage' ? (
        <div className="dc-list-toolbar__panel">
          <AdminUsersPanel onMessage={showMsg} />
        </div>
      ) : null}
    </div>
  )
}
